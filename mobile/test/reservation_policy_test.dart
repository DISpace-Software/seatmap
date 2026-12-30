import 'package:flutter_test/flutter_test.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/domain/reservation_policy.dart';
import 'package:timezone/data/latest.dart' as tzdata;

void main() {
  setUpAll(tzdata.initializeTimeZones);

  test('Casa six-seat restriction is specific to parties of three', () {
    const casa = 'casa-di-fratelli';
    expect(ReservationPolicy.allowsTable(casa, 3, 6), isFalse);
    expect(ReservationPolicy.allowsTable(casa, 3, 4), isTrue);
    expect(ReservationPolicy.allowsTable(casa, 4, 6), isTrue);
    expect(ReservationPolicy.allowsTable('cofein', 3, 6), isTrue);
  });

  test('slots use restaurant calendar day when UTC is still yesterday', () {
    const restaurant = Restaurant(
      id: 'test',
      name: 'Test',
      opensAt: '00:00',
      closesAt: '01:00',
    );
    expect(
      ReservationPolicy.timesFor(
        restaurant,
        DateTime(2026, 11, 26),
        now: DateTime.utc(2026, 11, 25, 22),
      ),
      ['00:15', '00:30', '00:45', '01:00'],
    );
    expect(
      ReservationPolicy.timesFor(
        restaurant,
        DateTime(2026, 11, 25),
        now: DateTime.utc(2026, 11, 25, 22),
      ),
      isEmpty,
    );
  });

  test('waitlist lead time advances to the next valid quarter-hour', () {
    const restaurant = Restaurant(
      id: 'test',
      name: 'Test',
      opensAt: '18:00',
      closesAt: '19:00',
    );
    expect(
      ReservationPolicy.timesFor(
        restaurant,
        DateTime(2026, 11, 26),
        now: DateTime.utc(2026, 11, 26, 16),
        extraLeadMinutes: 5,
      ),
      ['18:30', '18:45', '19:00'],
    );
  });

  test('capacity cannot authorize an unconfigured table combination', () {
    const tables = [
      SeatTable(id: '1', zoneId: 'main', label: '1', x: 0, y: 0),
      SeatTable(id: '2', zoneId: 'main', label: '2', x: 1, y: 0),
    ];
    expect(
      ReservationPolicy.canSelect(
        const FloorPlan(publicMaxTables: 2),
        tables,
        4,
      ),
      isFalse,
    );
    expect(
      ReservationPolicy.canSelect(
        const FloorPlan(
          publicMaxTables: 2,
          combinations: [
            ['1', '2'],
          ],
        ),
        tables,
        4,
      ),
      isTrue,
    );
  });

  test('booking horizon is inclusive and excludes the following day', () {
    const restaurant = Restaurant(id: 'test', name: 'Test', maxDaysAhead: 10);
    final now = DateTime.utc(2026, 11, 26, 12);
    expect(
      ReservationPolicy.timesFor(restaurant, DateTime(2026, 12, 6), now: now),
      isNotEmpty,
    );
    expect(
      ReservationPolicy.timesFor(restaurant, DateTime(2026, 12, 7), now: now),
      isEmpty,
    );
  });

  test('Sofia daylight-saving change uses restaurant wall time', () {
    const restaurant = Restaurant(
      id: 'test',
      name: 'Test',
      opensAt: '04:00',
      closesAt: '05:00',
    );
    // At 01:00 UTC Bulgaria has already advanced from 03:00 to 04:00.
    expect(
      ReservationPolicy.timesFor(
        restaurant,
        DateTime(2026, 3, 29),
        now: DateTime.utc(2026, 3, 29, 1),
      ),
      ['04:15', '04:30', '04:45', '05:00'],
    );
  });

  for (final time in ['22:00', '23:45', '00:00', '02:00']) {
    test('overnight hall closure includes $time', () {
      expect(
        ReservationPolicy.blockedAt('22:00 - 02:00', time, isHallBlock: true),
        isTrue,
      );
    });
  }
  test('overnight hall closure leaves adjacent quarters available', () {
    for (final time in ['21:45', '02:15']) {
      expect(
        ReservationPolicy.blockedAt('22:00 - 02:00', time, isHallBlock: true),
        isFalse,
      );
    }
  });

  test('occupied table is forbidden even in an allowed combination', () {
    const plan = FloorPlan(
      publicMaxTables: 2,
      combinations: [
        ['1', '2'],
      ],
    );
    const tables = [
      SeatTable(
        id: '1',
        zoneId: 'main',
        label: '1',
        x: 0,
        y: 0,
        occupied: true,
      ),
      SeatTable(id: '2', zoneId: 'main', label: '2', x: 1, y: 0),
    ];
    expect(ReservationPolicy.canSelect(plan, tables, 4), isFalse);
  });
  test('configured combination cannot join different rooms', () {
    const plan = FloorPlan(
      publicMaxTables: 2,
      combinations: [
        ['1', '2'],
      ],
    );
    const tables = [
      SeatTable(id: '1', zoneId: 'main', label: '1', x: 0, y: 0),
      SeatTable(id: '2', zoneId: 'terrace', label: '2', x: 1, y: 0),
    ];
    expect(ReservationPolicy.canSelect(plan, tables, 4), isFalse);
  });
  test('restaurant limit wins over the physical table capacity', () {
    const table = SeatTable(
      id: '1',
      zoneId: 'main',
      label: '1',
      x: 0,
      y: 0,
      capacity: 12,
    );
    expect(
      ReservationPolicy.canSelect(const FloorPlan(publicMaxGuests: 8), [
        table,
      ], 8),
      isTrue,
    );
    expect(
      ReservationPolicy.canSelect(const FloorPlan(publicMaxGuests: 8), [
        table,
      ], 9),
      isFalse,
    );
    expect(ReservationPolicy.canSelect(const FloorPlan(), [table], 0), isFalse);
  });
}
