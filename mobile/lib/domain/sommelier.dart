import 'menu.dart';

const wineStyles = ['white', 'red', 'rose', 'sparkling', 'dessert'];
const wineServings = ['glass', 'bottle'];

typedef WineFilters = ({String? serving, String? style, int? maxPriceMinor});
const noWineFilters = (serving: null, style: null, maxPriceMinor: null);

/// An empty field clears the ceiling. Reject sub-cent fractions, scientific
/// notation and out-of-range values before they can become a different price.
int? parseWineBudget(String input) {
  final text = input.trim();
  if (text.isEmpty) return null;
  final parts = RegExp(r'^(\d{0,6})(?:[.,](\d{1,2}))?$').firstMatch(text);
  if (parts == null) throw const FormatException();
  final euros = int.tryParse(parts[1]!) ?? 0;
  final cents = euros * 100 + int.parse((parts[2] ?? '').padRight(2, '0'));
  if (cents < 1 || cents > 10000000) throw const FormatException();
  return cents;
}

String winePrice(int cents) =>
    '${cents ~/ 100}.${(cents % 100).toString().padLeft(2, '0')}';

enum WineStatus { ok, consultation, noWines, noMatch, unconfigured }

enum WineSource { verified, estimated, menu }

class WineMenuChanged implements Exception {
  const WineMenuChanged();
}

// On older APIs the restaurant menu also includes every soft drink. Keep
// wine sections and the generic bar sections allowed for mapped products.
bool legacySommelierItem(MenuDish item) {
  if (item.id <= 0 || item.name.trim().isEmpty || item.priceMinor <= 0) {
    return false;
  }
  if (!item.drink) return true;
  final section = item.category.trim().toLowerCase();
  return !WineOffer._notWine.hasMatch(item.name) &&
      (section.contains('wine') ||
          section.startsWith('вин') ||
          const {
            'bar',
            'alcohol',
            'drinks',
            'other',
            'main',
          }.contains(section));
}

class WineOffer {
  const WineOffer._({
    required this.id,
    required this.name,
    required this.priceMinor,
    required this.volume,
    required this.style,
    required this.serving,
    required this.source,
    required this.reasons,
    required this.why,
    required this.ask,
    required this.taste,
  });

  final int id, priceMinor;
  final String name, volume, style, serving, why, ask, taste;
  final WineSource source;
  final List<String> reasons;

  String get price => '${winePrice(priceMinor)} €';

  // Only a verified pairing may turn into a cart line. Resolve against the
  // active menu shown to the guest, never build a new dish from a response.
  MenuDish? orderItem(List<MenuDish> dishes) {
    if (source != WineSource.verified ||
        !wineStyles.contains(style) ||
        !wineServings.contains(serving)) {
      return null;
    }
    return menuItem(dishes);
  }

  MenuDish? menuItem(List<MenuDish> dishes) {
    final dish = dishes.where((item) => item.id == id).singleOrNull;
    return dish != null &&
            dish.drink &&
            dish.priceMinor == priceMinor &&
            dish.name.trim() == name &&
            dish.weight.trim() == volume
        ? dish
        : null;
  }

  static WineOffer? _parse(Map row, WineSource source, WineFilters filters) {
    String string(String key) =>
        row[key] is String ? (row[key] as String).trim() : '';
    final id = row['menuItemId'];
    final price = row['priceMinor'];
    final label = string('wineName');
    final name = string('name').isEmpty ? label : string('name');
    final style = string('style');
    final serving = string('serving');
    if (id is! int ||
        id <= 0 ||
        price is! int ||
        price <= 0 ||
        name.isEmpty ||
        row['currency'] != 'EUR' ||
        (filters.maxPriceMinor != null && price > filters.maxPriceMinor!) ||
        (source == WineSource.verified &&
            row['estimated'] != null &&
            row['estimated'] != false) ||
        (source == WineSource.estimated && row['estimated'] != true) ||
        (source != WineSource.menu &&
            filters.style != null &&
            style != filters.style) ||
        (source != WineSource.menu &&
            filters.serving != null &&
            serving != filters.serving)) {
      return null;
    }
    // Older menus included the entire 'wine-sangria' category in consultation.
    if (_notWine.hasMatch('$name $label')) return null;
    return WineOffer._(
      id: id,
      name: name,
      priceMinor: price,
      volume: string('volume'),
      style: style,
      serving: serving,
      source: source,
      reasons: row['reasons'] is List
          ? (row['reasons'] as List).whereType<String>().toList()
          : const [],
      why: string('why'),
      ask: string('ask'),
      taste: string('taste'),
    );
  }

  static final _notWine = RegExp(
    r'sangr[ií]a|сангри|spritz|шприц|cocktail|коктейл|mulled|греяно|глинтвейн|sauce|соус|(?:^|\s)сос(?:\s|$)',
    caseSensitive: false,
  );
}

class WineResult {
  const WineResult._(this.status, this.matches, this.options);
  final WineStatus status;
  final List<WineOffer> matches, options;

  factory WineResult.fromJson(
    Map<String, dynamic> data,
    WineFilters filters,
    List<MenuDish> menu,
  ) {
    final status = switch (data['status']) {
      'ok' => WineStatus.ok,
      'consultation' => WineStatus.consultation,
      'no_match' => WineStatus.noMatch,
      'no_wines' => WineStatus.noWines,
      'not_configured' => WineStatus.unconfigured,
      _ => throw const FormatException(),
    };
    final seen = <int>{};
    List<WineOffer> read(String key, WineSource source) {
      final rows = data[key];
      if (rows is! List) return [];
      final offers = <WineOffer>[];
      for (final row in rows.whereType<Map>()) {
        final offer = WineOffer._parse(row, source, filters);
        if (offer == null || seen.contains(offer.id)) continue;
        if (offer.menuItem(menu) == null) {
          // Unverified consultation options can be absent from a compact
          // listing. A changed pairing, however, requires a fresh menu.
          if (source != WineSource.menu) throw const WineMenuChanged();
          continue;
        }
        seen.add(offer.id);
        offers.add(offer);
      }
      return offers;
    }

    // Treat only 'ok' + 'recommendations' as verified. Legacy menuOptions may
    // repeat estimates and must never be promoted to recommendations.
    final matches = switch (status) {
      WineStatus.ok => read('recommendations', WineSource.verified),
      WineStatus.consultation => read(
        'suggestedPairings',
        WineSource.estimated,
      ),
      _ => const <WineOffer>[],
    };
    if (status == WineStatus.ok && matches.isEmpty) {
      throw const FormatException();
    }
    final options = status == WineStatus.consultation
        ? read('menuOptions', WineSource.menu)
        : const <WineOffer>[];
    return WineResult._(status, matches, options);
  }
}
