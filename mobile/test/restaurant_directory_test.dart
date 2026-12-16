import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/guest_account_repository.dart';
import 'package:seatmap_mobile/data/restaurant_directory.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/l10n/language.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/discovery_screens.dart';
import 'package:seatmap_mobile/ui/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

const api = 'https://directory.example.test';
const rows = [
  {'id': 'casa-di-fratelli', 'name': 'Casa'},
  {'id': 'cofein', 'name': 'Cofein'},
  {'id': 'new', 'name': 'New tenant'},
  {
    'id': 'central',
    'name': 'Central',
    'cityId': 'sofia',
    'addressEn': 'Central St.',
    'addressBg': 'Център',
    'timeZoneId': 'Europe/Sofia',
    'phone': '123',
  },
];

http.Response response(Object json) => http.Response(
  jsonEncode(json),
  200,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

class _NoSession implements GuestSessionStore {
  @override
  Future<String?> read() async => null;
  @override
  Future<void> write(String token) async {}
  @override
  Future<void> clear() async {}
}

AppController controllerFor(http.Client client, {String language = 'en'}) {
  final repository = SeatMapRepository(baseUrl: api, client: client);
  addTearDown(repository.close);
  return AppController(
    initialLanguage: language,
    repository: repository,
    accounts: GuestAccountRepository(baseUrl: api, store: _NoSession()),
  );
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('one directory request covers every tenant, without a booking or branding request', () async {
    final calls = <String>[];
    final controller = controllerFor(
      MockClient((request) async {
        calls.add(request.url.path);
        return response({
          'restaurants': [
            ...rows,
            rows.first,
            null,
            {'name': 'missing id'},
            for (var i = 0; i < 30; i++)
              {'id': 'id-$i', 'name': 'Place $i', 'cityId': 'varna'},
          ],
        });
      }),
    );
    await controller.refreshRestaurants();
    expect(calls, ['/api/v1/restaurants']);
    expect(controller.restaurants, hasLength(34));
    expect(
      controller.restaurants.every((r) => r.availableTimes.isEmpty),
      isTrue,
    );
    expect(controller.selectedCityLabel, 'Plovdiv');
    expect(controller.visibleRestaurants.map((r) => r.id), [
      'casa-di-fratelli',
      'cofein',
    ]);
    controller.setSearch(city: 'София');
    expect(controller.visibleRestaurants.single.address, 'Central St.');
    await controller.setAppLanguage('bg');
    expect(controller.selectedCityLabel, 'София');
    expect(controller.visibleRestaurants.single.address, 'Център');
    controller.setSearch(city: '');
    expect(controller.visibleRestaurants.single.id, 'new');
    expect(controller.visibleRestaurants.single.imageAsset, isEmpty);
    controller.setSearch(city: 'Burgas');
    expect(controller.visibleRestaurants, isEmpty);
  });

  test('the explicit API city wins even for known venues', () {
    final parsed = RestaurantDirectory.cards([
      {...rows.first, 'cityId': 'varna'},
      {...rows[1], 'cityId': null},
    ], 'en');
    expect(parsed.map((r) => r.city), ['varna', '']);
  });

  test('latest refresh wins when the older request finishes last', () async {
    final first = Completer<http.Response>();
    var calls = 0;
    final controller = controllerFor(
      MockClient((_) async {
        if (++calls == 1) return first.future;
        return response({
          'restaurants': [rows.first],
        });
      }),
    );
    final pending = controller.refreshRestaurants();
    await Future<void>.delayed(Duration.zero);
    await controller.refreshRestaurants();
    first.complete(
      response({
        'restaurants': [rows.last],
      }),
    );
    await pending;
    expect(controller.restaurants.single.id, 'casa-di-fratelli');
    expect(controller.loading, isFalse);
  });

  test('cache excludes live data, expires and rejects corrupted snapshots', () {
    final now = DateTime.utc(2026, 12, 16);
    final text = RestaurantDirectory.encode(
      [
        const Restaurant(
          id: 'new',
          name: 'Dinner',
          city: 'varna',
          availableTimes: ['21:30'],
          floorPlan: FloorPlan(revision: 'private-plan'),
        ),
      ],
      now,
      'en',
    );
    expect(text, isNot(contains('21:30')));
    expect(text, isNot(contains('private-plan')));
    expect(
      RestaurantDirectory.restore(text, now, 'en')!.restaurants.single.city,
      'varna',
    );
    expect(
      RestaurantDirectory.restore(
        text,
        now.add(const Duration(hours: 25)),
        'en',
      ),
      isNull,
    );
    expect(
      RestaurantDirectory.restore(
        text,
        now.subtract(const Duration(seconds: 1)),
        'en',
      ),
      isNull,
    );
    expect(RestaurantDirectory.restore('{', now, 'en'), isNull);
  });

  test('last successful cards survive network loss per language, without faking a live detail', () async {
    var offline = false;
    MockClient createClient() => MockClient((request) async {
      if (offline) return http.Response('{}', 503);
      return response(
        request.url.path.endsWith('/context') ? {} : {'restaurants': rows},
      );
    });
    final first = controllerFor(createClient());
    await first.initialize();
    expect(first.cachedDirectoryAt, isNull);
    offline = true;
    final restored = controllerFor(createClient());
    await restored.initialize();
    expect(restored.cachedDirectoryAt, isNotNull);
    expect(restored.visibleRestaurants, hasLength(2));
    await expectLater(
      restored.loadRestaurantDetail(restored.restaurants.first),
      throwsA(isA<SeatMapException>()),
    );
    final otherLanguage = controllerFor(createClient(), language: 'ru');
    await otherLanguage.initialize();
    expect(otherLanguage.restaurants, isEmpty);
    expect(otherLanguage.error, isNotNull);
    offline = false;
    await restored.refreshRestaurants();
    expect(restored.cachedDirectoryAt, isNull);
    expect(restored.error, isNull);
  });

  testWidgets(
    'live cards avoid invented slots, fallback venue photos and empty sections',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final controller = controllerFor(
        MockClient(
          (_) async => response({
            'restaurants': [rows[2]],
          }),
        ),
      );
      await controller.refreshRestaurants();
      await tester.pumpWidget(
        MaterialApp(
          theme: seatMapTheme(),
          home: Scaffold(
            body: DiscoveryScreen(
              controller: controller,
              onOpen: (_) {},
              onSearch: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(appStrings.noCityDirectory), findsOneWidget);
      expect(find.text(appStrings.checkTables), findsOneWidget);
      expect(find.text(appStrings.msgForASpecialEvening), findsNothing);
      expect(find.text(appStrings.msgAvailableToday), findsNothing);
      expect(find.byIcon(Icons.restaurant_rounded), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
