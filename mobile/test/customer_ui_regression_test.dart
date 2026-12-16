import 'dart:convert';

import 'package:intl/date_symbol_data_local.dart';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:seatmap_mobile/domain/menu.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/menu_screen.dart';
import 'package:seatmap_mobile/ui/screens/support_screens.dart';
import 'package:seatmap_mobile/ui/theme.dart';

import 'menu_preorder_test.dart' as fixture;

const internalTable = 'STAFF-ONLY-TABLE-91';
final booking = Booking(
  id: 'privacy-demo',
  restaurantId: fixture.restaurant.id,
  restaurantName: fixture.restaurant.name,
  restaurantImage: '',
  date: DateTime(2099, 12, 1),
  time: '19:30',
  guests: 2,
  tableIds: [internalTable],
  tableLabel: internalTable,
  guestName: 'Guest',
  phone: '',
);

void main() {
  setUpAll(() async {
    for (final language in ['en', 'bg', 'ru']) {
      await initializeDateFormatting(language);
    }
  });
  setUp(() => SharedPreferences.setMockInitialValues({}));

  for (final screen in [
    'cart',
    'orders',
    'reservations',
    'confirmation',
    'form',
  ]) {
    testWidgets(
      '$screen keeps internal table identifiers out of customer text',
      (tester) async {
        fixture.phone(tester);
        final controller = AppController(
          initialLanguage: 'en',
          repository: fixture.MenuRepository(),
        );
        controller.bookings = [booking];
        controller.restaurants = [fixture.restaurant];
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString(
          'demo-preorders-${booking.id}',
          jsonEncode([
            {'id': 'draft', 'status': 'Draft', 'items': [], 'totalMinor': 0},
          ]),
        );
        final Widget body = switch (screen) {
          'cart' => PreorderCartScreen(
            controller: controller,
            restaurant: fixture.restaurant,
            booking: booking,
            dishes: fixture.dishes,
            quantities: const {1: 1},
            policy: const PreorderSettings(enabled: true),
          ),
          'orders' => PreordersScreen(controller: controller),
          'reservations' => BookingsScreen(controller: controller),
          'confirmation' => BookingSuccessScreen(
            booking: booking,
            controller: controller,
            restaurant: fixture.restaurant,
          ),
          _ => BookingFormScreen(
            controller: controller,
            restaurant: fixture.restaurant,
            tables: const [
              SeatTable(
                id: internalTable,
                label: internalTable,
                zoneId: 'hall',
                x: 50,
                y: 50,
                capacity: 2,
              ),
            ],
          ),
        };
        await tester.pumpWidget(MaterialApp(theme: seatMapTheme(), home: body));
        await tester.pumpAndSettle();
        expect(find.textContaining(internalTable), findsNothing);
        // Hiding the label must not strip the identifier needed by booking APIs.
        expect(controller.bookings.single.tableIds, [internalTable]);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller.dispose();
      },
    );
  }

  testWidgets(
    'removed portion instructions do not revive when quantity grows',
    (tester) async {
      fixture.phone(tester);
      final controller = AppController(
        initialLanguage: 'en',
        repository: fixture.MenuRepository(),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: seatMapTheme(),
          home: PreorderCartScreen(
            controller: controller,
            restaurant: fixture.restaurant,
            booking: booking,
            dishes: fixture.dishes,
            quantities: const {1: 2},
            policy: const PreorderSettings(enabled: true),
            draft: const {
              'id': 'draft',
              'status': 'Draft',
              'items': [
                {'menuItemId': 1, 'quantity': 1, 'notes': 'No bacon'},
                {'menuItemId': 1, 'quantity': 1, 'notes': 'Sauce separately'},
              ],
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Remove one'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Add one'));
      await tester.pumpAndSettle();
      expect(find.text('Sauce separately'), findsNothing);
      expect(find.text('No bacon'), findsOneWidget);
      await tester.tap(find.text('Save unpaid draft'));
      await tester.pumpAndSettle();
      final prefs = await SharedPreferences.getInstance();
      final drafts =
          jsonDecode(prefs.getString('demo-preorders-${booking.id}')!) as List;
      final items = drafts.single['items'] as List;
      expect(items.map((e) => e['notes']), ['No bacon', '']);
      expect(items.map((e) => e['quantity']), [1, 1]);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
    },
  );
}
