using System.Globalization;
using SeatMap.Domain.Sommelier;

namespace SeatMap.Api.Services.Sommelier;

/// <summary>Guest copy based only on measured traits or an explicitly identified menu cue.</summary>
internal sealed class PairingExplanation(string language)
{
    private string T(string bg, string en, string ru) => language switch { "en" => en, "ru" => ru, _ => bg };

    public string Taste(WineTraits wine)
    {
        var body = wine.Body switch
        {
            <= 2 => T("Леко тяло", "Light body", "Лёгкое тело"),
            3 => T("Средно тяло", "Medium body", "Среднее тело"),
            _ => T("Плътно тяло", "Full body", "Полное тело")
        };
        var acid = wine.Acidity switch
        {
            <= 2 => T("мека киселинност", "gentle acidity", "мягкая кислотность"),
            3 => T("умерена киселинност", "moderate acidity", "умеренная кислотность"),
            4 => T("изразена киселинност", "bright acidity", "яркая кислотность"),
            _ => T("висока киселинност", "high acidity", "высокая кислотность")
        };
        var sweet = wine.Sweetness switch
        {
            0 => T("сухо", "dry", "сухое"),
            1 or 2 => T("лека сладост", "a touch of sweetness", "лёгкая сладость"),
            _ => T("сладко", "sweet", "сладкое")
        };
        var tannin = wine.Tannin >= 4 ? T(" · стегнати танини", " · firm tannins", " · выраженные танины") : "";
        return $"{body} · {acid} · {sweet}{tannin}";
    }

    public string Ask(string name, string serving, string volume, decimal price)
    {
        var portion = serving == "glass"
            ? T("една чаша", "a glass of", "бокал")
            : T("една бутилка", "a bottle of", "бутылку");
        var size = string.IsNullOrWhiteSpace(volume) ? "" : $" ({volume.Trim()})";
        var amount = price.ToString("F2", CultureInfo.InvariantCulture);
        var localized = amount.Replace('.', ',');
        return T($"Може ли {portion} „{name}“{size} за {localized} €?",
            $"Could I have {portion} {name}{size} for €{amount}?",
            $"Можно {portion} «{name}»{size} за {localized} €?");
    }

    public string Why(DishCue cue, string[] reasons, SommelierProfile? dish, WineTraits wine)
    {
        // The menu can make an explanation more concrete, never change the
        // ranking or contradict the chef's verified assessment of this dish.
        if (dish == null || (wine.EstimatedReason(cue) != null && AgreesWithProfile(cue, dish)))
            return FromMenu(cue, wine);
        if (reasons.Contains("sweetness")) return T(
            "Виното е поне толкова сладко, колкото ястието, и запазва вкуса си след хапка.",
            "The wine is at least as sweet as the dish, so it won’t taste thin after a bite.",
            "Вино не уступает блюду по сладости, поэтому после первого кусочка его вкус не покажется водянистым.");
        if (reasons.Contains("spice")) return T(
            "Леката сладост смекчава лютивината, а слабите танини не засилват паренето.",
            "A little sweetness softens the heat, and gentle tannins keep the finish from feeling harsher.",
            "Сладость смягчает остроту, а мягкие танины не усиливают жжение.");
        if (dish?.Acidity >= 4 && wine.Acidity >= dish.Acidity) return T(
            "Ярката киселинност на виното запазва свежестта му до киселите нотки на ястието.",
            "The wine has enough acidity to stay lively alongside the tang of the dish.",
            "У вина достаточно кислотности, чтобы сохранить свежесть рядом с выраженной кислинкой блюда.");
        if (reasons.Contains("freshness")) return T(
            "Свежата киселинност на виното балансира мазнината и освежава небцето между хапките.",
            "The wine’s acidity cuts through the richness and refreshes the palate between bites.",
            "Кислотность вина уравновешивает жирность блюда и освежает вкус между кусочками.");
        if (dish?.Umami >= 3 && wine.Tannin <= 1) return T(
            "Умами може да подчертае тръпчивостта. Слабите танини запазват мекотата на виното.",
            "Umami can accentuate astringency. Low tannins keep this wine gentle on the finish.",
            "Умами может усилить терпкость. В этом вине мало танинов, поэтому послевкусие останется мягким.");
        return dish?.Body switch
        {
            <= 2 => T("Лекото ястие запазва деликатния си вкус до вино с подобна плътност.",
                "The wine is close in weight to the light dish, leaving its delicate flavours clear.",
                "У вина и блюда близкая насыщенность, поэтому тонкий вкус блюда останется заметным."),
            >= 4 => T("Виното има достатъчно плътност, за да запази вкуса си до наситеното ястие.",
                "The wine has enough body to stand up to the intensity of the dish.",
                "У вина достаточно плотности, чтобы его вкус не потерялся рядом с насыщенным блюдом."),
            _ => T("Ястието и виното са близки по плътност, затова нито едното не доминира.",
                "The wine and dish are close in weight, so neither overwhelms the other.",
                "Блюдо и вино близки по насыщенности, поэтому один вкус не заглушит другой.")
        };
    }

    private static bool AgreesWithProfile(DishCue cue, SommelierProfile profile) => cue switch
    {
        DishCue.Dessert or DishCue.Jam => profile.Sweetness >= 3,
        DishCue.Chilli => profile.Heat >= 2,
        _ when profile.Sweetness >= 3 || profile.Heat >= 2 => false,
        DishCue.Citrus or DishCue.Tomato or DishCue.TomatoMozzarella => profile.Acidity >= 3,
        DishCue.Mushrooms => profile.Umami >= 3,
        DishCue.Seafood or DishCue.Salad or DishCue.Eggs or DishCue.Poultry => profile.Body <= 3,
        DishCue.Beef or DishCue.Grill => profile.Body >= 4,
        DishCue.Fried or DishCue.Cream or DishCue.ButterSauce or DishCue.SeaBassButter or DishCue.SalmonHollandaise
            or DishCue.Cheese or DishCue.CuredMeat or DishCue.Pork => profile.Fat >= 3,
        _ => false
    };

    private string FromMenu(DishCue cue, WineTraits wine) => cue switch
    {
        DishCue.Dessert => T("Изразената сладост на виното му помага да запази вкуса си след десерта.",
            "The wine’s pronounced sweetness helps it keep its flavour after a bite of dessert.",
            "Выраженная сладость помогает вину сохранить вкус после кусочка десерта."),
        DishCue.Jam => T("Сладостта на виното следва сладката добавка, а киселинността освежава финала.",
            "The wine echoes the sweet topping, with enough acidity to freshen the finish.",
            "Сладость вина поддержит сладкую добавку, а кислотность освежит послевкусие."),
        DishCue.Chilli => T("Леката сладост на виното смекчава лютивината, а танините са нежни.",
            "A touch of sweetness softens the chilli heat, and the tannins are gentle.",
            "Лёгкая сладость вина смягчит остроту, а мягкие танины не усилят жжение."),
        DishCue.TomatoMozzarella => T("Доматите внасят киселина, а моцарелата е нежна. Свежото вино с меки танини подхожда и на двете.",
            "Tomatoes bring acidity and mozzarella is delicate. This wine has the freshness for one and gentle tannins for the other.",
            "Томаты дают кислинку, а моцарелла нежная. Свежесть вина поддержит томаты, а мягкие танины не заглушат сыр."),
        DishCue.Tomato => T("Доматите внасят киселина. Виното има достатъчно свежест, за да не изглежда безлично до тях.",
            "Tomatoes bring tang to the dish. The wine’s bright acidity keeps it lively alongside them.",
            "Томаты добавляют кислинку. Яркая кислотность вина поможет ему сохранить свежесть рядом с ними."),
        DishCue.Citrus => T("Свежата киселинност на виното отговаря на цитрусовия акцент в ястието.",
            "Bright acidity keeps the wine lively next to the citrus in the dish.",
            "Яркая кислотность вина поддержит цитрусовую ноту блюда."),
        DishCue.SeaBassButter when wine.Style == "white" && wine.Body <= 2 && wine.Acidity >= 5 => T(
            "Лекото бяло вино запазва нежния вкус на лаврака. Високата му киселинност балансира маслото в соса beurre blanc.",
            "This light white leaves the delicate sea bass in the foreground. Its high acidity balances the butter in the beurre blanc.",
            "Лёгкое белое оставляет на первом плане нежный вкус сибаса. Высокая кислотность вина уравновесит масло в соусе берблан."),
        DishCue.SeaBassButter => T("Меките танини подхождат на нежния лаврак, а свежестта на виното олекотява всяка хапка с масления сос.",
            "Gentle tannins suit delicate sea bass, while the wine’s freshness lifts each bite of the buttery sauce.",
            "Мягкие танины подойдут к нежному сибасу, а свежесть вина сделает масляный соус берблан легче на вкус."),
        DishCue.SalmonHollandaise => T("Сьомгата и сосът Холандез правят всяка хапка плътна. Киселинността на виното освежава финала.",
            "Both the salmon and hollandaise bring richness. Bright acidity keeps the finish fresh.",
            "Лосось и голландский соус дают насыщенный вкус. Яркая кислотность вина сделает послевкусие свежее."),
        DishCue.ButterSauce => T("Киселинността на виното освежава небцето след богатия маслен сос.",
            "The wine’s acidity refreshes the palate after the rich butter sauce.",
            "Кислотность вина освежит вкус после насыщенного масляного соуса."),
        DishCue.Fried => T("След пържена хапка свежата киселинност на виното балансира мазнината.",
            "The wine’s acidity cuts through the richness of the fried elements.",
            "Яркая кислотность вина уравновесит жирность обжаренных ингредиентов."),
        DishCue.Cream => T("Свежата киселинност балансира кремообразната текстура на ястието.",
            "Lively acidity balances the creamy texture of the dish.",
            "Свежая кислотность вина уравновесит кремовую текстуру блюда."),
        DishCue.Mushrooms => T("Гъбеният вкус може да подчертае тръпчивостта. Тук танините са нежни.",
            "Savoury mushroom flavours can bring out astringency. This wine has gentle tannins.",
            "Грибные ноты могут подчеркнуть терпкость. У этого вина мягкие танины."),
        DishCue.Seafood => T("Леките танини и свежата киселинност оставят морския вкус на преден план.",
            "Gentle tannins and bright acidity leave the seafood flavours in the foreground.",
            "Мягкие танины и свежая кислотность сохранят тонкий морской вкус блюда."),
        DishCue.Cheese => T("Киселинността на виното освежава небцето след плътния вкус на сиренето.",
            "Bright acidity refreshes the palate after the richness of the cheese.",
            "Яркая кислотность освежит вкус после насыщенного сыра."),
        DishCue.Salad => T("Виното има свежест и леки танини, които не засенчват салатата.",
            "Bright acidity and low tannins keep the wine from overwhelming the salad.",
            "Свежая кислотность и мягкие танины не заглушат вкус салата."),
        DishCue.Beef => T("Плътното вино издържа на наситения вкус на телешкото.",
            "The wine’s full body stands up to the richness of the beef.",
            "Плотное вино сохранит вкус рядом с насыщенной говядиной."),
        DishCue.Pork => T("Плътността на виното подхожда на свинското, а киселинността освежава всяка хапка.",
            "The wine has weight for the pork and enough acidity to freshen each bite.",
            "Плотность вина подойдёт к свинине, а яркая кислотность освежит вкус."),
        DishCue.Poultry => T("Умерената плътност и нежните танини оставят вкуса на пилешкото да изпъкне.",
            "Moderate body and gentle tannins let the flavour of the chicken come through.",
            "Умеренная плотность и мягкие танины оставят на первом плане вкус курицы."),
        DishCue.Grill => T("Плътността на виното отговаря на наситения вкус на скарата.",
            "The wine has enough body to hold its own alongside the grill.",
            "У вина достаточно плотности, чтобы не потеряться на фоне вкуса гриля."),
        DishCue.CuredMeat => T("Киселинността на виното освежава небцето след соления вкус на колбасите.",
            "The wine’s acidity refreshes the palate after the savoury cured meat.",
            "Яркая кислотность вина освежит вкус после солоноватых мясных деликатесов."),
        DishCue.Eggs => T("Нежните танини оставят деликатната текстура на яйцата да изпъкне.",
            "Gentle tannins leave room for the delicate texture of the eggs.",
            "Мягкие танины сохранят нежный вкус яиц."),
        _ => throw new ArgumentOutOfRangeException(nameof(cue))
    };
}
