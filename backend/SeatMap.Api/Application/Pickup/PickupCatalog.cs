using System.Globalization;
using System.Text.Json.Serialization;

namespace SeatMap.Api.Application.Pickup;

public sealed record PickupSettings
{
    public bool LunchEnabled { get; init; }
    public string LunchStart { get; init; } = "11:30";
    public string LunchEnd { get; init; } = "15:00";
    public bool PickupEnabled { get; init; }
    public string PickupStart { get; init; } = "11:00";
    public string PickupEnd { get; init; } = "21:30";
    public int LeadMinutes { get; init; } = 30;
    public int DiscountPercent { get; init; }
    public string Revision { get; init; } = "";

    // Supplied by the server on admin reads and never persisted.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Today { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Now { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? TimeZoneId { get; init; }

    internal bool IsValid() =>
        Revision != null && LeadMinutes is >= 10 and <= 180 && DiscountPercent is >= 0 and <= 50 &&
        ValidWindow(LunchStart, LunchEnd) && ValidWindow(PickupStart, PickupEnd);

    private static bool ValidWindow(string start, string end) =>
        TimeOnly.TryParseExact(start, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var from) &&
        TimeOnly.TryParseExact(end, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var until) &&
        from < until;
}

public sealed record LunchMenu(string Date, bool Published, string Photo, string Revision)
{
    internal static bool ValidDate(string date) =>
        DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    internal bool IsValid(string date) => Date == date && ValidDate(date) && Revision != null &&
        (Photo == "" ? !Published : LunchPhoto.IsValid(Photo));
}

public sealed record PickupDish(int Id, string Name, string Description, int PriceMinor, string Category, string Weight);

public sealed record PickupCatalog(
    string Date, string Now, string TimeZoneId, string ServerNowUtc, int RefreshInSeconds,
    bool PickupEnabled, int DiscountPercent, string PickupStart, string PickupEnd, string LunchStart, string LunchEnd,
    IReadOnlyList<string> Slots, LunchMenu? Lunch, IReadOnlyList<PickupDish> Menu);
