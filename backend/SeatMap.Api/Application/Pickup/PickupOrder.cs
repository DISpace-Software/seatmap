using System.Text.Json.Serialization;

namespace SeatMap.Api.Application.Pickup;

public sealed record PickupRequest(Guid RequestId, string GuestName, string Phone, string? Note, string Date, string Time,
    PickupItem[] Items, LunchItem[]? LunchItems, string? LunchRevision, int? DiscountPercent, int? TotalMinor)
{
    // Omit both fields for requests without email to preserve pre-email fingerprints.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Email { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Language { get; init; }
}
public sealed record PickupItem(string Key, int Quantity, int PriceMinor);
public sealed record LunchItem(string Name, int Quantity);
public sealed record PickupUpdate(string Status, string ExpectedStatus, bool ConfirmedByPhone = false,
    LunchPrice[]? LunchPrices = null, string? DeclineReason = null);
public sealed record LunchPrice(string Key, int PriceMinor);
public sealed record OrderLine(string Key, string Name, int? PriceMinor, int Quantity);

// The guest-facing representation intentionally carries no contact fields, notes,
// internal credentials or request fingerprints. For a photo only the known part
// is priced until a staff member agrees the final quote with the guest.
public sealed record PickupReceipt(Guid Id, string Number, DateTime CreatedAtUtc, string Date, string Time,
    string Status, OrderLine[] Items, int DiscountPercent)
{
    public bool EmailRequested { get; init; }
    public bool HasLunch => Items.Any(x => x.Key.StartsWith("lunch:", StringComparison.Ordinal));
    public bool NeedsPricing => Items.Any(x => x.PriceMinor == null);
    public int SubtotalMinor => Items.Sum(x => (x.PriceMinor ?? 0) * x.Quantity);
    public int DiscountMinor => (int)(((long)SubtotalMinor * DiscountPercent + 50) / 100);
    public int TotalMinor => SubtotalMinor - DiscountMinor;
}

internal sealed record StoredPickup(PickupReceipt Receipt, string GuestName, string Phone, string Note,
    string TokenHash, string RequestHash)
{
    public PackingList? Group { get; init; }
    public string Email { get; init; } = "";
    public string Language { get; init; } = "bg";
    public string? EmailStatus { get; init; }

    public DateTime? AcceptedAtUtc { get; init; }
    public DateTime? ReadyAtUtc { get; init; }
    public DateTime? ClosedAtUtc { get; init; }
    public string? DeclineReason { get; init; }

    internal object ForStaff() => new
    {
        Receipt.Id, Receipt.Number, Receipt.CreatedAtUtc, Receipt.Date, Receipt.Time, Receipt.Status,
        Receipt.Items, Receipt.DiscountPercent, Receipt.SubtotalMinor, Receipt.DiscountMinor,
        Receipt.TotalMinor, Receipt.HasLunch, Receipt.NeedsPricing, Group, GuestName, Phone, Note,
        Receipt.EmailRequested, Email, EmailStatus
    };
}

internal sealed class PickupProblem(int status, string code) : Exception(code)
{
    internal int Status { get; } = status;
    internal static PickupProblem Invalid(string code = "INVALID_ORDER") => new(400, code);
    internal static PickupProblem Conflict(string code) => new(409, code);
    internal static PickupProblem Missing() => new(404, "ORDER_NOT_FOUND");
}
