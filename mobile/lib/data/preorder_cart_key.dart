import 'dart:async';
import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../domain/models.dart';

/// Stable device-storage identity for an unsent cart or a server draft.
/// Keep this format compatible with installed apps when moving UI code.
String preorderCartKey(Booking booking, Map<String, dynamic>? draft) =>
    'preorder-cart-${booking.restaurantId}-${booking.id}-${draft?['id'] ?? 'new'}';

String _demoKey(Booking booking) => 'demo-preorders-${booking.id}';

// The menu, editor and logout share one device store. A slow write must
// finish before logout removes its key, or it can resurrect private notes.
Future<void>? _tail;
Future<T> _serialize<T>(Future<T> Function() work) async {
  final previous = _tail;
  final done = Completer<void>();
  _tail = done.future;
  try {
    if (previous != null) await previous;
    return await work();
  } finally {
    if (identical(_tail, done.future)) _tail = null;
    done.complete();
  }
}

Future<void> clearPreorderCarts(SharedPreferences prefs) =>
    _serialize(() async {
      var failed = false;
      for (final key in prefs.getKeys()) {
        if (!key.startsWith('preorder-cart-') &&
            !key.startsWith('demo-preorders-')) {
          continue;
        }
        try {
          if (!await prefs.remove(key)) failed = true;
        } catch (_) {
          failed = true;
        }
      }
      if (failed) throw StateError('Could not clear all preorder data');
    });

/// Tied to the session that opened a route. A normal pop allows already
/// captured edits to finish. Changing identity invalidates queued operations.
class PreorderStorage {
  PreorderStorage({required this.isCurrent, required this.ready});
  final bool Function() isCurrent;
  final Future<void> ready;

  Future<T?> _run<T>(FutureOr<T> Function(SharedPreferences) action) async {
    // Session initialization may itself need the queue to clear stale carts.
    await ready;
    if (!isCurrent()) return null;
    return _serialize(() async {
      final prefs = await SharedPreferences.getInstance();
      if (!isCurrent()) return null;
      final value = await action(prefs);
      return isCurrent() ? value : null;
    });
  }

  Future<Map<String, dynamic>?> read(String key) =>
      _run<Map<String, dynamic>?>((prefs) {
        final raw = prefs.getString(key);
        return raw == null ? null : jsonDecode(raw) as Map<String, dynamic>;
      });

  Future<void> remove(String key) async {
    await _run((prefs) async {
      if (!await prefs.remove(key)) throw StateError('Cart removal failed');
    });
  }

  Future<void> save(String key, Map<String, dynamic> data) async {
    // Copy nested lists and text now. They may change or be disposed by the
    // time this edit reaches disk.
    final raw = jsonEncode(data);
    await _run((prefs) async {
      if (!await prefs.setString(key, raw)) {
        throw StateError('Cart save failed');
      }
    });
  }

  List<Map<String, dynamic>> _demoDrafts(
    SharedPreferences prefs,
    Booking booking,
  ) => (jsonDecode(prefs.getString(_demoKey(booking)) ?? '[]') as List)
      .cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> demoDrafts(Booking booking) async =>
      await _run((prefs) => _demoDrafts(prefs, booking)) ?? [];

  Future<void> saveDemo(Booking booking, Map<String, dynamic> draft) async {
    await _run((prefs) async {
      final values = _demoDrafts(prefs, booking)
        ..removeWhere((d) => d['id'] == draft['id'])
        ..add(draft);
      if (!await prefs.setString(_demoKey(booking), jsonEncode(values))) {
        throw StateError('Draft save failed');
      }
    });
  }
}
