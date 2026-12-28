using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Reservations;

namespace SeatMap.Api.Services.Customers;

/// <summary>Tenant-scoped customer projections. One reservation can contribute to at most one profile.</summary>
public static class CustomerDirectory
{
    // A pending guest can type someone else's contact. Only show such a row
    // if it already has a verified owner, never match it by contact alone.
    private static IQueryable<Reservation> HistoryRows(IQueryable<Reservation> rows) =>
        rows.AsNoTracking().Where(x => !x.IsWalkIn && x.GuestCount > 0 &&
            !(x.CreatedByAdmin && (x.Phone == "admin" || x.GuestName == "Admin block")) &&
            x.DeleteReason != GuestReservationService.UnverifiedCancellationReason &&
            (x.CustomerProfileId != null || (x.Status != "AwaitingEmailConfirmation" &&
                !(x.Status == "Pending" && x.EmailConfirmedAtUtc == null))));

    // Reuse the already loaded admin reservation snapshot for map/list indicators.
    public static CustomerSignals BuildSignals(IEnumerable<CustomerProfile> profiles,
        IEnumerable<Reservation> reservations, DateOnly today)
    {
        var signals = new CustomerSignals(profiles as IReadOnlyCollection<CustomerProfile> ?? profiles.ToArray());
        foreach (var row in reservations)
        {
            if (row.IsNoShow || row.IsArrived || row.HasCompletedVisit)
                signals.Resolve(row.Phone, row.Email, row.CustomerProfileId)?.Include(row, today);
        }
        return signals;
    }

    internal static Task<List<CustomerProfile>> ContactsAsync(AppDbContext db, CancellationToken ct) =>
        db.CustomerProfiles.AsNoTracking().Select(x => new CustomerProfile
        {
            Id = x.Id, Phone = x.Phone, Email = x.Email, IsVip = x.IsVip
        }).ToListAsync(ct);

    public static async Task<CustomerSignal?> LookupAsync(AppDbContext db, string? phone, string? email,
        DateOnly today, CancellationToken ct)
    {
        // Resolve first. Misses require no reservation scan. Only unlinked legacy
        // records need contact matching, including when a number has a local prefix.
        var contacts = await ContactsAsync(db, ct);
        var identity = new CustomerIdentity(contacts);
        if (identity.Resolve(phone, email) is not int id) return null;
        var signal = new CustomerSignal(contacts.First(x => x.Id == id).IsVip);
        var attendance = HistoryRows(db.Reservations)
            .Where(x => (x.CustomerProfileId == id || x.CustomerProfileId == null) &&
                (x.IsArrived || x.HasCompletedVisit || x.IsNoShow))
            .Select(x => new Reservation
            {
                CustomerProfileId = x.CustomerProfileId, Phone = x.Phone, Email = x.Email, GuestName = x.GuestName,
                CreatedByAdmin = x.CreatedByAdmin, GuestCount = x.GuestCount, ReservedDate = x.ReservedDate,
                Status = x.Status, IsArrived = x.IsArrived, HasCompletedVisit = x.HasCompletedVisit, IsNoShow = x.IsNoShow
            });
        await foreach (var row in attendance.AsAsyncEnumerable().WithCancellation(ct))
        {
            if (identity.Resolve(row.Phone, row.Email, row.CustomerProfileId) == id)
                signal.Include(row, today);
        }
        return signal;
    }

    public static async Task<IReadOnlyList<object>> LoadAsync(AppDbContext db, DateTime localNow, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(localNow);
        var customers = await db.CustomerProfiles.AsNoTracking()
            .OrderByDescending(x => x.LastReservationAtUtc).ThenBy(x => x.GuestName).ThenBy(x => x.Id)
            .ToListAsync(ct);
        var identity = new CustomerIdentity(customers);
        var histories = customers.ToDictionary(x => x.Id, x => new History(x.IsVip));

        // Include recoverable trash only in this private projection. Do not select
        // booking tokens, order access, internal notes or other unrelated columns.
        var bookings = HistoryRows(db.Reservations.IgnoreQueryFilters())
            .OrderByDescending(x => x.ReservedDate).ThenByDescending(x => x.ReservedTime).ThenByDescending(x => x.Id)
            .Select(x => new Reservation
            {
                Id = x.Id, CustomerProfileId = x.CustomerProfileId,
                GuestName = x.GuestName, Phone = x.Phone, Email = x.Email, GuestCount = x.GuestCount,
                Area = x.Area, ReservedDate = x.ReservedDate, ReservedTime = x.ReservedTime, Status = x.Status,
                CreatedByAdmin = x.CreatedByAdmin, MarketingConsent = x.MarketingConsent, IsArrived = x.IsArrived,
                HasCompletedVisit = x.HasCompletedVisit, IsDeleted = x.IsDeleted, IsNoShow = x.IsNoShow,
                DeleteReason = x.DeleteReason, DeletedByAdminUserId = x.DeletedByAdminUserId,
                Tables = x.Tables.OrderBy(t => t.TableCode)
                    .Select(t => new ReservationTable { TableCode = t.TableCode }).ToList()
            });
        await foreach (var row in bookings.AsAsyncEnumerable().WithCancellation(ct))
        {
            if (identity.Resolve(row.Phone, row.Email, row.CustomerProfileId) is not int owner) continue;
            var history = histories[owner];
            var outcome = CustomerAttendance.Outcome(row, localNow);
            history.Signal.Include(row, today);
            history.Rows.Add((row, outcome));
            switch (outcome)
            {
                case "guestCancelled": history.GuestCancellations++; break;
                case "adminCancelled": history.AdminCancellations++; break;
                case "deleted": history.DeletedCount++; break;
            }
        }

        var waitlistIds = (await db.WaitlistEntries.AsNoTracking().Where(w => w.ReservationId != null)
            .Select(w => w.ReservationId!.Value).ToListAsync(ct)).ToHashSet();
        var birthdayEmails = await db.MarketingMessageLogs.AsNoTracking()
            .Where(x => x.CampaignKey == "birthday")
            .GroupBy(x => x.CustomerKey)
            .Select(g => new { Key = g.Key, Sent = (DateTime?)g.Max(x => x.SentAtUtc) })
            .ToDictionaryAsync(x => x.Key, x => x.Sent, ct);

        return customers.Select(profile =>
        {
            var email = CustomerIdentity.NormalizeEmail(profile.Email);
            var history = histories[profile.Id];
            var stats = history.Signal;
            return (object)new
            {
                profile.Id, profile.GuestName, profile.Phone, profile.Email, profile.BirthDate,
                profile.MarketingConsent, profile.FirstReservationAtUtc, profile.LastReservationAtUtc,
                AddedAtUtc = profile.AddedAtUtc ?? profile.FirstReservationAtUtc,
                IsManualProfile = profile.AddedManually ?? (profile.ReservationCount == 0 && history.Rows.Count == 0),
                BirthdayEmailLastSentAtUtc = email.Length == 0 ? null : birthdayEmails.GetValueOrDefault(email),
                profile.IsVip, profile.StaffNote, profile.CrmRevision,
                ReservationCount = history.Rows.Count, stats.IsRegularCustomer, stats.Visits, stats.NoShows,
                stats.RecentNoShows, stats.FrequentNoShow, stats.AttendanceRate,
                history.GuestCancellations, history.AdminCancellations, history.DeletedCount,
                Reservations = history.Rows.Select(item =>
                {
                    var r = item.Row;
                    return new
                    {
                        r.Id, r.GuestName, r.Phone, r.Email, r.GuestCount, r.Area, r.ReservedDate,
                        BookingOrigin = r.CreatedByAdmin ? "staff" : waitlistIds.Contains(r.Id) ? "waitlist" : "guest",
                        r.ReservedTime, r.Status, r.CreatedByAdmin, r.MarketingConsent, stats.IsRegularCustomer,
                        r.IsDeleted, r.IsNoShow, r.IsArrived, r.HasCompletedVisit, item.Outcome,
                        TableIds = r.Tables.Select(table => table.TableCode)
                    };
                })
            };
        }).ToList();
    }

    private sealed class History(bool isVip)
    {
        public CustomerSignal Signal { get; } = new(isVip);
        public List<(Reservation Row, string Outcome)> Rows { get; } = [];
        public int GuestCancellations { get; set; }
        public int AdminCancellations { get; set; }
        public int DeletedCount { get; set; }
    }
}
