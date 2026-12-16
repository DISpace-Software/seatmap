using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Platform.Data;
using SeatMap.Api.Services.Sommelier;
using SeatMap.Domain.Sommelier;

internal static class MenuAdviceChecks
{
    private static JsonElement Json(IActionResult result) =>
        JsonSerializer.SerializeToElement(((OkObjectResult)result).Value);

    public static async Task Run(AppDbContext db, PlatformDbContext platform, SommelierController controller,
        SommelierController other, Action<bool, string> check, string[] args)
    {
        async Task<JsonElement> Query(int id, string language = "ru", string? preference = null,
            string? serving = null, int? budget = null, string? style = null) =>
            Json(await controller.Recommend(new SommelierRequest
            {
                DishId = id, Language = language, Preference = preference,
                Serving = serving, MaxPriceMinor = budget, Style = style
            }));
        async Task<JsonElement> Menu(string language = "ru") => Json(await controller.Menu(language));
        static int[] Ids(JsonElement response, string field) => response.GetProperty(field).EnumerateArray()
            .Select(i => i.GetProperty("menuItemId").GetInt32()).ToArray();

        var request = new SommelierRequest { DishId = 1, Preference = "random" };
        check(!Validator.TryValidateObject(request, new ValidationContext(request), [], true),
            "Unknown preferences do not silently become automatic");
        var dry = new WineTraits("white", 2, 4, 0, 0, 12m);
        check(dry.EstimatedReason(DishCue.Dessert) == null &&
            (dry with { Sweetness = 5 }).EstimatedReason(DishCue.Dessert) == "sweetness",
            "Estimated dessert advice also requires enough sweetness");
        check((dry with { Sweetness = 1, Alcohol = 14 }).EstimatedReason(DishCue.Chilli) == null &&
            (dry with { Sweetness = 1, Tannin = 4 }).EstimatedReason(DishCue.Chilli) == null &&
            (dry with { Sweetness = 1 }).EstimatedReason(DishCue.Chilli) == "spice",
            "Estimated chilli advice rejects strong alcohol and tannins");
        check(MenuPairing.Recognize("pizza", "Special", "without tomato") == DishCue.Unknown &&
            MenuPairing.Recognize("mains", "Специалитет", "гъбен или пепър сос") == DishCue.Unknown,
            "Negation and unresolved choices are not recipe evidence");
        check((dry with { Body = 4 }).PreferenceBonus("bold") > dry.PreferenceBonus("bold"),
            "A bold preference rewards body");
        var firstDish = await db.MenuItems.SingleAsync(x => x.Id == 1);
        var firstWine = await db.MenuItems.SingleAsync(x => x.Id == 2);
        var dish = await db.SommelierProfiles.SingleAsync(p => p.MenuItemId == 1);
        var firstOffer = await db.SommelierProfiles.SingleAsync(p => p.MenuItemId == 2);
        var firstLabel = await platform.SommelierWines.SingleAsync();
        firstDish.NameBg = "Филе от лаврак";
        firstDish.NameEn = "Sea bass fillet";
        firstDish.NameRu = "Филе сибаса";
        firstDish.DescriptionBg = "Сос beurre blanc";
        firstDish.DescriptionEn = "Beurre blanc sauce";
        firstDish.DescriptionRu = "Соус берблан";
        firstDish.Weight = "280 g";
        firstWine.Weight = "150 ml";
        firstWine.ImageUrl = "test-photo";
        firstLabel.Name = firstWine.NameBg = "Тестово бяло №1";
        firstWine.NameEn = "Test white No. 1";
        firstWine.NameRu = "Тестовое белое №1";
        firstLabel.Acidity = 5;
        firstLabel.Tannin = 1;
        dish.Verified = true;
        var secondLabel = new SommelierWine
        {
            Name = "Тестово бяло №2", Verified = true, Source = "Fixture", Acidity = 4, Body = 2, Alcohol = 12
        };
        platform.SommelierWines.Add(secondLabel);
        db.MenuItems.AddRange(
            new MenuItem { Id = 3, Category = "pizza", NameBg = "Маргарита", NameEn = "Margherita", NameRu = "Маргарита",
                DescriptionBg = "Доматен сос, моцарела, риган и босилек", DescriptionEn = "Tomato sauce, mozzarella, oregano and basil",
                DescriptionRu = "Томатный соус, моцарелла, орегано и базилик", Weight = "430 g", Price = 11 },
            new MenuItem { Id = 4, Department = "Bar", Category = "wine", NameBg = secondLabel.Name,
                NameEn = "Test white No. 2", NameRu = "Тестовое белое №2", Weight = "750 ml", Price = 22.50m });
        var secondOffer = new SommelierProfile { MenuItemId = 4, Kind = "wine", Verified = true,
            Available = true, WineId = secondLabel.Id, Serving = "bottle" };
        db.SommelierProfiles.Add(secondOffer);
        await platform.SaveChangesAsync();
        await db.SaveChangesAsync();

        foreach (var language in new[] { "bg", "en", "ru" })
        {
            var menu = await Menu(language);
            var verified = await Query(1, language);
            var suggested = await Query(3, language);
            check(Ids(menu, "wines").SequenceEqual([2, 4]) && Ids(menu, "dishes").SequenceEqual([1, 3]) &&
                !menu.ToString().Contains("test-photo"), "Localised list contains only active profiles and no images");
            check(verified.GetProperty("status").GetString() == "ok" && Ids(verified, "recommendations").SequenceEqual([2, 4]),
                "Verified wines default to old price ordering");
            var recommendation = verified.GetProperty("recommendations")[0];
            var why = recommendation.GetProperty("why").GetString()!;
            check(why.Contains(language switch { "bg" => "лаврака", "en" => "sea bass", _ => "сибаса" }) &&
                why.Contains(language == "ru" ? "берблан" : "beurre blanc") &&
                why != verified.GetProperty("recommendations")[1].GetProperty("why").GetString(),
                "The verified explanation connects the actual fish and sauce to this wine’s measured traits");
            check(!recommendation.GetProperty("estimated").GetBoolean() &&
                recommendation.GetProperty("image").GetString() == "test-photo" &&
                recommendation.GetProperty("volume").GetString() == "150 ml" &&
                recommendation.GetProperty("ask").GetString()!.Contains("150 ml") &&
                verified.GetProperty("recommendations")[1].GetProperty("ask").GetString()!.Contains("750 ml") &&
                recommendation.GetProperty("ask").GetString()!.Contains(language == "en" ? "€8.00" : "8,00 €") &&
                recommendation.GetProperty("taste").GetString()!.Contains(language switch
                { "bg" => "киселинност", "en" => "acidity", _ => "кислотность" }),
                "Copy uses profile data, locale and actual menu price");
            check(suggested.GetProperty("status").GetString() == "consultation" && Ids(suggested, "recommendations").Length == 0 &&
                Ids(suggested, "suggestedPairings").SequenceEqual([2, 4]) &&
                suggested.GetProperty("suggestedPairings")[0].GetProperty("estimated").GetBoolean() &&
                suggested.GetProperty("suggestedPairings")[0].GetProperty("why").GetString()!.Contains(language switch
                { "bg" => "Домат", "en" => "Tomato", _ => "Томат" }) &&
                !suggested.ToString().Contains("test-photo"), "Estimated advice is separate with real wine, explicit food cue and no photo");
            if (args.Contains("--print-samples"))
            {
                Console.WriteLine($"sample-menu-{language} {menu}");
                Console.WriteLine($"sample-dish-1-{language} {verified}");
                Console.WriteLine($"sample-dish-3-{language} {suggested}");
            }
        }
        await SommelierHttpChecks.Run(db, platform, check);
        check(Ids(await Query(1, preference: "soft"), "recommendations")[0] == 4 &&
            Ids(await Query(1, preference: "fresh"), "recommendations")[0] == 2 &&
            Ids(await Query(3, preference: "soft"), "suggestedPairings")[0] == 4, "Preference breaks ties in both lists");
        check(Ids(await Query(3, preference: "soft", serving: "glass", budget: 800, style: "white"), "suggestedPairings").SequenceEqual([2]) &&
            Ids(await Query(3, preference: "fresh", budget: 799), "suggestedPairings").Length == 0 &&
            Ids(await Query(3, preference: "bold", style: "red"), "suggestedPairings").Length == 0, "Estimates obey all hard filters");
        dish.Sweetness = 5;
        await db.SaveChangesAsync();
        check(Ids(await Query(1, preference: "bold"), "recommendations").Length == 0, "Preference never restores a hard conflict");
        dish.Sweetness = 0;
        dish.Fat = 0;
        await db.SaveChangesAsync();
        check(!(await Query(1)).GetProperty("recommendations")[0].GetProperty("why").GetString()!.Contains("берблан"),
            "A stale recipe does not override the verified dish profile");
        dish.Fat = 4;
        await db.SaveChangesAsync();

        var otherMenu = Json(await other.Menu());
        check(Ids(otherMenu, "wines").Length == 0 && Ids(otherMenu, "dishes").Length == 0,
            "The other tenant cannot borrow a menu from the shared catalogue");
        check(await controller.Recommend(new SommelierRequest { DishId = 2 }) is NotFoundObjectResult, "No wine-as-food pairing");
        firstWine.Department = "Kitchen";
        secondOffer.Available = false;
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0 && Ids(await Query(3), "suggestedPairings").Length == 0,
            "Only bar items and available confirmed offers enter either list");
        firstWine.Department = "Bar";
        await db.SaveChangesAsync();
        firstLabel.Verified = false;
        await platform.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0 && Ids(await Query(3), "suggestedPairings").Length == 0,
            "Catalogue verification is required even if local profiles are verified");
        firstLabel.Verified = true;
        await platform.SaveChangesAsync();
        firstOffer.Verified = false;
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0, "Draft local profile is not a verified wine");
        firstOffer.Verified = true;
        firstWine.Price = 0.001m;
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0, "Reject amounts that cannot be represented in cents");
        firstWine.Price = 8;
        foreach (var size in new[] { "150 / 750 ml", "", "0 мл", "150 g" })
        {
            firstWine.Weight = size;
            await db.SaveChangesAsync();
            check(Ids(await Menu(), "wines").Length == 0 && Ids(await Query(1), "recommendations").Length == 0 &&
                Ids(await Query(3), "suggestedPairings").Length == 0, "Only one unambiguous volume per price");
        }
        firstWine.Weight = "0,15 л";
        await db.SaveChangesAsync();
        check((await Menu()).GetProperty("wines")[0].GetProperty("volume").GetString() == "0,15 л",
            "Preserve the restaurant’s original volume and decimal comma");
        firstWine.Weight = "150 ml";
        firstWine.DescriptionBg = "Червено, бяло, розе";
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0, "A multi-colour offer cannot represent one verified wine");
        firstWine.DescriptionBg = "";
        firstWine.NameEn = "A bottle of white wine";
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0, "Glass mapping cannot override a bottle on the menu");
        firstWine.NameEn = "Red wine";
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0, "A white mapping cannot override a red menu entry");
        firstWine.NameEn = "";
        firstWine.NameBg = "САНГРИЯ";
        await db.SaveChangesAsync();
        check(Ids(await Menu(), "wines").Length == 0 && (await Query(3)).GetProperty("status").GetString() == "no_wines",
            "A misconfigured profile cannot turn sangria into a wine");
        db.MenuItems.AddRange(
            new MenuItem { Id = 5, Department = "Bar", Category = "wine-sangria", NameBg = "ЧАША ВИНО", Price = 3.20m },
            new MenuItem { Id = 6, Department = "Bar", Category = "cocktails", NameBg = "Wine cocktail", Price = 4 },
            new MenuItem { Id = 7, Department = "Kitchen", NameBg = "Chicken in wine sauce", Price = 12 },
            new MenuItem { Id = 8, Department = "Bar", Category = "wine", NameBg = "Wine", IsActive = false, Price = 5 });
        await db.SaveChangesAsync();
        check(Ids(await Query(3), "menuOptions").SequenceEqual([5]) && Ids(await Query(3, serving: "glass"), "menuOptions").Length == 0 &&
            Ids(await Menu(), "wines").Length == 0, "Only genuine generic wine is shown, never certifying an unknown pour");
        check(Ids(await Query(7), "menuOptions").SequenceEqual([5]), "Wine sauce remains food");
        check(await controller.Recommend(new SommelierRequest { DishId = 6 }) is NotFoundObjectResult, "Cocktails are not food");
    }
}
