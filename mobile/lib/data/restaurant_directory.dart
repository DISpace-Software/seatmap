import 'dart:convert';

import '../domain/models.dart';

/// Public directory cards only. Never persist floor plans, suggested times,
/// account data or reservation capabilities in this cache.
class RestaurantDirectory {
  static String _suffix(String language) => switch (language) {
    'ru' => 'Ru',
    'bg' => 'Bg',
    _ => 'En',
  };

  static const maxAge = Duration(hours: 24);

  static List<Restaurant> cards(List<dynamic> rows, String language) {
    final result = <Restaurant>[];
    final seen = <String>{};
    for (final row in rows) {
      if (row is! Map<String, dynamic>) continue;
      String text(String key) =>
          row[key] is String ? (row[key] as String).trim() : '';
      final id = text('id'), name = text('name');
      if (id.isEmpty || name.isEmpty || !seen.add(id)) continue;

      // Previous public API versions have no city or photo fields. Restrict
      // fallback geography to the two known IDs, never a guest's selected city.
      final asset = switch (id) {
        'casa-di-fratelli' => 'assets/images/casa.webp',
        'cofein' => 'assets/images/cofein.webp',
        _ => '',
      };
      final city = row.containsKey('cityId')
          ? text('cityId')
          : switch (id) {
              'cofein' || 'casa-di-fratelli' => 'plovdiv',
              _ => '',
            };
      final locale = _suffix(language);
      final address = [locale, 'En', 'Bg', 'Ru']
          .map((suffix) => text('address$suffix'))
          .firstWhere((value) => value.isNotEmpty, orElse: () => '');
      result.add(
        Restaurant(
          id: id,
          name: name,
          city: city,
          websiteUrl: text('websiteUrl'),
          address: address,
          phone: text('phone'),
          timeZone: text('timeZoneId').isEmpty
              ? 'Europe/Sofia'
              : text('timeZoneId'),
          imageAsset: asset,
        ),
      );
    }
    return result;
  }

  static String encode(
    List<Restaurant> restaurants,
    DateTime savedAt,
    String language,
  ) => jsonEncode({
    'savedAt': savedAt.toUtc().toIso8601String(),
    'restaurants': [
      for (final card in restaurants)
        {
          'id': card.id,
          'name': card.name,
          'cityId': card.city,
          'address${_suffix(language)}': card.address,
          'websiteUrl': card.websiteUrl,
          'phone': card.phone,
          'timeZoneId': card.timeZone,
        },
    ],
  });

  static ({DateTime savedAt, List<Restaurant> restaurants})? restore(
    String json,
    DateTime now,
    String language,
  ) {
    try {
      final value = jsonDecode(json);
      if (value is! Map<String, dynamic> || value['restaurants'] is! List) {
        return null;
      }
      final date = DateTime.tryParse(value['savedAt'].toString());
      if (date == null || date.isAfter(now) || now.difference(date) > maxAge) {
        return null;
      }
      final restaurants = cards(value['restaurants'] as List, language);
      return restaurants.isEmpty
          ? null
          : (savedAt: date.toLocal(), restaurants: restaurants);
    } on FormatException {
      return null;
    }
  }
}
