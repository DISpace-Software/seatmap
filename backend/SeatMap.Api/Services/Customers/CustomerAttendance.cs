using SeatMap.Api.Models;
using SeatMap.Domain.Reservations;

namespace SeatMap.Api.Services.Customers;

/// <summary>Attendance is evidence of arrival, never an inference from elapsed time or booking count.</summary>
public static class CustomerAttendance
{
    public const int RegularThreshold = 5;
    public const int FrequentNoShowThreshold = 3;
    public const int NoShowWindowDays = 90;

    public static bool IsBooking(Reservation row) =>
        row.GuestCount > 0 && !row.IsWalkIn &&
        !(row.CreatedByAdmin && (row.Phone == "admin" || row.GuestName == "Admin block"));

    public static bool IsVisit(Reservation row) =>
        IsBooking(row) && !row.IsDeleted && !row.IsNoShow && row.Status != "Cancelled" &&
        (row.IsArrived || row.HasCompletedVisit);

    public static bool IsRecentNoShow(Reservation row, DateOnly today) =>
        IsBooking(row) && !row.IsDeleted && row.IsNoShow &&
        today.DayNumber - row.ReservedDate.DayNumber is >= 0 and < NoShowWindowDays;

    public static string Outcome(Reservation row, DateTime localNow)
    {
        if (row.IsDeleted) return "deleted";
        // An explicit no-show is stored as Cancelled too. Do not count it twice.
        if (row.IsNoShow) return "noShow";
        if (row.Status == "Cancelled")
        {
            if (row.DeleteReason == "Cancelled by guest") return "guestCancelled";
            if (row.DeleteReason == "Cancelled by admin" || row.DeletedByAdminUserId.HasValue)
                return "adminCancelled";
            // Older cancellations may lack evidence identifying the actor.
            return "unknown";
        }
        if (IsVisit(row)) return "visit";
        if (row.Status is "AwaitingEmailConfirmation" or "Pending") return "unconfirmed";
        if (row.Status == "Approved" && TimeOnly.TryParse(row.ReservedTime, out _) &&
            !ReservationTimePolicy.IsPast(row.ReservedDate, row.ReservedTime, localNow)) return "upcoming";
        return "unknown";
    }
}

/// <summary>Read-only indicators for staff. Never include contact details, free text or credentials.</summary>
public sealed class CustomerSignal(bool isVip)
{
    public bool IsVip { get; } = isVip;
    public int Visits { get; private set; }
    public int NoShows { get; private set; }
    public int RecentNoShows { get; private set; }
    public bool IsRegularCustomer => Visits >= CustomerAttendance.RegularThreshold;
    public bool FrequentNoShow => RecentNoShows >= CustomerAttendance.FrequentNoShowThreshold;
    public int? AttendanceRate => Visits + NoShows == 0 ? null
        : (int)Math.Round(100m * Visits / (Visits + NoShows), MidpointRounding.AwayFromZero);

    internal void Include(Reservation row, DateOnly today)
    {
        if (CustomerAttendance.IsVisit(row)) Visits++;
        if (row.IsNoShow && !row.IsDeleted && CustomerAttendance.IsBooking(row))
        {
            NoShows++;
            if (CustomerAttendance.IsRecentNoShow(row, today)) RecentNoShows++;
        }
    }
}

public sealed class CustomerSignals
{
    private readonly CustomerIdentity _identity;
    private readonly Dictionary<int, CustomerSignal> _byId;

    internal CustomerSignals(IReadOnlyCollection<CustomerProfile> profiles)
    {
        _identity = new CustomerIdentity(profiles);
        _byId = profiles.ToDictionary(x => x.Id, x => new CustomerSignal(x.IsVip));
    }

    public CustomerSignal? Resolve(string? phone, string? email, int? customerProfileId = null) =>
        _identity.Resolve(phone, email, customerProfileId) is int id ? _byId.GetValueOrDefault(id) : null;
}
