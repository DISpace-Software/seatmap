using SeatMap.Api.Services.Reservations;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;

namespace SeatMap.Api.Services.Customers;

/// <summary>Called inside the same restaurant write transaction as booking/profile changes.</summary>
public static class CustomerIdentityWriter
{
    public static async Task LinkConfirmedAsync(AppDbContext db, Reservation row, DateTime nowUtc,
        CancellationToken ct = default)
    {
        if (row.CustomerProfileId.HasValue || !CustomerAttendance.IsBooking(row)) return;
        var index = await CustomerIdentity.LoadAsync(db, ct);
        await LinkAsync(db, row, index, nowUtc, ct);
    }

    private static async Task LinkAsync(AppDbContext db, Reservation row, CustomerIdentity index,
        DateTime nowUtc, CancellationToken ct)
    {
        var phone = CustomerIdentity.NormalizePhone(row.Phone);
        var email = CustomerIdentity.NormalizeEmail(row.Email);
        if ((phone.Length == 0 && email.Length == 0) || index.IsAmbiguous(row.Phone, row.Email)) return;

        if (index.Resolve(row.Phone, row.Email) is int id)
        {
            var profile = await db.CustomerProfiles.SingleAsync(p => p.Id == id, ct);
            if (string.IsNullOrWhiteSpace(profile.GuestName)) profile.GuestName = row.GuestName;
            if (string.IsNullOrWhiteSpace(profile.Phone) && phone.Length > 0) profile.Phone = row.Phone;
            if (string.IsNullOrWhiteSpace(profile.Email) && email.Length > 0)
            {
                profile.Email = row.Email;
                profile.MarketingConsent = row.MarketingConsent;
            }
            // A phone match cannot grant marketing consent to a different address.
            if (email.Length > 0 && email == CustomerIdentity.NormalizeEmail(profile.Email))
                profile.MarketingConsent |= row.MarketingConsent;
            profile.BirthDate ??= row.BirthDate;
            if (profile.ReservationCount == 0) profile.FirstReservationAtUtc = nowUtc;
            profile.ReservationCount++;
            profile.LastReservationAtUtc = nowUtc;
            row.CustomerProfileId = id;
            return;
        }

        var created = new CustomerProfile
        {
            GuestName = row.GuestName, Phone = phone.Length > 0 ? row.Phone : null,
            Email = email.Length > 0 ? row.Email : null,
            BirthDate = row.BirthDate, MarketingConsent = email.Length > 0 && row.MarketingConsent,
            AddedAtUtc = nowUtc, AddedManually = false, ReservationCount = 1, FirstReservationAtUtc = nowUtc, LastReservationAtUtc = nowUtc
        };
        db.CustomerProfiles.Add(created);
        // The enclosing restaurant transaction commits the generated ID and booking together.
        await db.SaveChangesAsync(ct);
        row.CustomerProfileId = created.Id;
    }

    public static async Task EditAsync(AppDbContext db, Reservation row, string oldName, string oldPhone,
        string? oldEmail, DateTime nowUtc, CancellationToken ct = default)
    {
        if (!CustomerAttendance.IsBooking(row) || row.Status == "AwaitingEmailConfirmation" ||
            (row.Status == "Pending" && !row.EmailConfirmedAtUtc.HasValue)) return;

        var phone = CustomerIdentity.NormalizePhone(row.Phone);
        var email = CustomerIdentity.NormalizeEmail(row.Email);
        var previousPhone = CustomerIdentity.NormalizePhone(oldPhone);
        var previousEmail = CustomerIdentity.NormalizeEmail(oldEmail);
        if (phone == previousPhone && email == previousEmail) return;

        var index = await CustomerIdentity.LoadAsync(db, ct);
        var owner = index.Resolve(oldPhone, oldEmail, row.CustomerProfileId);
        var sameGuest = !CustomerIdentity.IsGuestChange(row, oldName, oldPhone, oldEmail);

        if (sameGuest && owner.HasValue)
        {
            // An edit to one booking must never overwrite a second profile or
            // claim its contact. Keep this booking linked to its existing guest.
            row.CustomerProfileId = owner;
            if (index.IsAmbiguous(row.Phone, row.Email) ||
                (index.Resolve(row.Phone, row.Email) is int match && match != owner)) return;

            var profile = await db.CustomerProfiles.SingleAsync(p => p.Id == owner, ct);
            var changePhone = phone.Length > 0 && phone != previousPhone &&
                CustomerIdentity.NormalizePhone(profile.Phone) == previousPhone;
            var changeEmail = email.Length > 0 && email != previousEmail &&
                CustomerIdentity.NormalizeEmail(profile.Email) == previousEmail;
            if (!changePhone && !changeEmail) return;

            await BindHistoryAsync(db, profile.Id, index, ct);
            if (changePhone) profile.Phone = row.Phone;
            if (changeEmail)
            {
                profile.Email = row.Email;
                profile.MarketingConsent = false;
            }
            return;
        }

        // Keep a deleted owner deleted. A genuine change of guest requires
        // a new resolution and starts without the previous person's consent.
        if (sameGuest && row.CustomerProfileId.HasValue) return;
        row.CustomerProfileId = null;
        if (!sameGuest)
        {
            row.MarketingConsent = false;
            row.BirthDate = null;
        }
        await LinkAsync(db, row, index, nowUtc, ct);
    }

    // Resolve legacy rows with the old contact index before changing a contact
    // or deleting its owner. Include trash so restoring a booking remains safe.
    public static async Task BindHistoryAsync(AppDbContext db, int customerId, CustomerIdentity identity,
        CancellationToken ct = default)
    {
        var rows = db.Reservations.IgnoreQueryFilters().Where(x => x.CustomerProfileId == null &&
            !x.IsWalkIn && x.GuestCount > 0 && x.Status != "AwaitingEmailConfirmation" &&
            x.DeleteReason != GuestReservationService.UnverifiedCancellationReason &&
            !(x.Status == "Pending" && x.EmailConfirmedAtUtc == null));
        var ids = new List<int>();
        await foreach (var row in rows.Select(x => new { x.Id, x.Phone, x.Email }).AsAsyncEnumerable().WithCancellation(ct))
        {
            if (identity.Resolve(row.Phone, row.Email) == customerId) ids.Add(row.Id);
        }
        if (ids.Count > 0)
            await rows.Where(x => ids.Contains(x.Id))
                .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.CustomerProfileId, customerId), ct);
    }
}
