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
    // Older photos and clients have no dishes field. Reads always expose an array,
    // but only an explicit [] on write can remove an existing list.
    private readonly LunchDish[]? suppliedDishes;
    public LunchDish[] Dishes { get => suppliedDishes ?? []; init => suppliedDishes = value; }
    internal bool DishesSupplied => suppliedDishes != null;
    public bool Reviewed { get; init; }

    internal static bool ValidDate(string date) =>
        DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    internal bool IsValid(string date) => Date == date && ValidDate(date) && Revision != null &&
        Dishes.Length <= 80 && Dishes.All(x => x != null && x.IsValid()) &&
        Dishes.Select(x => x.Id).Distinct().Count() == Dishes.Length &&
        (!Published || Dishes.Length == 0 || Reviewed) &&
        (Photo == "" ? !Published && Dishes.Length == 0 : LunchPhoto.IsValid(Photo));
}

public sealed record LunchDish(int Id, string Name, string Description, string Category, int? WeightGrams, int PriceMinor)
{
    internal bool IsValid() => Id is >= 1 and <= 80 && PriceMinor is >= 1 and <= 1_000_000 &&
        WeightGrams is null or (>= 1 and <= 9999) &&
        Name is { Length: <= 150 } && Name.Trim().Length >= 2 && !Name.Any(char.IsControl) &&
        Category is { Length: <= 80 } && !Category.Any(char.IsControl) &&
        Description is { Length: <= 400 } && !Description.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t'));

    internal LunchDish Clean() => this with
    {
        Name = string.Join(' ', Name.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)),
        Category = Category.Trim(),
        Description = Description.Trim()
    };
}

public sealed record LunchDictionary(string[] Names);

public sealed record PickupDish(int Id, string Name, string Description, int PriceMinor, string Category, string Weight);

public sealed record PickupCatalog(
    string Date, string Now, string TimeZoneId, string ServerNowUtc, int RefreshInSeconds,
    bool PickupEnabled, int DiscountPercent, string PickupStart, string PickupEnd, string LunchStart, string LunchEnd,
    IReadOnlyList<string> Slots, LunchMenu? Lunch, IReadOnlyList<PickupDish> Menu)
{
    public int LeadMinutes { get; init; }
    public bool EmailConfirmationEnabled { get; init; }
}
