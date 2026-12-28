import 'dart:convert';
import 'dart:typed_data';

typedef LunchDish = ({
  int id,
  String name,
  String description,
  String category,
  int? grams,
  int cents,
});

class LunchMenu {
  const LunchMenu({
    required this.date,
    required this.start,
    required this.end,
    required this.revision,
    required this.photo,
    required this.dishes,
    required this.slots,
    required this.discount,
  });
  final String date, start, end, revision;
  final Uint8List photo;
  final List<LunchDish> dishes;
  final List<String> slots;
  final int discount;

  // Use the restaurant clock. A device in another time zone must see the same menu.
  static LunchMenu? parse(Map<String, dynamic> data) {
    final raw = data['lunch'];
    if (raw == null) return null;
    final date = data['date'],
        start = data['lunchStart'],
        end = data['lunchEnd'],
        now = data['now'];
    final time = RegExp(r'^(?:[01]\d|2[0-3]):[0-5]\d$');
    if (raw is! Map ||
        raw['published'] != true ||
        date is! String ||
        raw['date'] != date ||
        !RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(date) ||
        DateTime.tryParse(date) == null ||
        start is! String ||
        end is! String ||
        now is! String ||
        !time.hasMatch(start) ||
        !time.hasMatch(end) ||
        !time.hasMatch(now) ||
        now.compareTo(start) < 0 ||
        now.compareTo(end) >= 0) {
      return null;
    }
    final rev = raw['revision'], image = raw['photo'];
    const prefix = 'data:image/jpeg;base64,';
    if (rev is! String ||
        !RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(rev) ||
        image is! String ||
        !image.startsWith(prefix) ||
        image.length >= 1500000) {
      throw const FormatException();
    }
    final bytes = base64Decode(image.substring(prefix.length));
    if (bytes.length < 3 ||
        bytes[0] != 255 ||
        bytes[1] != 216 ||
        bytes[2] != 255) {
      throw const FormatException();
    }
    final rows = raw['dishes'] ?? [];
    final dishes = <LunchDish>[];
    if (rows is! List ||
        rows.length > 80 ||
        rows.isNotEmpty && raw['reviewed'] != true) {
      throw const FormatException();
    }
    for (final row in rows) {
      if (row is! Map) throw const FormatException();
      final id = row['id'],
          n = row['name'],
          price = row['priceMinor'],
          g = row['weightGrams'];
      if (id is! int ||
          id < 1 ||
          id > 80 ||
          dishes.any((x) => x.id == id) ||
          n is! String ||
          n.trim().length < 2 ||
          n.length > 150 ||
          price is! int ||
          price < 1 ||
          price > 1000000 ||
          g != null && (g is! int || g <= 0 || g > 9999)) {
        throw const FormatException();
      }
      dishes.add((
        id: id,
        name: n,
        description: row['description'] as String? ?? '',
        category: row['category'] as String? ?? '',
        grams: g as int?,
        cents: price,
      ));
    }
    final slots = <String>[];
    if (data['pickupEnabled'] == true && data['slots'] is List) {
      for (final slot in (data['slots'] as List).whereType<String>()) {
        if (time.hasMatch(slot) &&
            slot.compareTo(now) >= 0 &&
            slot.compareTo(start) >= 0 &&
            slot.compareTo(end) < 0) {
          slots.add(slot);
        }
      }
    }
    final discount = data['discountPercent'];
    return LunchMenu(
      date: date,
      start: start,
      end: end,
      revision: rev,
      photo: bytes,
      dishes: dishes,
      slots: slots,
      discount: discount is int && discount >= 0 && discount <= 50
          ? discount
          : 0,
    );
  }

  int subtotal(Map<int, int> quantities) =>
      dishes.fold(0, (sum, d) => sum + d.cents * (quantities[d.id] ?? 0));
  int pickupTotal(Map<int, int> quantities) {
    final sum = subtotal(quantities);
    return sum - (sum * discount + 50) ~/ 100;
  }

  Uri? pickupLink(String tenant, Map<int, int> quantities) {
    const hosts = {
      'casa-di-fratelli': 'casadifratelli.bg',
      'cofein': 'www.cofeinclub.com',
    };
    final host = hosts[tenant];
    if (host == null || slots.isEmpty || quantities.length > 40) return null;
    final lines = <String>[];
    for (final dish in dishes) {
      final q = quantities[dish.id];
      if (q == null) continue;
      if (q < 1 || q > 20) return null;
      lines.add('${dish.id}x${q}x${dish.cents}');
    }
    if (lines.length != quantities.length) return null;
    return Uri.https(host, '/').replace(
      fragment: 'seatmap-lunch/$tenant/$date/$revision/${lines.join(",")}',
    );
  }
}
