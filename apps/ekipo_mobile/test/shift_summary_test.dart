import 'package:ekipo_mobile/core/models.dart';
import 'package:ekipo_mobile/core/shift_summary.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('only the part of completed sessions inside today counts', () {
    final sessions = [
      TimeSession(
        start: DateTime(2026, 12, 17, 20),
        end: DateTime(2026, 12, 18, 1, 30),
      ),
      TimeSession(
        start: DateTime(2026, 12, 12, 9),
        end: DateTime(2026, 12, 12, 13),
      ),
      TimeSession(
        start: DateTime(2026, 12, 18, 11).toUtc(),
        end: DateTime(2026, 12, 18, 12).toUtc(),
      ),
    ];
    expect(completedMinutesToday(sessions, DateTime(2026, 12, 18, 14)), 150);
  });
  test(
    'a shift disappears at its exact end, without mutating the calendar',
    () {
      WorkShift shift(int day, String start, String end) => WorkShift(
        date: DateTime(2026, 12, day),
        start: start,
        end: end,
        department: 'Kitchen',
      );
      final today = shift(18, '11:00', '13:00');
      final tomorrow = shift(19, '09:00', '10:00');
      final roster = [tomorrow, today, shift(18, 'bad', '17:00')];
      expect(nextShift(roster, DateTime(2026, 12, 18, 12)), today);
      expect(nextShift(roster, DateTime(2026, 12, 18, 13)), tomorrow);
      expect(nextShift(roster, DateTime(2026, 12, 19, 10)), isNull);
      expect(roster.first, tomorrow);
    },
  );
}
