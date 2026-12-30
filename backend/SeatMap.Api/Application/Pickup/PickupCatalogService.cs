using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Application.Pickup;

public sealed class PickupCatalogService(
    AppDbContext db, TenantBrandingService branding, RestaurantClosureService closures, TimeProvider time)
{
    private const string SettingsKey = "pickup:settings:v1";
    private const string DictionaryKey = "pickup:lunch-dictionary:v1";
    private static string LunchKey(string date) => $"pickup:lunch:v1:{date}";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;
    private static TimeSpan Clock(string value) => TimeOnly.ParseExact(value, "HH:mm", Invariant).ToTimeSpan();

    public async Task<PickupCatalog> GetAsync(string language, bool catalog, CancellationToken ct)
    {
        var settings = await ReadSettingsAsync(ct);
        var zone = TimeZoneInfo.FindSystemTimeZoneById((await branding.GetAsync()).TimeZoneId);
        var closure = settings.PickupEnabled || settings.LunchEnabled ? await closures.GetAsync() : null;
        var utc = time.GetUtcNow();
        var local = TimeZoneInfo.ConvertTime(utc, zone);
        var date = local.ToString("yyyy-MM-dd", Invariant);
        var closed = closure != null && RestaurantClosureService.Contains(closure, DateOnly.FromDateTime(local.Date));
        var slots = new List<string>();
        LunchMenu? lunch = null;
        var refresh = 300;

        void RefreshAfter(TimeSpan delay) =>
            refresh = Math.Min(refresh, Math.Max(1, (int)delay.TotalSeconds));

        RefreshAfter(TimeSpan.FromDays(1) - local.TimeOfDay);
        if (!closed && settings.LunchEnabled)
        {
            var start = Clock(settings.LunchStart);
            var end = Clock(settings.LunchEnd);
            if (local.TimeOfDay < start) RefreshAfter(start - local.TimeOfDay);
            else if (local.TimeOfDay < end)
            {
                RefreshAfter(end - local.TimeOfDay);
                var today = await GetLunchAsync(date, ct);
                if (today.Published && today.IsValid(date)) lunch = today;
            }
        }

        if (!closed && settings.PickupEnabled)
        {
            var start = Clock(settings.PickupStart);
            var end = Clock(settings.PickupEnd);
            var earliest = utc.UtcDateTime.AddMinutes(settings.LeadMinutes);
            // Align in the restaurant's wall clock, but measure actual preparation time
            // in UTC. The HH:mm contract cannot identify a repeated hour on DST changes.
            for (var minute = (int)Math.Ceiling(start.TotalMinutes / 15) * 15; minute < end.TotalMinutes; minute += 15)
            {
                var candidate = local.Date.AddMinutes(minute);
                if (zone.IsInvalidTime(candidate) || zone.IsAmbiguousTime(candidate)) continue;
                var slotUtc = TimeZoneInfo.ConvertTimeToUtc(candidate, zone);
                if (slotUtc < earliest) continue;
                if (slots.Count == 0) RefreshAfter(slotUtc - earliest);
                slots.Add(candidate.ToString("HH:mm", Invariant));
            }
        }

        var menu = catalog && settings.PickupEnabled ? await GetMenuAsync(language, ct) : [];
        return new PickupCatalog(date, local.ToString("HH:mm", Invariant), zone.Id,
            utc.UtcDateTime.ToString("O", Invariant), refresh, settings.PickupEnabled, settings.DiscountPercent,
            settings.PickupStart, settings.PickupEnd, settings.LunchStart, settings.LunchEnd, slots, lunch, menu)
        {
            LeadMinutes = settings.LeadMinutes,
            EmailConfirmationEnabled = branding.NotificationsEnabled &&
                !string.IsNullOrWhiteSpace(branding.GetEmailConfiguration("RESEND_API_KEY")) &&
                (branding.IsCasa || !string.IsNullOrWhiteSpace(branding.GetEmailConfiguration("FROM_EMAIL")))
        };
    }

    private async Task<PickupDish[]> GetMenuAsync(string language, CancellationToken ct)
    {
        // Project before materializing: ImageUrl may hold an entire inline image.
        var dishes = await db.MenuItems.AsNoTracking()
            .Where(x => x.IsActive && x.Id > 0 && x.Department.ToLower() == "kitchen")
            .OrderBy(x => x.Category).ThenBy(x => x.NameBg).ThenBy(x => x.Id)
            .Select(x => new
            {
                x.Id, x.NameBg, x.DescriptionBg, x.Price, x.Category, x.Weight,
                Name = language == "en" ? x.NameEn : language == "ru" ? x.NameRu : x.NameBg,
                Description = language == "en" ? x.DescriptionEn : language == "ru" ? x.DescriptionRu : x.DescriptionBg
            }).ToListAsync(ct);
        return dishes.Where(x => !string.IsNullOrWhiteSpace(x.NameBg) &&
                x.Price is > 0 and <= 10000 && decimal.Round(x.Price, 2) == x.Price)
            .Select(x => new PickupDish(x.Id, string.IsNullOrWhiteSpace(x.Name) ? x.NameBg : x.Name,
                string.IsNullOrWhiteSpace(x.Description) ? x.DescriptionBg ?? "" : x.Description,
                (int)(x.Price * 100), x.Category ?? "", x.Weight ?? "")).ToArray();
    }

    public async Task<PickupSettings> GetSettingsAsync(CancellationToken ct) =>
        await WithClockAsync(await ReadSettingsAsync(ct));

    private async Task<PickupSettings> WithClockAsync(PickupSettings settings)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById((await branding.GetAsync()).TimeZoneId);
        var local = TimeZoneInfo.ConvertTime(time.GetUtcNow(), zone);
        return settings with
        {
            Today = local.ToString("yyyy-MM-dd", Invariant),
            Now = local.ToString("HH:mm", Invariant),
            TimeZoneId = zone.Id
        };
    }

    private async Task<PickupSettings> ReadSettingsAsync(CancellationToken ct) =>
        await ReadAsync<PickupSettings>(SettingsKey, ct) ?? new PickupSettings { DiscountPercent = branding.IsCasa ? 10 : 0 };

    public async Task<LunchMenu> GetLunchAsync(string date, CancellationToken ct) =>
        await ReadAsync<LunchMenu>(LunchKey(date), ct) ?? new LunchMenu(date, false, "", "");

    public async Task<LunchDictionary> GetLunchDictionaryAsync(CancellationToken ct) =>
        await ReadAsync<LunchDictionary>(DictionaryKey, ct) ?? new LunchDictionary([]);

    private async Task<T?> ReadAsync<T>(string key, CancellationToken ct) where T : class
    {
        var json = await db.AppSettings.AsNoTracking().Where(x => x.Key == key)
            .Select(x => x.Value).SingleOrDefaultAsync(ct);
        return json == null ? null : JsonSerializer.Deserialize<T>(json, Json);
    }

    internal async Task<PickupSettings?> SaveSettingsAsync(PickupSettings request, HttpContext context, AuditService audit, CancellationToken ct)
    {
        var saved = await SaveAsync(SettingsKey, request.Revision, request with
        {
            Today = null, Now = null, TimeZoneId = null, Revision = Guid.NewGuid().ToString("N")
        }, context, audit, ct);
        return saved == null ? null : await WithClockAsync(saved);
    }

    internal Task<LunchMenu?> SaveLunchAsync(LunchMenu request, HttpContext context, AuditService audit, CancellationToken ct) =>
        SaveAsync(LunchKey(request.Date), request.Revision, request with
        {
            Revision = Guid.NewGuid().ToString("N"),
            Dishes = request.Dishes.Select(x => x.Clean()).ToArray(),
            Reviewed = request.Reviewed && request.Dishes.Length != 0
        }, context, audit, ct, request.DishesSupplied);

    private sealed record StoredVersion(string Revision, LunchDish[]? Dishes);

    private async Task<T?> SaveAsync<T>(string key, string expectedRevision, T next,
        HttpContext context, AuditService audit, CancellationToken ct, bool dishesSupplied = true) where T : class
    {
        var json = JsonSerializer.Serialize(next, Json);
        await using var transaction = await PickupWrite.BeginAsync(db, ct);
        var current = await ReadAsync<StoredVersion>(key, ct);
        if ((current?.Revision ?? "") != expectedRevision || (!dishesSupplied && current?.Dishes is { Length: > 0 }))
            return null;

        var now = time.GetUtcNow().UtcDateTime;
        await StoreAsync(key, json, now, current == null, ct);
        if (next is LunchMenu { Published: true, Reviewed: true, Dishes.Length: > 0 } lunch)
        {
            // Inside the same tenant transaction as the publication. Only the
            // verified spelling is reused; every price remains date-specific.
            var previous = await ReadAsync<LunchDictionary>(DictionaryKey, ct);
            var names = lunch.Dishes.Select(x => x.Name).Concat(previous?.Names ?? [])
                .Distinct(StringComparer.OrdinalIgnoreCase).Take(500).ToArray();
            await StoreAsync(DictionaryKey, JsonSerializer.Serialize(new LunchDictionary(names), Json), now, previous == null, ct);
        }

        // RecordAsync saves the setting and audit entry together. No photo or request
        // content is copied to the audit log.
        await audit.RecordAsync(context, "pickup-update", typeof(T).Name, key);
        await transaction.CommitAsync(ct);
        return next;
    }

    private async Task StoreAsync(string key, string json, DateTime now, bool create, CancellationToken ct)
    {
        if (create)
            db.AppSettings.Add(new AppSetting { Key = key, Value = json, UpdatedAtUtc = now });
        else
            await db.AppSettings.Where(x => x.Key == key).ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.Value, json).SetProperty(x => x.UpdatedAtUtc, now), ct);
    }
}
