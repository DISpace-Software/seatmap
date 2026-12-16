namespace SeatMap.Domain.Sommelier;

public enum DishCue
{
    Unknown, Dessert, Chilli, Jam, Tomato, TomatoMozzarella, Citrus, SeaBassButter, SalmonHollandaise, ButterSauce, Fried, Cream, Mushrooms,
    Seafood, Cheese, Salad, Beef, Pork, Poultry, Grill, CuredMeat, Eggs
}

/// <summary>Conservative culinary cues, never a substitute for a verified restaurant profile.</summary>
public static class MenuPairing
{
    public static DishCue Recognize(string category, string names, string descriptions)
    {
        var text = WineMenu.Words(names + " " + descriptions);
        bool Has(params string[] terms) => terms.Any(term => text.Contains(" " + term + " ", StringComparison.Ordinal));
        bool Starts(params string[] roots) => roots.Any(root => text.Contains(" " + root, StringComparison.Ordinal));
        // Do not infer ingredients from an exclusion or an unresolved choice of sauces.
        if (Has("без", "without", "no", "или", "or")) return DishCue.Unknown;
        if (WineMenu.Words(category).Trim() is "dessert" or "desserts" or "десерти" or "десерты"
            || Starts("шоколад", "тирамису", "чийзкейк", "чизкейк", "chocolate", "tiramisu", "cheesecake"))
            return DishCue.Dessert;
        if (Starts("пикант", "халапень", "чипотле", "chilli", "chili", "jalape", "spicy", "chipotle")
            || Has("люто", "лют", "люта", "люти", "чили", "острый", "острая", "острое")) return DishCue.Chilli;
        if (Starts("конфитюр", "варенье") || Has("jam", "сладко", "мед", "меден", "honey")) return DishCue.Jam;
        if (Has("beurre blanc", "берблан", "бёр блан") && Starts("лаврак", "сибас", "sea bass"))
            return DishCue.SeaBassButter;
        if (Has("холандез", "голландез", "hollandaise") && Starts("сьомг", "лосос", "salmon"))
            return DishCue.SalmonHollandaise;
        if (Has("beurre blanc", "берблан", "холандез", "голландез", "hollandaise")) return DishCue.ButterSauce;
        if (Starts("лимон", "лайм", "lemon", "lime")) return DishCue.Citrus;
        if (Starts("паниран", "паниров", "темпур", "шницел", "breaded", "tempura", "schnitzel")
            || Has("fried", "fries", "пържени", "жареный", "фри")) return DishCue.Fried;
        if (Starts("сметан", "сливочн") || Has("cream", "creamy", "жълтък", "желток", "egg yolk")) return DishCue.Cream;
        if (Starts("домат", "томат", "tomato", "помидор"))
            return Starts("моцарел", "моццарел", "mozzarella") ? DishCue.TomatoMozzarella : DishCue.Tomato;
        if (Starts("гъб", "гриб", "mushroom", "манатар", "трюфел", "truffle")) return DishCue.Mushrooms;
        if (Starts("лаврак", "сьомг", "лосос", "сибас", "скарид", "кревет", "калмар", "октопод", "осьминог",
            "salmon", "sea bass", "shrimp", "tuna", "octopus", "squid", "seafood", "риба тон", "тунец")) return DishCue.Seafood;
        if (Has("рибай", "ribeye", "black angus", "beef") ||
            Starts("телешк", "говядин")) return DishCue.Beef;
        if (Starts("свинск", "свинин", "pork")) return DishCue.Pork;
        if (Starts("пилешк", "курин", "chicken") || Has("пиле", "курица")) return DishCue.Poultry;
        if (Starts("кебапче", "кюфте", "плескавиц") || Has("скара", "grill", "grilled", "грил", "гриль")) return DishCue.Grill;
        if (Starts("бекон", "шунка", "прошуто", "панчета", "салам", "ветчин", "prosciutto", "pancetta")
            || Has("bacon", "ham", "salami")) return DishCue.CuredMeat;
        if (Starts("яйц", "омлет", "яич", "omelet") || Has("egg", "eggs")) return DishCue.Eggs;
        if (Starts("сирен", "кашкавал", "моцарел", "сыр", "cheese", "mozzarella", "бурата", "burrata"))
            return DishCue.Cheese;
        if (Starts("салат", "salad")) return DishCue.Salad;
        return DishCue.Unknown;
    }
}

public readonly record struct WineTraits(string Style, int Body, int Acidity, int Sweetness, int Tannin, decimal Alcohol)
{
    // Applied after eligibility and the minimum score. Preference cannot rescue a conflict.
    public int PreferenceBonus(string? preference) => preference switch
    {
        "fresh" => 2 * Acidity + (5 - Body),
        "soft" => 2 * (5 - Tannin) + (5 - Acidity),
        "bold" => 2 * Body + Tannin,
        _ => 0
    };

    public string? EstimatedReason(DishCue cue)
    {
        // With no measured dish profile we do not invent numeric dimensions. Require
        // an explicit food cue and compatible *verified* wine characteristics instead.
        if (cue == DishCue.Dessert) return Sweetness == 5 ? "sweetness" : null;
        if (cue == DishCue.Jam) return Sweetness >= 3 && Acidity >= 3 ? "sweetness" : null;
        if (cue == DishCue.Chilli)
            return Alcohol is > 0 and <= 13 && Tannin <= 1 && Sweetness is 1 or 2 && Acidity >= 3 ? "spice" : null;
        if (Style == "dessert" || Sweetness > 1 || Acidity < 3 || Body == 0) return null;
        return cue switch
        {
            DishCue.Tomato or DishCue.TomatoMozzarella or DishCue.Citrus when Acidity >= 4 && Tannin <= 2 => "freshness",
            DishCue.SeaBassButter or DishCue.SalmonHollandaise when Acidity >= 4 && Tannin <= 1 && Body is 2 or 3 => "freshness",
            DishCue.Fried or DishCue.Cream or DishCue.ButterSauce when Acidity >= 4 && Tannin <= 1 && Body >= 2 => "freshness",
            DishCue.Mushrooms when Tannin <= 1 && Body is 2 or 3 => "umami",
            DishCue.Seafood or DishCue.Salad when Tannin <= 1 && Body <= 3 && Acidity >= 4 => "balance",
            DishCue.Poultry or DishCue.Eggs when Tannin <= 1 && Body is 2 or 3 => "balance",
            DishCue.Cheese or DishCue.CuredMeat when Tannin <= 2 && Acidity >= 4 => "freshness",
            DishCue.Beef or DishCue.Grill when Body >= 4 && Tannin >= 2 => "balance",
            DishCue.Pork when Body >= 3 && Acidity >= 4 => "freshness",
            _ => null
        };
    }
}
