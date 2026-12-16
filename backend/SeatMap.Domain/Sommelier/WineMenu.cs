using System.Globalization;
using System.Text.RegularExpressions;

namespace SeatMap.Domain.Sommelier;

/// <summary>Separate a dish, a wine-list entry and a uniquely identified wine.</summary>
public static class WineMenu
{
    private static readonly Regex Separators = new(@"[^\p{L}\p{N}]+", RegexOptions.CultureInvariant);
    private static readonly Regex Pour = new(@"^\s*(\d+(?:[.,]\d+)?)\s*(?:ml|мл|l|л|cl|сл)\.?\s*$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    internal static string Words(string value) =>
        " " + Separators.Replace(value.ToLowerInvariant(), " ").Trim() + " ";

    private static bool IsWineSection(string category) => Words(category).Trim() is
        "wine" or "wines" or "wine list" or "wine sangria" or "wine by the glass" or "house wine" or "house wines"
        or "red wine" or "white wine" or "rose wine" or "rosé wine" or "sparkling wine" or "dessert wine"
        or "red wines" or "white wines" or "rose wines" or "rosé wines" or "sparkling wines" or "dessert wines"
        or "вино" or "вина" or "вино и сангрия" or "винена листа" or "винная карта";

    private static bool Has(string words, params string[] terms) =>
        terms.Any(term => words.Contains($" {term} ", StringComparison.Ordinal));

    private static bool IsMixedDrink(string words) => Has(words,
        "sangria", "sangría", "сангрия", "сангрията", "spritz", "шприц", "шприцер", "spritzer",
        "cocktail", "cocktails", "коктейл", "коктейль", "mocktail", "punch", "пунш", "мохито",
        "mulled", "греяно", "глинтвейн", "mimosa", "мимоза", "bellini", "белини", "беллини");

    public static bool IsDish(string department, string category, string names)
    {
        if (!department.Equals("Kitchen", StringComparison.OrdinalIgnoreCase) || IsWineSection(category)) return false;
        var section = Words(category);
        if (Has(section, "drinks", "beverages", "cocktails", "mocktails", "wine", "beer", "coffee",
            "alcohol", "whisky", "vodka", "water", "juice", "напитки", "бира", "вино", "кафе")) return false;
        var words = Words(names);
        // A wine sauce is part of the dish. Its name must not make it a wine offering.
        return !IsMixedDrink(words) && (!Has(words, "вино", "wine", "beer", "бира", "пиво", "espresso", "еспресо")
            || Has(words, "сос", "соус", "sauce", "ризото", "ризотто", "risotto", "паста", "pasta",
                "chicken", "пиле", "телешко", "говядина", "beef", "fish", "риба", "рыба", "миди", "mussels"));
    }

    public static bool IsListing(string department, string category, string names, string description, bool mapped)
    {
        if (!department.Equals("Bar", StringComparison.OrdinalIgnoreCase)) return false;
        var wineSection = IsWineSection(category);
        // A verified mapping may also live in a general bar section. Never use
        // substring matching on a dish name to discover inventory.
        if (!wineSection && !(mapped && Words(category).Trim() is "bar" or "alcohol" or "drinks" or "other" or "main")) return false;
        if (!IsWineName(names) || IsMixedDrink(Words(description)) ||
            Has(Words(description), "wine sauce", "винен сос", "винный соус", "винном соусе")) return false;
        // A mixed section alone does not tell us which type of drink an unnamed row represents.
        return mapped || !Has(Words(category), "sangria", "сангрия") || Has(Words(names), "wine", "вино", "вина");
    }

    private static bool IsWineName(string names)
    {
        var words = Words(names);
        return words.Length > 2 && !IsMixedDrink(words) &&
            !Has(words, "sauce", "соус", "соусе", "сос", "risotto", "ризото", "ризотто", "pasta", "паста",
            "pizza", "пица", "пицца", "chicken", "пиле", "beef", "steak", "стек", "стейк", "fish", "риба",
            "beer", "бира", "пиво", "juice", "сок", "coffee", "кафе", "whisky", "vodka", "водка");
    }

    public static bool IsConsistent(string category, string names, string description, string volume, string label, string style, string serving)
    {
        if (!IsWineName(label)) return false;
        // A price must correspond to one explicit pour. Keep the menu's own unit
        // and spelling on the wire, including a Bulgarian decimal comma.
        var amount = Pour.Match(volume).Groups[1].Value.Replace(',', '.');
        if (!decimal.TryParse(amount, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var size) || size <= 0)
            return false;
        var words = Words(category + " " + names + " " + label + " " + volume);
        if (serving == "bottle" && Has(words, "glass", "чаша", "бокал") ||
            serving == "glass" && Has(words, "bottle", "бутилка", "бутылка")) return false;
        // Explicitly mixed offers may still appear as generic menu options, but
        // their local mapping cannot safely tell a guest which wine will be poured.
        var all = Words(names + " " + description + " " + label);
        if (Has(all, "white", "бяло", "белое") && Has(all, "red", "червено", "красное", "rose", "rosé", "розе", "розовое")
            || Has(all, "red", "червено", "красное") && Has(all, "rose", "rosé", "розе", "розовое")) return false;
        var white = Has(words, "white", "бяло", "белое");
        var red = Has(words, "red", "червено", "красное");
        var rose = Has(words, "rose", "rosé", "розе", "розовое");
        if (Has(words, "десертно", "десертное", "dessert") && style != "dessert" ||
            Has(words, "sparkling", "игристое", "пенливо") && style != "sparkling") return false;
        return style switch
        {
            "red" => !white && !rose,
            "white" => !red && !rose,
            "rose" => !white && !red,
            "sparkling" or "dessert" => true,
            _ => false
        };
    }
}
