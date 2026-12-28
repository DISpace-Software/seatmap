import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:seatmap_mobile/data/booking_access_store.dart';
import 'package:seatmap_mobile/data/guest_account_repository.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _origin = 'https://test.invalid';
const _token = 'long-session-token-for-authenticated-guest-';
const _email = 'a@example.test';
final _booking = Booking(
  id: 'reservation-1',
  restaurantId: 'restaurant',
  restaurantName: 'Restaurant',
  restaurantImage: '',
  date: DateTime(2030, 4, 10),
  time: '18:30',
  guests: 3,
  tableIds: ['8'],
  tableLabel: '8',
  guestName: 'Alice',
  phone: '+1234567890',
  demo: false,
);

class _Directory extends SeatMapRepository {
  _Directory(String origin) : super(baseUrl: origin);
  @override
  Future<String?> detectCountry() async => null;
  @override
  Future<List<Restaurant>> getRestaurants() async => [];
  @override
  Future<Booking> refreshBooking(Booking booking) async => booking;
}

class _Sessions implements GuestSessionStore {
  String? token;
  bool locked = false;
  Completer<void>? clearing;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async => token = value;
  @override
  Future<void> clear() async {
    if (locked) throw StateError('Locked');
    await clearing?.future;
    token = null;
  }
}

http.Response _json(Object body) => http.Response(jsonEncode(body), 200);
http.Response _login(String id) => _json({
  'token': '$_token$id',
  'profile': {'id': id, 'email': '$id@example.test'},
});

AppController _controller({
  String origin = _origin,
  _Sessions? store,
  Future<http.Response> Function(http.Request request)? respond,
}) {
  final api = GuestAccountRepository(
    baseUrl: origin,
    store: store ?? _Sessions(),
    client: MockClient((request) async {
      if (respond != null) return respond(request);
      final path = request.url.path;
      if (path.endsWith('/login')) {
        return _login(jsonDecode(request.body)['email'].split('@').first);
      }
      if (path.endsWith('/logout')) throw http.ClientException('Offline');
      if (request.method == 'PUT') {
        return _json({'id': 'a', 'email': jsonDecode(request.body)['email']});
      }
      return http.Response('', 204);
    }),
  );
  final controller = AppController(
    initialLanguage: 'en',
    repository: _Directory(origin),
    accounts: api,
  );
  addTearDown(api.close);
  addTearDown(controller.dispose);
  return controller;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('offline exit immediately hides personal data, only the verified owner can recover booking access', () async {
    // A current installation marks truly anonymous data at first launch.
    await _controller().initialize();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('seatmap.appLanguage', 'en');
    await prefs.setString('seatmap.bookings', jsonEncode([_booking.toJson()]));
    await prefs.setStringList('seatmap.favorites', ['restaurant']);
    final access = SecureBookingAccessStore(_origin);
    await access.write(_booking.id, 'private-booking-token');
    final store = _Sessions();
    final a = _controller(store: store);
    await a.initialize();
    expect(a.bookings.single.managementToken, 'private-booking-token');
    await a.login(_email, 'test');
    expect(a.sessionCleanupWarning, isFalse);
    expect(await access.read(_booking.id), isNull);
    expect(prefs.containsKey('seatmap.bookings'), isFalse);
    expect(prefs.containsKey('seatmap.favorites'), isFalse);
    await prefs.setString('preorder-cart-1', 'sensitive');
    await prefs.setString('demo-preorders-1', 'sensitive');
    a.waitlistEntries.add({'id': 'private'});
    a.setSearch(guests: 6, time: '18:10');
    final exiting = a.logout();
    expect(a.isLoggedIn, isFalse);
    expect(a.profile.email, isEmpty);
    expect(a.bookings, isEmpty);
    expect(a.favorites, isEmpty);
    expect(a.waitlistEntries, isEmpty);
    expect(a.guestCount, 2);
    expect(a.sessionRevision, 1);
    expect(a.sessionEndReason, 'logout');
    await exiting;
    expect(store.token, isNull);
    expect(prefs.getString('seatmap.appLanguage'), 'en');
    expect(prefs.containsKey('preorder-cart-1'), isFalse);
    expect(prefs.containsKey('demo-preorders-1'), isFalse);
    final b = _controller();
    await b.initialize();
    expect(b.bookings, isEmpty);
    await b.login('b@example.test', 'test');
    expect(b.bookings, isEmpty);
    expect(b.favorites, isEmpty);
    await b.login(_email, 'test');
    expect(b.sessionEndReason, 'switched');
    expect(b.bookings.single.managementToken, 'private-booking-token');
    expect(b.favorites, {'restaurant'});
    await b.logout();
    final other = _controller(origin: 'https://other.invalid');
    await other.initialize();
    await other.login(_email, 'test');
    expect(other.bookings, isEmpty);
    await other.logout();
    await b.login(_email, 'test');
    await b.deleteAccount('test');
    expect(b.sessionEndReason, 'deleted');
    await b.login(_email, 'test');
    expect(b.bookings, isEmpty);
    expect(b.favorites, isEmpty);
  });

  test(
    'an expired direct waitlist request ends only its own session',
    () async {
      final old = Completer<http.Response>();
      final sent = Completer<void>();
      final store = _Sessions();
      final c = _controller(
        store: store,
        respond: (request) async {
          if (request.url.path.endsWith('/login')) {
            return _login(request.body.contains(_email) ? 'a' : 'b');
          }
          if (request.url.path.endsWith('/logout')) {
            return http.Response('', 204);
          }
          if (!sent.isCompleted) {
            sent.complete();
            return old.future;
          }
          return http.Response('', 401);
        },
      );
      await c.initialize();
      await c.login(_email, 'test');
      final pending = expectLater(
        c.accounts.waitlist('casa'),
        throwsA(isA<GuestAccountException>()),
      );
      await sent.future;
      await c.logout();
      await c.login('b@example.test', 'test');
      old.complete(http.Response('', 401));
      await pending;
      expect(c.profile.id, 'b');
      expect(store.token, '${_token}b');
      await expectLater(
        c.accounts.waitlist('casa'),
        throwsA(isA<GuestAccountException>()),
      );
      expect(c.isLoggedIn, isFalse);
      expect(c.sessionEndReason, 'expired');
      expect(store.token, isNull);
    },
  );

  test('late restore and login cannot revive a signed-out guest', () async {
    for (final restore in [true, false]) {
      final store = _Sessions()..token = restore ? '${_token}a' : null;
      final sent = Completer<void>();
      final response = Completer<http.Response>();
      final c = _controller(
        store: store,
        respond: (r) async {
          if (r.url.path.endsWith('/logout')) return http.Response('', 204);
          sent.complete();
          return response.future;
        },
      );
      Future<void> run() async {
        await c.initialize();
        if (!restore) {
          await expectLater(
            c.login(_email, 'test'),
            throwsA(isA<GuestAccountException>()),
          );
        }
      }

      final pending = run();
      await sent.future;
      await c.logout();
      response.complete(
        restore ? _json({'id': 'a', 'email': _email}) : _login('a'),
      );
      await pending;
      expect(c.isLoggedIn, isFalse);
      expect(c.profile.id, isNull);
      expect(store.token, isNull);
    }
  });

  test(
    'a failed native token clear prevents automatic login after restart',
    () async {
      final store = _Sessions();
      final c = _controller(store: store);
      await c.initialize();
      await c.login(_email, 'test');
      store.locked = true;
      await c.logout();
      expect(c.sessionCleanupWarning, isTrue);
      expect(store.token, isNotNull);
      store.locked = false;
      final next = _controller(store: store);
      await next.initialize();
      expect(next.isLoggedIn, isFalse);
      expect(store.token, isNull);
    },
  );

  test(
    'anonymous reset preserves guest data and email change is handed off once',
    () async {
      final c = _controller();
      await c.initialize();
      await c.toggleFavorite('casa');
      await c.resetPassword('challenge', 'code', 'pass', 'pass');
      expect(c.sessionRevision, 0);
      expect(c.favorites, {'casa'});
      await c.login(_email, 'test');
      await c.updateProfile(
        const GuestProfile(id: 'a', email: 'new@example.test'),
      );
      expect(c.sessionEndReason, 'verification');
      expect(c.takePendingVerification(), 'new@example.test');
      expect(c.takePendingVerification(), isNull);
      expect(c.isLoggedIn, isFalse);
      expect(c.favorites, isEmpty);
    },
  );

  test(
    'demo logout clears saved profile, preferences and local history',
    () async {
      SharedPreferences.setMockInitialValues({
        'seatmap.demoLogin': true,
        'seatmap.demoNotifications': true,
        'seatmap.profile': jsonEncode({'email': _email}),
        'seatmap.favorites': <String>['casa'],
        'seatmap.bookings': jsonEncode([
          {..._booking.toJson(), 'demo': true},
        ]),
      });
      final c = _controller(origin: '');
      await c.initialize();
      expect(c.profile.email, _email);
      expect(c.bookings, isNotEmpty);
      await c.logout();
      final next = _controller(origin: '');
      await next.initialize();
      expect(next.isLoggedIn, isFalse);
      expect(next.demoNotifications, isFalse);
      expect(next.bookings, isEmpty);
      expect(next.favorites, isEmpty);
      expect(next.profile.email, isEmpty);
    },
  );

  for (final startup in ['no credentials', '401', 'offline', 'verified']) {
    test('legacy upgrade protects unscoped bookings on $startup', () async {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        'seatmap.bookings',
        jsonEncode([_booking.toJson()]),
      );
      await prefs.setStringList('seatmap.favorites', ['old-favorite']);
      await prefs.setString('preorder-cart-legacy', 'private notes');
      final access = SecureBookingAccessStore(_origin);
      await access.write(_booking.id, 'legacy-capability');
      final sessions = _Sessions()
        ..token = startup == 'no credentials' ? null : '${_token}a';
      final c = _controller(
        store: sessions,
        respond: (request) async {
          if (request.url.path.endsWith('/login')) return _login('b');
          if (startup == 'offline') throw http.ClientException('Offline');
          if (startup == 'verified') return _json({'id': 'a', 'email': _email});
          return http.Response('', 401);
        },
      );
      await c.initialize();
      expect(prefs.containsKey('seatmap.bookings'), isFalse);
      expect(prefs.containsKey('seatmap.favorites'), isFalse);
      expect(prefs.containsKey('preorder-cart-legacy'), isFalse);
      expect(await access.read(_booking.id), isNull);
      final encrypted = await const FlutterSecureStorage().readAll();
      expect(
        encrypted.values.where((v) => v.contains('legacy-capability')),
        hasLength(1),
      );
      expect(c.legacyBookingsHidden, startup != '401');
      expect(c.isLoggedIn, startup == 'verified');
      expect(c.bookings, isEmpty);
      expect(c.favorites, isEmpty);
      await c.login('b@example.test', 'test');
      expect(c.profile.id, 'b');
      expect(c.bookings, isEmpty);
      expect(c.favorites, isEmpty);
      await c.logout();
      expect(c.legacyBookingsHidden, isFalse);
      final next = _controller();
      await next.initialize();
      expect(next.legacyBookingsHidden, isFalse);
      expect(next.bookings, isEmpty);
    });
  }

  test(
    'discarding an unreachable session preserves current anonymous data',
    () async {
      await _controller().initialize();
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        'seatmap.bookings',
        jsonEncode([_booking.toJson()]),
      );
      await prefs.setStringList('seatmap.favorites', ['guest']);
      final store = _Sessions()..token = '${_token}a';
      final c = _controller(
        store: store,
        respond: (request) async => throw http.ClientException('Offline'),
      );
      await c.initialize();
      expect(c.accountError, isNotNull);
      expect(c.isLoggedIn, isFalse);
      await prefs.setString('preorder-cart-pending', 'private notes');
      await c.logout();
      expect(prefs.containsKey('preorder-cart-pending'), isFalse);
      expect(c.accountError, isNull);
      expect(store.token, isNull);
      expect(c.bookings.single.id, _booking.id);
      expect(c.favorites, {'guest'});
      final next = _controller();
      await next.initialize();
      expect(next.bookings.single.id, _booking.id);
      expect(next.favorites, {'guest'});
    },
  );

  test(
    'a different server-verified owner on cold start cannot see old carts',
    () async {
      final sessions = _Sessions();
      final a = _controller(store: sessions);
      await a.initialize();
      await a.login(_email, 'test');
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('preorder-cart-legacy', 'private notes');
      final b = _controller(
        store: sessions,
        respond: (request) async =>
            _json({'id': 'b', 'email': 'b@example.test'}),
      );
      await b.initialize();
      expect(b.profile.id, 'b');
      expect(prefs.containsKey('preorder-cart-legacy'), isFalse);
    },
  );

  test(
    'new login waits for local cleanup but not a slow server logout',
    () async {
      final sessions = _Sessions();
      final pendingRevoke = Completer<http.Response>();
      final sent = Completer<void>();
      final c = _controller(
        store: sessions,
        respond: (r) async {
          if (r.url.path.endsWith('/logout')) {
            expect(r.headers['Authorization'], 'Bearer ${_token}a');
            sent.complete();
            return pendingRevoke.future;
          }
          return _login(r.body.contains(_email) ? 'a' : 'b');
        },
      );
      await c.initialize();
      await c.login(_email, 'test');
      sessions.clearing = Completer<void>();
      final signingOut = c.logout();
      final signingIn = c.login('b@example.test', 'test');
      await sent.future;
      expect(c.isLoggedIn, isFalse);
      sessions.clearing!.complete();
      await signingOut;
      expect(await signingIn, isTrue);
      pendingRevoke.complete(http.Response('', 401));
      await Future<void>.delayed(Duration.zero);
      expect(c.profile.id, 'b');
      expect(sessions.token, '${_token}b');
    },
  );
}
