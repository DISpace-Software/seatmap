using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Application.Pickup;
using SeatMap.Api.Models;

internal static partial class PickupChecks
{
    private static async Task<string[]> NamesAsync(Restaurant r) =>
        Value<LunchDictionary>(await r.Admin.LunchDictionary(Ct)).Names;

    private static async Task StructuredLunchAsync(Restaurant other)
    {
        await using var r = new Restaurant("casa-di-fratelli");
        await r.InitializeAsync();
        r.Clock.At(12, 0);
        await r.SaveAsync((await r.Catalog.GetSettingsAsync(Ct)) with { LunchEnabled = true, PickupEnabled = true });
        r.Db.MenuItems.Add(new MenuItem { Id = 1, NameBg = "Салата", Price = 10.05m });

        // Simulate the document actually stored by the original photo-only API.
        var old = new { date = Date, published = true, photo = Photo, revision = "old" };
        r.Db.AppSettings.Add(new AppSetting { Key = "pickup:lunch:v1:" + Date, Value = JsonSerializer.Serialize(old, Json) });
        await r.Db.SaveChangesAsync();
        foreach (var date in new[] { Date, Tomorrow })
        {
            var wire = Ok(await r.Admin.Lunch(date, Ct));
            Check(wire.GetProperty("dishes").GetArrayLength() == 0 && !wire.GetProperty("reviewed").GetBoolean(),
                "old and missing dates always advertise the structured lunch contract");
        }
        Check((await r.PublicAsync()).Lunch is { Photo: Photo, Dishes.Length: 0, Reviewed: false },
            "existing photo-only menus stay public");
        var photo = await r.SaveAsync(JsonSerializer.Deserialize<LunchMenu>(JsonSerializer.Serialize(old, Json), Json)!);
        var text = new PickupRequest(Guid.NewGuid(), "Example Guest", "1234567", null, Date, "12:45",
            [], [new("Soup", 1)], photo.Revision, 10, 0);
        Error(await r.Orders.Place(text with { Items = [new("lunch:1", 1, 1)], LunchItems = [] }, Ct), 409, "ITEM_UNAVAILABLE");
        var legacyReceipt = Value<PickupReceipt>(await r.Orders.Place(text, Ct));

        var soup = new LunchDish(1, "  Пилешка   супа  ", "с лимон", "Супи", 250, 290);
        var bread = new LunchDish(80, "Хляб", "", "", null, 35);
        var menu = photo with { Published = false, Dishes = [bread, soup] };
        foreach (var invalid in new[]
        {
            soup with { Id = 0 }, soup with { Id = 81 }, soup with { Name = null! }, soup with { Name = " x " },
            soup with { Name = new string('a', 151) }, soup with { Name = "A\nB" }, soup with { Description = null! },
            soup with { Description = new string('x', 401) }, soup with { Category = new string('x', 81) },
            soup with { Category = null! }, soup with { WeightGrams = 0 }, soup with { WeightGrams = 10000 },
            soup with { PriceMinor = 0 }, soup with { PriceMinor = 1_000_001 }
        }) Error(await r.Admin.SaveLunch(Date, menu with { Dishes = [invalid] }, Ct), 400, "INVALID_LUNCH");
        foreach (var invalid in new[]
        {
            menu with { Dishes = [null!] }, menu with { Dishes = [soup, soup] }, menu with { Photo = "" },
            menu with { Published = true }, menu with { Dishes = Enumerable.Repeat(soup, 81).ToArray() }
        }) Error(await r.Admin.SaveLunch(Date, invalid, Ct), 400, "INVALID_LUNCH");
        Check(SameLunch((await r.PublicAsync()).Lunch, photo), "invalid updates preserve the public photo");

        var draft = await r.SaveAsync(menu);
        Check(draft is { Reviewed: false, Dishes: [{ Id: 80, WeightGrams: null }, { Id: 1, Name: "Пилешка супа" }] } &&
            SameLunch(await r.Catalog.GetLunchAsync(Date, Ct), draft) && (await r.PublicAsync()).Lunch == null,
            "unreviewed drafts preserve display order and stay private");
        draft = await r.SaveAsync(draft with { Reviewed = true });
        Check((await NamesAsync(r)).Length == 0, "drafts cannot train the dictionary");
        var published = await r.SaveAsync(draft with { Published = true });
        Check(SameLunch((await r.PublicAsync()).Lunch, published), "reviewed lunch appears independently of regular menu retrieval");
        r.Admin.Request.Headers["X-Lunch-Revision"] = published.Revision;
        Check(SameLunch(Value<PickupCatalog>(await r.Admin.Get()).Lunch, published with { Photo = "" }),
            "photo reuse does not hide dishes, prices or revision");
        var oldWriter = JsonSerializer.Deserialize<LunchMenu>(
            JsonSerializer.Serialize(old with { revision = published.Revision }, Json), Json)!;
        Error(await r.Admin.SaveLunch(Date, oldWriter, Ct), 409, "VERSION_CONFLICT");
        Error(await r.Admin.SaveLunch(Date, oldWriter with { Published = false, Photo = "" }, Ct), 409, "VERSION_CONFLICT");
        Error(await r.Admin.SaveLunch(Date, published with { Revision = draft.Revision, Dishes = [soup with { Name = "Stale" }] }, Ct),
            409, "VERSION_CONFLICT");
        Check(SameLunch((await r.PublicAsync()).Lunch, published) &&
            (await NamesAsync(r)).SequenceEqual(["Хляб", "Пилешка супа"]) && (await NamesAsync(other)).Length == 0,
            "missing dishes or stale revision cannot overwrite prices or teach unverified names in either tenant");

        // A receipt still follows its original pricing mode after a new list goes live.
        Check(Value<PickupReceipt>(await r.Orders.Place(text, Ct)).Id == legacyReceipt.Id,
            "photo-only retries remain idempotent after publication");
        var confirmed = Ok(await r.Orders.Update(legacyReceipt.Id,
            new("accepted", "pending", true, [new("lunch:0", 400)]), Ct));
        Check(confirmed.GetProperty("totalMinor").GetInt32() == 360, "old receipts retain phone pricing");
        await StructuredOrdersAsync(r, published, text);
        await DictionaryAsync(r, other, await r.Catalog.GetLunchAsync(Date, Ct));
    }

    private static async Task StructuredOrdersAsync(Restaurant r, LunchMenu published, PickupRequest text)
    {
        var request = text with
        {
            RequestId = Guid.NewGuid(), LunchRevision = published.Revision, LunchItems = [],
            Items = [new("menu:1", 1, 1005), new("lunch:1", 2, 290), new("lunch:80", 1, 35)], TotalMinor = 1458
        };
        var soup = request.Items[1];
        foreach (var invalid in new[]
        {
            request with { LunchRevision = null }, request with { LunchRevision = text.LunchRevision },
            request with { LunchItems = text.LunchItems }, request with { Items = [], LunchItems = text.LunchItems, TotalMinor = 0 },
            request with { Items = [soup with { Key = "lunch:01" }] }, request with { Items = [soup with { Key = "lunch:2" }] }
        }) Error(await r.Orders.Place(invalid, Ct), 409, "ITEM_UNAVAILABLE");
        Error(await r.Orders.Place(request with { Items = [soup, soup] }, Ct), 400, "INVALID_ORDER");
        Error(await r.Orders.Place(request with { Items = [soup with { PriceMinor = 1 }], TotalMinor = 2 }, Ct), 409, "PRICE_CHANGED");
        Error(await r.Orders.Place(request with { TotalMinor = 1457 }, Ct), 409, "PRICE_CHANGED");
        Error(await r.Orders.Place(request with { Date = Tomorrow }, Ct), 409, "SLOT_UNAVAILABLE");
        Error(await r.Orders.Place(request with { Time = "15:00" }, Ct), 409, "SLOT_UNAVAILABLE");
        r.Clock.At(15, 0);
        Error(await r.Orders.Place(request with { Time = "16:00" }, Ct), 409, "ITEM_UNAVAILABLE");
        r.Clock.At(12, 0);
        var mixed = Value<PickupReceipt>(await r.Orders.Place(request, Ct));
        Check(mixed is { NeedsPricing: false, HasLunch: true, SubtotalMinor: 1620, DiscountMinor: 162, TotalMinor: 1458 } &&
            mixed.Items.SequenceEqual([new("menu:1", "Салата", 1005, 1), new("lunch:1", "Пилешка супа", 290, 2),
                new OrderLine("lunch:80", "Хляб", 35, 1)]), "mixed order uses the two separate catalogues and one discount");
        var only = Value<PickupReceipt>(await r.Orders.Place(request with
        {
            RequestId = Guid.NewGuid(), Items = [request.Items[2]], TotalMinor = 31, LunchItems = null
        }, Ct));
        Check(only is { NeedsPricing: false, HasLunch: true, DiscountMinor: 4, TotalMinor: 31 },
            "a structured-only lunch has a final amount with half-up rounding");

        var replaced = await r.SaveAsync(published with { Dishes = [published.Dishes[1] with { Name = "пилешка супа", PriceMinor = 450 }] });
        Error(await r.Orders.Place(request with { RequestId = Guid.NewGuid() }, Ct), 409, "ITEM_UNAVAILABLE");
        Error(await r.Orders.Place(request with { LunchRevision = replaced.Revision }, Ct), 409, "REQUEST_CONFLICT");
        Check(Value<PickupReceipt>(await r.Orders.Place(request, Ct)).Id == mixed.Id,
            "a retry preserves its original receipt and includes the lunch revision in the fingerprint");
        Error(await r.Orders.Update(mixed.Id, new("accepted", "pending", true, [new("lunch:1", 1)]), Ct), 400, "INVALID_PRICES");
        var accepted = Ok(await r.Orders.Update(mixed.Id, new("accepted", "pending"), Ct));
        Check(accepted.GetProperty("totalMinor").GetInt32() == 1458 &&
            Value<PickupReceipt>(await r.Orders.Current(request.RequestId.ToString(), Ct)).Items.SequenceEqual(mixed.Items),
            "staff can accept a priced order without altering prices after republication");
    }

    private static async Task DictionaryAsync(Restaurant r, Restaurant other, LunchMenu menu)
    {
        Check((await NamesAsync(r)).SequenceEqual(["пилешка супа", "Хляб"]),
            "new spelling wins with case-insensitive de-duplication, preserving older names");
        var row = await r.Db.AppSettings.AsNoTracking().SingleAsync(x => x.Key == "pickup:lunch-dictionary:v1");
        using var stored = JsonDocument.Parse(row.Value);
        var names = stored.RootElement.EnumerateObject().Single();
        Check(names.Name == "names" && names.Value.EnumerateArray().All(x => x.ValueKind == JsonValueKind.String),
            "the stored dictionary contains no structured prices, weights, photos or descriptions");
        var separate = await other.SaveAsync(menu with { Revision = "", Dishes = [menu.Dishes[0] with { Name = "Other kitchen" }] });
        Check((await NamesAsync(other)).SequenceEqual(["Other kitchen"]) && !(await NamesAsync(r)).Contains("Other kitchen"),
            "a different restaurant has its own dictionary");

        var item = new LunchDish(1, "OK", new string('d', 400), new string('c', 80), 9999, 1);
        for (var batch = 0; batch < 8; batch++)
        {
            var dishes = Enumerable.Range(1, 80).Select(id => item with
            {
                Id = id, Name = $"Course {batch}-{id}".PadRight(150, 'x'), PriceMinor = batch == 0 ? 1 : 1_000_000
            }).ToArray();
            menu = await r.SaveAsync(menu with { Dishes = dishes });
        }
        var recent = await NamesAsync(r);
        Check(recent.Length == 500 && recent[0] == menu.Dishes[0].Name && recent.All(x => !x.StartsWith("Course 0-")) &&
            recent.Distinct().Count() == 500 && (await NamesAsync(other)).SequenceEqual([separate.Dishes.Single().Name]),
            "keep only names from the most recent publications and only for this tenant");
        var largest = new PickupRequest(Guid.NewGuid(), "Example Guest", "1234567", null, Date, "12:45",
            menu.Dishes.Take(40).Select(x => new PickupItem($"lunch:{x.Id}", 20, x.PriceMinor)).ToArray(),
            [], menu.Revision, 10, 720_000_000);
        Check(Value<PickupReceipt>(await r.Orders.Place(largest, Ct)).TotalMinor == 720_000_000,
            "maximum cart quantities and prices must not overflow the discount calculation");

        var clear = JsonSerializer.Deserialize<LunchMenu>(
            JsonSerializer.Serialize(new { menu.Date, menu.Photo, menu.Published, menu.Revision, dishes = Array.Empty<LunchDish>() }, Json), Json)!;
        var photo = await r.SaveAsync(clear);
        Check((await r.PublicAsync()).Lunch is { Dishes.Length: 0, Reviewed: false } && (await NamesAsync(r)).SequenceEqual(recent),
            "explicit empty dishes switch back to the photo flow without training or erasing history");
        await r.SaveAsync(photo with { Photo = "", Published = false });
        Check((await r.PublicAsync()).Lunch == null, "photo and list can be removed together");
    }
}
