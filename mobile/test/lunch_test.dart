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
import 'package:seatmap_mobile/domain/lunch.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/lunch_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';

const capture = String.fromEnvironment('LUNCH_CAPTURE');
const casa = Restaurant(id: 'casa-di-fratelli', name: 'Casa di Fratelli');
final photo = capture.isEmpty
    ? '/9j/'
    : base64Encode(File('$capture/sample.jpg').readAsBytesSync());
Map<String, dynamic> catalog() => {
  'now': '12:00',
  'date': '2026-12-28',
  'pickupEnabled': true,
  'slots': ['11:00', '12:30', '15:00'],
  'discountPercent': 15,
  'lunchStart': '11:30',
  'lunchEnd': '15:00',
  'lunch': <String, dynamic>{
    'date': '2026-12-28',
    'photo': 'data:image/jpeg;base64,$photo',
    'published': true,
    'reviewed': true,
    'revision': 'r3',
    'dishes': [
      {
        'id': 1,
        'name': 'Крем супа',
        'category': 'Супи',
        'priceMinor': 350,
        'weightGrams': 250,
      },
      {
        'id': 2,
        'name': 'Ризото с гъби',
        'category': 'Основни ястия',
        'priceMinor': 890,
        'weightGrams': 320,
      },
    ],
  },
};
void main() {
  test('Only published and reviewed current lunch can supply prices', () {
    final data = catalog();
    expect(LunchMenu.parse({...data, 'now': '15:00'}), isNull);
    data['lunch']['published'] = false;
    expect(LunchMenu.parse(data), isNull);
    data['lunch']['published'] = true;
    data['lunch']['reviewed'] = false;
    expect(() => LunchMenu.parse(data), throwsFormatException);
    data['lunch']['dishes'] = [];
    expect(LunchMenu.parse(data)!.dishes, isEmpty);
  });
  test(
    'Tenant-safe pickup link carries only versioned lines and integer cents',
    () {
      final m = LunchMenu.parse(catalog())!;
      expect(m.slots, ['12:30']);
      expect(m.pickupTotal({1: 1}), 297);
      expect(m.pickupTotal({1: 2}), 595);
      expect(
        m.pickupLink(casa.id, {1: 2}).toString(),
        'https://casadifratelli.bg/#seatmap-lunch/casa-di-fratelli/2026-12-28/r3/1x2x350',
      );
      expect(m.pickupLink('unknown', {}), isNull);
      expect(m.pickupLink('cofein', {1: 21}), isNull);
      expect(m.pickupLink('cofein', {3: 1}), isNull);
    },
  );
  for (final width in [320, 390, 820]) {
    testWidgets('Lunch search, cart and publication replacement at $width', (
      tester,
    ) async {
      tester.view.physicalSize = Size(
        width.toDouble(),
        width == 820 ? 1180 : 844,
      );
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      if (capture.isNotEmpty) {
        await (FontLoader(
          'Inter',
        )..addFont(rootBundle.load('assets/fonts/Inter.ttf'))).load();
        await (FontLoader(
          'MaterialIcons',
        )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
      }
      final data = catalog();
      final controller = AppController(
        initialLanguage: 'bg',
        repository: SeatMapRepository(
          baseUrl: 'https://example.test',
          client: MockClient((request) async {
            expect(
              request.url.path,
              '/api/v1/restaurants/casa-di-fratelli/pickup',
            );
            expect(request.method, 'GET');
            return http.Response.bytes(
              utf8.encode(jsonEncode(data)),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }),
        ),
      );
      final key = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: key,
          child: MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: seatMapTheme(),
            home: LunchScreen(
              controller: controller,
              restaurants: const [casa],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Ризото с гъби'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'крем');
      await tester.pumpAndSettle();
      expect(find.text('Ризото с гъби'), findsNothing);
      await tester.tap(find.byTooltip('+ Крем супа'));
      await tester.pumpAndSettle();
      expect(find.text('1 × Крем супа'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '');
      await tester.pumpAndSettle();
      if (capture.isNotEmpty) {
        await tester.runAsync(() async {
          await Future<void>.delayed(const Duration(milliseconds: 250));
        });
        await tester.pumpAndSettle();
        await tester.runAsync(() async {
          final img =
              await (key.currentContext!.findRenderObject()!
                      as RenderRepaintBoundary)
                  .toImage(pixelRatio: 2);
          final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
          File('$capture/seatmap-$width.png')
              .writeAsBytesSync(bytes!.buffer.asUint8List());
          img.dispose();
        });
      }
      data['lunch']['revision'] = 'r4';
      await tester.tap(find.byIcon(Icons.refresh));
      await tester.pumpAndSettle();
      expect(find.text('1 × Крем супа'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      controller.dispose();
    });
  }
}
