import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/seat_map_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';

class _LiveMap extends SeatMapRepository {
  _LiveMap() : super(baseUrl: 'https://directory.example.test');

  @override
  Future<FloorPlan> loadAvailability(
    Restaurant restaurant, {
    required DateTime date,
    required String time,
    required int guests,
  }) async => restaurant.floorPlan;
}

void main() {
  testWidgets('a tall, narrow room stays centered on first fit and on resize', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final repository = _LiveMap();
    addTearDown(repository.close);
    final controller = AppController(
      initialLanguage: 'en',
      repository: repository,
    );
    const restaurant = Restaurant(
      id: 'test',
      name: 'Test',
      floorPlan: FloorPlan(
        revision: 'first',
        zones: [Zone(id: 'main', name: 'Main')],
        tables: [
          SeatTable(id: '1', zoneId: 'main', label: '', x: 50, y: 50),
          SeatTable(id: '2', zoneId: 'main', label: '', x: 50, y: 57),
        ],
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        theme: seatMapTheme(),
        home: SeatMapScreen(controller: controller, restaurant: restaurant),
      ),
    );
    for (final width in [390.0, 360.0]) {
      tester.view.physicalSize = Size(width, 844);
      await tester.pumpAndSettle();
      final center = tester.getCenter(
        find.byKey(const ValueKey('seat-table-1')),
      );
      expect(center.dx, closeTo(width / 2, 1));
      expect(tester.takeException(), isNull);
    }
    await tester.pumpWidget(const SizedBox());
  });
}
