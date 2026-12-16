using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Platform.Data;
using SeatMap.Api.Services.Sommelier;
using SeatMap.Domain.Sommelier;

namespace SeatMap.Api.Application.Sommelier;

/// <summary>Both public reads use the same local inventory and platform verification.</summary>
public sealed class GetDishPairings(AppDbContext db, PlatformDbContext? platform)
{
    private sealed record Entry(int Id, string Department, string Category, decimal Price, string Weight,
        string NameBg, string NameEn, string NameRu, string DescriptionBg, string DescriptionEn, string DescriptionRu,
        SommelierProfile? Profile)
    {
        public string Names => $"{NameBg} {NameEn} {NameRu}";
        public string Descriptions => $"{DescriptionBg} {DescriptionEn} {DescriptionRu}";
        public long PriceMinor => (long)(Price * 100);
        public string Name(string language) => Local(language, NameBg, NameEn, NameRu);
        public string Description(string language) => Local(language, DescriptionBg, DescriptionEn, DescriptionRu);
        public bool IsDish => (Profile is null or { Kind: "dish" }) && WineMenu.IsDish(Department, Category, Names);
        private static string Local(string language, string bg, string en, string ru) =>
            language == "en" && !string.IsNullOrWhiteSpace(en) ? en :
            language == "ru" && !string.IsNullOrWhiteSpace(ru) ? ru : bg;
    }

    private sealed record Offer(Entry Item, SommelierWine? Wine)
    {
        public WineTraits Traits => new(Wine!.Style, Wine.Body, Wine.Acidity, Wine.Sweetness, Wine.Tannin, Wine.Alcohol);
    }

    // Menu photos can be multi-megabyte data URLs. Read them only for the final
    // verified recommendations where the existing mobile contract includes them.
    private IQueryable<Entry> Entries(int? id, string? department) =>
        from m in db.MenuItems.AsNoTracking()
        join profile in db.SommelierProfiles.AsNoTracking() on m.Id equals profile.MenuItemId into profiles
        from p in profiles.DefaultIfEmpty()
        where m.IsActive && m.Price > 0 && m.Price <= 10000 &&
              (id == null || m.Id == id) && (department == null || m.Department.ToLower() == department)
        orderby m.Id
        select new Entry(m.Id, m.Department, m.Category, m.Price, m.Weight, m.NameBg, m.NameEn, m.NameRu,
            m.DescriptionBg, m.DescriptionEn, m.DescriptionRu, p);

    private static bool ValidPrice(Entry item) => decimal.Round(item.Price, 2) == item.Price;
    private static bool Named(Entry item) => !string.IsNullOrWhiteSpace(item.NameBg);

    private async Task<Offer[]> Offers(CancellationToken ct)
    {
        var menu = await Entries(null, "bar").ToListAsync(ct);
        var listings = menu.Where(item => Named(item) && ValidPrice(item) &&
            (item.Profile is null or { Kind: "wine", Available: true }) &&
            WineMenu.IsListing(item.Department, item.Category, item.Names, item.Descriptions, item.Profile?.Verified == true)).ToArray();
        var ids = listings.Where(x => x.Profile is { Verified: true, Serving: "glass" or "bottle" })
            .Select(x => x.Profile!.WineId).OfType<Guid>().Where(id => id != Guid.Empty).Distinct().ToArray();
        Dictionary<Guid, SommelierWine> wines = platform == null || ids.Length == 0 ? [] :
            await platform.SommelierWines.AsNoTracking()
                .Where(w => ids.Contains(w.Id) && w.Verified).ToDictionaryAsync(w => w.Id, ct);

        return listings.Select(item =>
        {
            var profile = item.Profile;
            var wine = profile is { Verified: true, WineId: Guid id, Serving: "glass" or "bottle" }
                ? wines.GetValueOrDefault(id) : null;
            if (wine == null || string.IsNullOrWhiteSpace(wine.Source) ||
                !WineMenu.IsConsistent(item.Category, item.Names, item.Descriptions, item.Weight, wine.Name, wine.Style, profile!.Serving))
                wine = null;
            return new Offer(item, wine);
        }).ToArray();
    }

    public async Task<object> Menu(string language, CancellationToken ct)
    {
        var wines = (await Offers(ct)).Where(o => o.Wine != null).Select(o => new
        {
            menuItemId = o.Item.Id, name = o.Item.Name(language), priceMinor = o.Item.PriceMinor,
            currency = "EUR", volume = o.Item.Weight
        }).ToArray();
        if (wines.Length == 0) return new { wines, dishes = Array.Empty<object>() };
        var menu = await Entries(null, "kitchen").ToListAsync(ct);
        var dishes = menu.Where(i => Named(i) && ValidPrice(i) && i.IsDish).Select(i => new
        {
            menuItemId = i.Id, name = i.Name(language), description = i.Description(language), weight = i.Weight
        }).ToArray();
        return new { wines, dishes };
    }

    public async Task<object?> Recommend(SommelierRequest request, CancellationToken ct)
    {
        var item = await Entries(request.DishId, null).SingleOrDefaultAsync(ct);
        if (item == null || !Named(item) || !ValidPrice(item) || !item.IsDish) return null;
        var offers = await Offers(ct);
        var candidates = offers.Where(o => (request.MaxPriceMinor == null || o.Item.PriceMinor <= request.MaxPriceMinor) &&
            (request.Style == null || o.Wine?.Style == request.Style) &&
            (request.Serving == null || o.Wine != null && o.Item.Profile?.Serving == request.Serving)).ToArray();
        var verifiedDish = item.Profile is { Verified: true } && platform != null;
        var rules = platform == null || !verifiedDish && candidates.All(o => o.Wine == null)
            ? new Dictionary<string, int>()
            : await platform.SommelierRules.AsNoTracking().Where(x => x.Enabled).ToDictionaryAsync(x => x.Code, x => x.Weight, ct);
        if (verifiedDish && rules.Count == 0) return new { status = "not_configured", recommendations = Array.Empty<object>() };

        var cue = MenuPairing.Recognize(item.Category, item.Names, item.Descriptions);
        var ranked = candidates.Where(o => o.Wine != null)
            .Select(o => (Offer: o, Match: Match(o, verifiedDish ? item.Profile : null, cue, rules)))
            .Where(x => x.Match.HasValue)
            .OrderByDescending(x => x.Match!.Value.Score + x.Offer.Traits.PreferenceBonus(request.Preference))
            .ThenBy(x => x.Offer.Item.PriceMinor).ThenBy(x => x.Offer.Item.Id)
            .DistinctBy(x => x.Offer.Wine!.Id).Take(3).ToArray();
        var ids = ranked.Select(x => x.Offer.Item.Id).ToArray();
        Dictionary<int, string> images = !verifiedDish || ids.Length == 0 ? [] :
            await db.MenuItems.AsNoTracking().Where(x => x.IsActive && ids.Contains(x.Id))
                .Select(x => new { x.Id, x.ImageUrl }).ToDictionaryAsync(x => x.Id, x => x.ImageUrl, ct);
        var words = new PairingExplanation(request.Language);
        var pairings = ranked.Select(x =>
        {
            var entry = x.Offer.Item;
            var reasons = x.Match!.Value.Reasons;
            return new
            {
                menuItemId = entry.Id, name = entry.Name(request.Language),
                wineName = x.Offer.Wine!.Name, priceMinor = entry.PriceMinor, currency = "EUR",
                volume = entry.Weight, serving = entry.Profile!.Serving, style = x.Offer.Wine.Style,
                image = images.GetValueOrDefault(entry.Id, ""), reasons, estimated = !verifiedDish,
                why = words.Why(cue, reasons, verifiedDish ? item.Profile : null, x.Offer.Traits),
                taste = words.Taste(x.Offer.Traits),
                ask = words.Ask(entry.Name(request.Language), entry.Profile.Serving, entry.Weight, entry.Price)
            };
        }).ToArray();
        if (verifiedDish)
            return new { status = pairings.Length > 0 ? "ok" : offers.Length == 0 ? "no_wines" : "no_match", recommendations = pairings };

        // Older clients display menuOptions for an unprofiled dish. Each suggestion
        // is separate, never promoted to the verified recommendations collection.
        var options = candidates.OrderBy(o => o.Item.PriceMinor).ThenBy(o => o.Item.Id).Take(6).Select(o => new
        {
            menuItemId = o.Item.Id, name = o.Item.Name(request.Language), wineName = o.Item.NameBg,
            volume = o.Item.Weight, priceMinor = o.Item.PriceMinor, currency = "EUR", reasons = Array.Empty<string>()
        }).ToArray();
        return new
        {
            status = offers.Length == 0 ? "no_wines" : options.Length == 0 ? "no_match" : "consultation",
            recommendations = Array.Empty<object>(), suggestedPairings = pairings, menuOptions = options
        };
    }

    private static (int Score, string[] Reasons)? Match(Offer offer, SommelierProfile? dish, DishCue cue,
        IReadOnlyDictionary<string, int> rules)
    {
        if (dish != null) return SommelierScoring.Score(dish, offer.Wine!, rules);
        var reason = offer.Traits.EstimatedReason(cue);
        return reason != null && rules.ContainsKey(reason) ? (rules[reason], [reason]) : null;
    }
}
