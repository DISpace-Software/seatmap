import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/menu.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/sommelier_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';

import 'menu_preorder_test.dart' as fixture;
import 'sommelier_test.dart' as wine;

// Optional capture using the JSON exported by local API checks. Never request
// a public server or add sample inventory to the application.
const folder = String.fromEnvironment('SOMMELIER_VISUALS');

Future<void> capture(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  expect(tester.takeException(), isNull);
  await tester.runAsync(() async {
    final boundary = tester.renderObject<RenderRepaintBoundary>(
      find.byKey(const ValueKey('surface')),
    );
    final image = await boundary.toImage(pixelRatio: 2);
    try {
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      await Directory('$folder/mobile').create(recursive: true);
      await File('$folder/mobile/$name.png')
          .writeAsBytes(bytes!.buffer.asUint8List());
    } finally {
      image.dispose();
    }
  });
}

void main() {
  testWidgets(
    'capture localized sommelier screens from local controller samples',
    (tester) async {
      fixture.phone(tester);
      await (FontLoader(
        'Inter',
      )..addFont(rootBundle.load('assets/fonts/Inter.ttf'))).load();
      await (FontLoader(
        'MaterialIcons',
      )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
      for (final language in ['ru', 'bg', 'en']) {
        final samples = {
          for (final key in ['menu', 'dish-1', 'dish-3'])
            key: File('$folder/sample-$key-$language.json').readAsStringSync(),
        };
        final raw = jsonDecode(samples['menu']!);
        final cart = [
          for (final row in raw['wines'])
            MenuDish(
              id: row['menuItemId'],
              name: row['name'],
              drink: true,
              priceMinor: row['priceMinor'],
              weight: row['volume'],
            ),
        ];
        var empty = false;
        final repository = SeatMapRepository(
          baseUrl: 'https://test.example',
          client: MockClient((request) async {
            final key = request.url.path.endsWith('/menu')
                ? 'menu'
                : 'dish-${request.url.queryParameters['dishId']}';
            return http.Response(
              empty ? '{"wines":[],"dishes":[]}' : samples[key]!,
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }),
        );
        final controller = AppController(
          initialLanguage: language,
          repository: repository,
        );
        addTearDown(controller.dispose);
        Future<void> open() async {
          final name = switch (language) {
            'ru' => 'Тестовый ресторан',
            'bg' => 'Тестов ресторант',
            _ => 'Test restaurant',
          };
          await tester.pumpWidget(
            MaterialApp(
              key: UniqueKey(),
              theme: seatMapTheme(),
              builder: (_, child) =>
                  RepaintBoundary(key: const ValueKey('surface'), child: child),
              home: const SizedBox.shrink(),
              initialRoute: '/wine',
              routes: {
                '/wine': (_) => SommelierScreen(
                  controller: controller,
                  restaurant: fixture.restaurant.copyWith(
                    name: empty ? fixture.restaurant.name : name,
                    phone: '+359000000000',
                  ),
                  dishes: cart,
                  canOrder: true,
                ),
              },
            ),
          );
          await tester.pumpAndSettle();
        }

        await open();
        if (language == 'ru') await capture(tester, '01-picker');
        await wine.tapText(tester, raw['dishes'][0]['name']);
        expect(find.text('8.00 €'), findsOneWidget);
        await capture(tester, '02-pairing-$language');
        if (language == 'ru') {
          await tester.tap(find.text('Показать официанту').first);
          await capture(tester, '03-waiter');
          await tester.tap(find.byType(CloseButton));
          await tester.pumpAndSettle();
          await tester.tap(find.text('Фильтры'));
          await tester.pumpAndSettle();
          await wine.tapText(tester, 'Бокал');
          await wine.tapText(tester, 'Белое');
          await tester.enterText(find.byType(TextField), '12,50');
          await capture(tester, '04-filters');
          await tester.binding.handlePopRoute();
          await tester.pumpAndSettle();
          await open();
          await wine.tapText(tester, raw['dishes'][1]['name']);
          await capture(tester, '05-estimated');
          empty = true;
          await open();
          await capture(tester, '06-no-wines');
        }
      }
    },
    skip: folder.isEmpty,
  );
}
