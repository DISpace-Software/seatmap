namespace SeatMap.Api.Models;

public class CustomerProfile
{
    public int Id { get; set; }

    public string? GuestName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }

    public DateTime? ArchivedAtUtc { get; set; }
    public DateTime? AddedAtUtc { get; set; }
    public bool? AddedManually { get; set; }

    public int ReservationCount { get; set; }
    public bool IsRegularCustomer { get; set; }

    [System.Text.Json.Serialization.JsonIgnore]
    public bool IsVip { get; set; }

    [System.Text.Json.Serialization.JsonIgnore]
    public string StaffNote { get; set; } = string.Empty;

    [System.Text.Json.Serialization.JsonIgnore]
    public int CrmRevision { get; set; }

    public DateOnly? BirthDate { get; set; }
    public bool MarketingConsent { get; set; }

    public DateTime FirstReservationAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime LastReservationAtUtc { get; set; } = DateTime.UtcNow;
}