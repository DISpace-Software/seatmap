import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/menu.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/domain/sommelier.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/components.dart';
import 'package:seatmap_mobile/ui/screens/menu_screen.dart';
import 'package:seatmap_mobile/ui/screens/sommelier_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'menu_preorder_test.dart' as fixture;

const wine = MenuDish(
  id: 4,
  name: 'Restaurant wine',
  priceMinor: 825,
  drink: true,
  category: 'wine',
  weight: '150 ml',
);
const menu = [...fixture.dishes, wine];
const offer = <String, dynamic>{
  'menuItemId': 4,
  'name': 'Restaurant wine',
  'volume': '150 ml',
  'serving': 'glass',
  'style': 'white',
  'priceMinor': 825,
  'currency': 'EUR',
  'reasons': ['freshness'],
};
const details = {
  ...offer,
  'why': 'Fresh acidity complements the tomatoes.',
  'taste': 'Light body · bright acidity · dry',
  'ask': 'May I have a glass of Restaurant wine for €8.25?',
};
const pairing = <String, dynamic>{
  'status': 'ok',
  'recommendations': [details],
};

class WineRepository extends fixture.MenuRepository {
  Map<String, dynamic> response = pairing;
  final requests =
      <
        ({
          int id,
          String? serving,
          String? style,
          String? preference,
          int? budget,
        })
      >[];
  final pending = <Completer<Map<String, dynamic>>>[];
  int failures = 0;
  bool defer = false;

  @override
  Future<List<MenuDish>> loadMenu(Restaurant restaurant) async => menu;

  @override
  Future<Map<String, dynamic>> sommelier(
    Restaurant restaurant,
    int dishId, {
    String? serving,
    String? style,
    String? preference,
    int? maxPriceMinor,
  }) async {
    requests.add((
      id: dishId,
      serving: serving,
      style: style,
      preference: preference,
      budget: maxPriceMinor,
    ));
    if (failures > 0) {
      failures--;
      throw const SeatMapException('offline');
    }
    if (defer) {
      final reply = Completer<Map<String, dynamic>>();
      pending.add(reply);
      return reply.future;
    }
    return response;
  }
}

Future<void> openWine(
  WidgetTester tester,
  WineRepository repository, {
  List<MenuDish> dishes = menu,
  MenuDish? selected,
  bool canOrder = true,
  String language = 'en',
  double scale = 1,
}) async {
  fixture.phone(tester);
  SharedPreferences.setMockInitialValues({});
  final controller = AppController(
    initialLanguage: language,
    repository: repository,
  );
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    MaterialApp(
      theme: seatMapTheme(),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context)
            .copyWith(textScaler: TextScaler.linear(scale)),
        child: child!,
      ),
      home: SommelierScreen(
        controller: controller,
        restaurant: fixture.restaurant,
        dishes: dishes,
        dish: selected,
        canOrder: canOrder,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> tapText(WidgetTester tester, String text) async {
  final target = find.text(text).first;
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

void main() {
  test(
    'budget is parsed in cents without exponent, rounding or accidental zero',
    () {
      expect(parseWineBudget('  '), isNull);
      expect(parseWineBudget('10,50'), 1050);
      expect(parseWineBudget('.05'), 5);
      expect(parseWineBudget('100000.00'), 10000000);
      for (final value in [
        '1e4',
        'NaN',
        '0',
        '-1',
        '1.999',
        '100000,01',
        '0.001',
        '5,0.2',
        '.',
      ]) {
        expect(
          () => parseWineBudget(value),
          throwsFormatException,
          reason: value,
        );
      }
    },
  );

  test('compact menu and pairing use the restaurant and language, auto omits preference', () async {
    final urls = <Uri>[];
    final repository = SeatMapRepository(
      baseUrl: 'https://api.example.test',
      client: MockClient((req) async {
        urls.add(req.url);
        return http.Response(
          jsonEncode(
            req.url.path.endsWith('/menu')
                ? {
                    'wines': [offer],
                    'dishes': [
                      {
                        'menuItemId': 1,
                        'name': 'Burrata',
                        'description': 'Basil',
                      },
                    ],
                  }
                : pairing,
          ),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }),
    )..languageCode = 'bg';
    addTearDown(repository.close);
    final items = await repository.sommelierMenu(fixture.restaurant);
    expect(items!.first.priceMinor, 825);
    expect(items.first.drink, isTrue);
    expect(items.last.description, 'Basil');
    await repository.sommelier(fixture.restaurant, 1);
    await repository.sommelier(
      fixture.restaurant,
      1,
      preference: 'fresh',
      serving: 'glass',
      style: 'white',
      maxPriceMinor: 950,
    );
    expect(
      urls.first.path,
      '/api/v1/restaurants/casa-di-fratelli/sommelier/menu',
    );
    expect(urls.first.queryParameters, {'language': 'bg'});
    expect(urls[1].queryParameters, {'language': 'bg', 'dishId': '1'});
    expect(urls.last.queryParameters, {
      'language': 'bg',
      'dishId': '1',
      'preference': 'fresh',
      'serving': 'glass',
      'style': 'white',
      'maxPriceMinor': '950',
    });
  });

  test('only missing compact menu routes (404 or 405) fall back', () async {
    var status = 404;
    final repository = SeatMapRepository(
      baseUrl: 'https://api.example.test',
      client: MockClient((req) async => http.Response('', status)),
    );
    addTearDown(repository.close);
    for (status in [404, 405]) {
      expect(await repository.sommelierMenu(fixture.restaurant), isNull);
      await expectLater(
        repository.sommelier(fixture.restaurant, 1),
        throwsA(isA<SeatMapException>()),
      );
    }
    for (status in [401, 403, 429, 500, 503]) {
      await expectLater(
        repository.sommelierMenu(fixture.restaurant),
        throwsA(isA<SeatMapException>()),
      );
    }
  });

  test('malformed, foreign, non-wine and over-budget replies cannot produce orders', () {
    for (final override in [
      {'estimated': true},
      {'priceMinor': -5},
      {'priceMinor': 8.25},
      {'currency': 'USD'},
      {'name': 'Sangría'},
      {'name': 'Wine sauce'},
      {'name': 'Соус винный'},
    ]) {
      expect(
        () => WineResult.fromJson(
          {
            'status': 'ok',
            'recommendations': [
              {...offer, ...override},
            ],
          },
          noWineFilters,
          menu,
        ),
        throwsFormatException,
      );
    }
    expect(
      () => WineResult.fromJson(pairing, (
        serving: null,
        style: null,
        maxPriceMinor: 824,
      ), menu),
      throwsFormatException,
    );
    expect(
      WineResult.fromJson(
        {
          'status': 'no_wines',
          'recommendations': [offer],
        },
        noWineFilters,
        menu,
      ).matches,
      isEmpty,
    );
    for (final conflict in [
      {'menuItemId': 44},
      {'menuItemId': 1},
      {'name': 'Other wine'},
      {'volume': '750 ml'},
      {'priceMinor': 900},
    ]) {
      expect(
        () => WineResult.fromJson(
          {
            'status': 'ok',
            'recommendations': [
              {...offer, ...conflict},
            ],
          },
          noWineFilters,
          menu,
        ),
        throwsA(isA<WineMenuChanged>()),
      );
    }
  });

  testWidgets(
    'search matches ingredients without listing drinks; filters use exact cents',
    (tester) async {
      final repository = WineRepository();
      await openWine(tester, repository);
      expect(find.text('Lemonade'), findsNothing);
      expect(find.text('Restaurant wine'), findsNothing);
      await tester.enterText(find.byType(TextField), 'unknown');
      await tester.pumpAndSettle();
      expect(find.textContaining('Nothing found'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '  BaSiL    tomato  ');
      await tester.pumpAndSettle();
      expect(find.text('Risotto'), findsNothing);
      await tapText(tester, 'Burrata');
      expect(repository.requests.single.id, 1);
      expect(find.text(details['why']! as String), findsOneWidget);
      await tapText(tester, 'Fresh');
      expect(repository.requests.last.preference, 'fresh');
      await tapText(tester, 'Filters');
      await tapText(tester, 'Glass');
      await tapText(tester, 'White');
      await tester.enterText(find.byType(TextField), '0.005');
      await tapText(tester, 'Find a wine');
      expect(find.textContaining('two decimal places'), findsOneWidget);
      expect(repository.requests, hasLength(2));
      await tester.enterText(find.byType(TextField), '10,50');
      await tapText(tester, 'Find a wine');
      expect(repository.requests.last, (
        id: 1,
        serving: 'glass',
        style: 'white',
        preference: 'fresh',
        budget: 1050,
      ));
      await tapText(tester, 'Burrata');
      await tapText(tester, 'Risotto');
      expect(repository.requests.last.id, 2);
      expect(repository.requests.last.budget, 1050);
    },
  );

  testWidgets(
    'estimated ingredients, generic menu and legacy responses are separate',
    (tester) async {
      final repository = WineRepository()
        ..response = {
          'status': 'consultation',
          'suggestedPairings': [
            {...details, 'estimated': true},
          ],
          'menuOptions': [offer],
        };
      await openWine(tester, repository, selected: menu.first);
      expect(find.text('Based on ingredients'), findsOneWidget);
      expect(find.text('Restaurant wine'), findsOneWidget);
      expect(find.text('8.25 €'), findsOneWidget);
      expect(find.text('Add to preorder'), findsNothing);
      repository.response = {
        'status': 'consultation',
        'menuOptions': [offer],
      };
      await tapText(tester, 'Soft');
      expect(find.textContaining('enough details'), findsOneWidget);
      expect(find.text('Add to preorder'), findsNothing);
      expect(find.textContaining('Fresh acidity'), findsNothing);
      repository.response = {
        'status': 'ok',
        'recommendations': [offer],
      };
      await tapText(tester, 'Auto');
      expect(
        find.text('Fresh acidity balances the richness of the dish.'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'show and copy the exact waiter phrase without access to the cart',
    (tester) async {
      await openWine(
        tester,
        WineRepository(),
        selected: menu.first,
        canOrder: false,
      );
      String? clipboard;
      final messenger = tester.binding.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          clipboard = call.arguments['text'];
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      expect(find.text('Add to preorder'), findsNothing);
      await tapText(tester, 'Show waiter');
      expect(find.text(details['ask'] as String), findsOneWidget);
      await tapText(tester, 'Copy question');
      expect(clipboard, details['ask']);
      expect(find.text('Question copied'), findsOneWidget);
    },
  );

  testWidgets(
    'retry and rapid preference changes never surface an older response',
    (tester) async {
      final repository = WineRepository()..failures = 1;
      await openWine(tester, repository, selected: menu.first);
      expect(find.textContaining('Could not load pairings'), findsOneWidget);
      await tester.tap(find.byIcon(Icons.refresh_rounded).last);
      await tester.pumpAndSettle();
      repository.defer = true;
      await tester.tap(find.text('Fresh'));
      await tester.pump();
      await tester.tap(find.text('Bold'));
      await tester.pump();
      expect(repository.pending, hasLength(2));
      expect(find.text('Add to preorder'), findsNothing);
      repository.pending.last.complete({'status': 'no_match'});
      await tester.pumpAndSettle();
      repository.pending.first.complete(pairing);
      await tester.pumpAndSettle();
      expect(find.text('No matching wines'), findsOneWidget);
      expect(find.text('Restaurant wine'), findsNothing);
    },
  );

  testWidgets('no wines and no dishes prevent impossible queries', (
    tester,
  ) async {
    final repository = WineRepository();
    await openWine(tester, repository, dishes: []);
    expect(find.text('No confirmed wines yet'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await openWine(tester, repository, dishes: [wine]);
    expect(find.textContaining('no dishes to pair'), findsOneWidget);
    expect(repository.requests, isEmpty);
  });

  testWidgets('changed price is hidden until a fresh menu is loaded', (
    tester,
  ) async {
    final repository = WineRepository()
      ..response = {
        'status': 'ok',
        'recommendations': [
          {...details, 'priceMinor': 900},
        ],
      };
    await openWine(tester, repository, selected: menu.first);
    expect(find.textContaining('menu has changed'), findsOneWidget);
    expect(find.text('Restaurant wine'), findsNothing);
    expect(find.text('9.00 €'), findsNothing);
    expect(find.text('Add to preorder'), findsNothing);
    repository.response = pairing;
    await tapText(tester, 'Try again');
    expect(repository.requests.map((request) => request.id), [1, 1]);
    expect(find.text('8.25 €'), findsOneWidget);
  });

  testWidgets('open a dish from the menu and choose wine without a booking', (
    tester,
  ) async {
    fixture.phone(tester);
    SharedPreferences.setMockInitialValues({});
    final repository = WineRepository();
    final controller = AppController(
      initialLanguage: 'en',
      repository: repository,
    );
    addTearDown(controller.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: seatMapTheme(),
        home: MenuScreen(
          controller: controller,
          restaurant: fixture.restaurant,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tapText(tester, 'Burrata');
    await tapText(tester, 'Find a wine');
    expect(repository.requests.single.id, 1);
    expect(find.text('Restaurant wine'), findsOneWidget);
    expect(find.text('Add to preorder'), findsNothing);
  });

  test('legacy menus exclude juice, mixed drinks and wine sauce', () {
    expect(legacySommelierItem(fixture.dishes.last), isFalse);
    for (final name in [
      'САНГРИЯ',
      'Sangría',
      'Винный соус',
      'Wine sauce',
      'Винен сос',
    ]) {
      expect(
        legacySommelierItem(
          MenuDish(
            id: 1,
            name: name,
            priceMinor: 800,
            drink: true,
            category: 'wine-sangria',
          ),
        ),
        isFalse,
      );
    }
    expect(legacySommelierItem(wine), isTrue);
  });

  testWidgets(
    'menu to pairing to cart uses exact price and rejects double taps',
    (tester) async {
      fixture.phone(tester);
      SharedPreferences.setMockInitialValues({});
      final controller = AppController(
        initialLanguage: 'en',
        repository: WineRepository(),
      );
      addTearDown(controller.dispose);
      await tester.pumpWidget(
        MaterialApp(
          theme: seatMapTheme(),
          home: MenuScreen(
            controller: controller,
            restaurant: fixture.restaurant,
            booking: fixture.booking,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tapText(tester, 'Online sommelier');
      await tapText(tester, 'Burrata');
      expect(find.text('8.25 €'), findsOneWidget);
      final add = find.text('Add to preorder');
      await tester.ensureVisible(add);
      await tester.pumpAndSettle();
      await tester.tap(add);
      await tester.tap(add, warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(find.byType(MenuScreen), findsOneWidget);
      await tester.tap(find.byType(PrimaryButton));
      await tester.pumpAndSettle();
      expect(find.text('Restaurant wine\n× 1'), findsOneWidget);
      expect(find.textContaining('8.25'), findsWidgets);
    },
  );
}
