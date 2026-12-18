using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Services;

internal sealed class RestaurantClosureChangedException : Exception;

public sealed record RestaurantClosurePeriod(DateOnly StartDate, DateOnly EndDate, string Message)
{
    public DateOnly ReopenDate => EndDate.AddDays(1);
}

public sealed record RestaurantClosureSettings(
    bool Enabled,
    DateOnly StartDate,
    DateOnly EndDate,
    string Message)
{
    public DateOnly ReopenDate => EndDate.AddDays(1);
    // Omitted by older clients. An explicit empty list removes the extra periods.
    public List<RestaurantClosurePeriod>? AdditionalPeriods { get; init; }

    // Client precondition only. The server derives the current value from the calendar.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Revision { get; init; }

    public IEnumerable<RestaurantClosurePeriod> Periods() =>
        (AdditionalPeriods ?? []).Prepend(new RestaurantClosurePeriod(StartDate, EndDate, Message));

    public RestaurantClosurePeriod? ForDate(DateOnly date) => Enabled
        ? Periods().FirstOrDefault(p => p.StartDate <= date && date <= p.EndDate)
        : null;

    // Older clients and the home page announcement read only the top-level period.
    public RestaurantClosureSettings ForDisplay(DateOnly today)
    {
        if (AdditionalPeriods is not { Count: > 0 }) return this;
        var periods = Periods().OrderBy(p => p.StartDate).ToList();
        var current = periods.FirstOrDefault(p => p.EndDate >= today) ?? periods[^1];
        periods.Remove(current);
        return new(Enabled, current.StartDate, current.EndDate, current.Message) { AdditionalPeriods = periods };
    }
}

public sealed class RestaurantClosureService
{
    private const string SettingsKey = "restaurant-closure";
    public const string DefaultMessage =
        "Уважаеми клиенти и приятели,\n" +
        "От 27.07.2026г. до 02.08.2026г.\n" +
        "Ресторантът ще бъде в\n" +
        "ГОДИШЕН ОТПУСК.\n" +
        "Очакваме ви отново на\n" +
        "03.08.2026г.\n" +
        "Благодарим ви за разбирането!";

    private readonly AppDbContext _db;
    private readonly bool _useCasaDefaults;
    private readonly string _tenantId;

    public RestaurantClosureService(AppDbContext db, ICurrentTenant tenant)
    {
        _db = db;
        _tenantId = tenant.TenantId;
        _useCasaDefaults = tenant.IsResolved && tenant.TenantId.Equals("casa-di-fratelli", StringComparison.OrdinalIgnoreCase);
    }

    // The primary period shown to older clients moves with the date. Hash all
    // periods in calendar order so midnight alone never invalidates an editor.
    internal string RevisionFor(RestaurantClosureSettings settings) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Tenant = _tenantId,
            settings.Enabled,
            Periods = settings.Periods().OrderBy(p => p.StartDate).Select(p => new { p.StartDate, p.EndDate, p.Message })
        })));

    public async Task<RestaurantClosureSettings> GetAsync()
    {
        var value = await _db.AppSettings.AsNoTracking()
            .Where(x => x.Key == SettingsKey)
            .Select(x => x.Value)
            .FirstOrDefaultAsync();

        if (!string.IsNullOrWhiteSpace(value))
        {
            try
            {
                var saved = JsonSerializer.Deserialize<RestaurantClosureSettings>(
                    value,
                    new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                if (saved != null)
                    return Normalize(saved);
            }
            catch (JsonException)
            {
                // Invalid legacy data falls back only to this restaurant's defaults.
            }
        }

        if (!_useCasaDefaults)
            return new RestaurantClosureSettings(false, default, default, string.Empty);

        return new RestaurantClosureSettings(
            true,
            new DateOnly(2026, 7, 27),
            new DateOnly(2026, 8, 2),
            DefaultMessage);
    }

    public async Task<RestaurantClosureSettings> SaveAsync(RestaurantClosureSettings settings)
    {
        await using var transaction = _db.Database.CurrentTransaction == null
            ? await RestaurantWriteTransaction.BeginAsync(_db) : null;
        if (settings.Revision != null || settings.AdditionalPeriods == null)
        {
            var current = await GetAsync();
            if (settings.Revision != null && settings.Revision != RevisionFor(current))
                throw new RestaurantClosureChangedException();
            if (settings.AdditionalPeriods == null && current.AdditionalPeriods is { Count: > 0 })
            {
                var previous = current.Periods().FirstOrDefault(p =>
                    p.StartDate == settings.StartDate && p.EndDate == settings.EndDate);
                var otherPeriods = previous != null
                    ? current.Periods().Where(p => p != previous).ToList()
                    : current.ForDisplay(GetRestaurantToday()).AdditionalPeriods;
                settings = settings with { AdditionalPeriods = otherPeriods };
            }
        }
        if (settings.EndDate == DateOnly.MaxValue)
            throw new ArgumentException("Изберете валидна крайна дата.");
        if (settings.AdditionalPeriods is { Count: > 0 } extra)
        {
            if (extra.Any(p => p == null || p.StartDate == default || p.EndDate < p.StartDate ||
                p.EndDate == DateOnly.MaxValue || string.IsNullOrWhiteSpace(p.Message)))
                throw new ArgumentException("Въведете валидни дати и текст за всеки период.");
            var sorted = settings.Periods().OrderBy(p => p.StartDate).ToArray();
            for (var i = 1; i < sorted.Length; i++)
                if (sorted[i].StartDate <= sorted[i - 1].ReopenDate)
                    throw new ArgumentException("Обединете застъпващите се или последователните периоди.");
            settings = settings with { AdditionalPeriods = extra.Select(p => p with { Message = p.Message.Trim() }).ToList() };
        }
        var normalized = Normalize(settings);
        var entity = await _db.AppSettings.FirstOrDefaultAsync(x => x.Key == SettingsKey);
        var json = JsonSerializer.Serialize(normalized);

        if (entity == null)
        {
            entity = new AppSetting { Key = SettingsKey };
            _db.AppSettings.Add(entity);
        }

        entity.Value = json;
        entity.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync();
        if (transaction != null) await transaction.CommitAsync();
        return normalized;
    }

    public static bool Contains(RestaurantClosureSettings settings, DateOnly date) =>
        settings.ForDate(date) != null;

    public static bool IsCurrentlyActive(RestaurantClosureSettings settings)
    {
        var today = GetRestaurantToday();
        return Contains(settings, today);
    }

    private RestaurantClosureSettings Normalize(RestaurantClosureSettings settings)
    {
        var start = settings.StartDate;
        var end = settings.EndDate < start ? start : settings.EndDate;
        var message = string.IsNullOrWhiteSpace(settings.Message)
            ? (_useCasaDefaults ? DefaultMessage : string.Empty)
            : settings.Message.Trim();
        return settings with { StartDate = start, EndDate = end, Message = message, Revision = null };
    }

    internal static DateOnly GetRestaurantToday()
    {
        try
        {
            var timezone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");
            return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, timezone));
        }
        catch
        {
            return DateOnly.FromDateTime(DateTime.Now);
        }
    }
}
