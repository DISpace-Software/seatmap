import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../domain/models.dart';

abstract interface class BookingAccessStore {
  Future<String?> read(String bookingId);
  Future<void> write(String bookingId, String token);
}

class SecureBookingAccessStore implements BookingAccessStore {
  SecureBookingAccessStore(this.origin);
  final String origin;
  static const _storage = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  final Map<String, String> _webTokens = {};
  String _key(String id) =>
      'seatmap.booking.${base64Url.encode(utf8.encode('$origin/$id'))}';
  Future<void> remove(String bookingId) async {
    if (kIsWeb) {
      _webTokens.remove(bookingId);
    } else {
      await _storage.delete(key: _key(bookingId));
    }
  }

  @override
  Future<String?> read(String bookingId) async =>
      kIsWeb ? _webTokens[bookingId] : _storage.read(key: _key(bookingId));
  @override
  Future<void> write(String bookingId, String token) async {
    if (kIsWeb) {
      _webTokens[bookingId] = token;
    } else {
      await _storage.write(key: _key(bookingId), value: token);
    }
  }
}

/// The account service does not issue replacement reservation capabilities.
/// A native archive is opened only after the guest API validates the account.
/// Neither the booking metadata nor the capability index is kept in preferences.
/// The browser preview uses an ephemeral in-memory archive.
class GuestHistoryStore {
  GuestHistoryStore(this.origin);
  final String origin;
  static const _storage = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  final _web = <String, String>{};

  String _key(String? owner) =>
      'seatmap.history.v1.${base64Url.encode(utf8.encode(jsonEncode([origin, owner])))}';

  Future<String?> _read(String key) async =>
      kIsWeb ? _web[key] : _storage.read(key: key);

  Future<void> _write(String key, String value) async {
    if (kIsWeb) {
      _web[key] = value;
    } else {
      await _storage.write(key: key, value: value);
    }
  }

  Future<({List<Booking> bookings, Set<String> favorites})> load(
    String owner,
  ) async {
    final key = _key(owner);
    final raw = await _read(key);
    if (raw == null) return (bookings: <Booking>[], favorites: <String>{});
    final metadata = jsonDecode(raw) as Map<String, dynamic>;
    final access = metadata['access'] as Map<String, dynamic>;
    final bookings = (metadata['bookings'] as List)
        .map((v) => Booking.fromJson(v as Map<String, dynamic>))
        .map((b) => b.copyWith(managementToken: access[b.id] as String?))
        .toList();
    return (
      bookings: bookings,
      favorites: Set<String>.from(metadata['favorites']),
    );
  }

  // One secure write keeps capabilities and metadata consistent even if
  // the app is suspended mid-save. The ordinary Booking JSON never contains
  // a management token. A null owner is a sealed legacy backup, which no
  // profile (including the string "null") can load via the account API.
  Future<void> _save(
    String? owner,
    List<Booking> bookings,
    Set<String> favorites,
  ) => _write(
    _key(owner),
    jsonEncode({
      'bookings': bookings.map((b) => b.toJson()).toList(),
      'favorites': favorites.toList(),
      'access': {
        for (final b in bookings)
          if (b.managementToken.isNotEmpty) b.id: b.managementToken,
      },
    }),
  );

  Future<void> save(
    String owner,
    List<Booking> bookings,
    Set<String> favorites,
  ) => _save(owner, bookings, favorites);

  Future<void> quarantine(List<Booking> bookings, Set<String> favorites) =>
      _save(null, bookings, favorites);

  Future<void> delete(String owner) => _remove(_key(owner));

  Future<void> _remove(String key) async {
    if (kIsWeb) {
      _web.remove(key);
    } else {
      await _storage.delete(key: key);
    }
  }
}
