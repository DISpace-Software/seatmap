import 'models.dart';

/// Local-day display only. Payroll is calculated on the server in restaurant time.
int completedMinutesToday(Iterable<TimeSession> sessions, DateTime localNow) {
  final start = DateTime(localNow.year, localNow.month, localNow.day);
  final tomorrow = DateTime(localNow.year, localNow.month, localNow.day + 1);
  var duration = Duration.zero;
  for (final session in sessions) {
    final from = session.start.isBefore(start) ? start : session.start;
    final to = session.end.isAfter(tomorrow) ? tomorrow : session.end;
    if (to.isAfter(from)) duration += to.difference(from);
  }
  return duration.inMinutes;
}

/// Roster entries are calendar dates with wall times, not instants.
/// Return the current or soonest planned shift without changing API order.
WorkShift? nextShift(Iterable<WorkShift> shifts, DateTime localNow) {
  DateTime? earliest;
  WorkShift? result;
  for (final shift in shifts) {
    DateTime? at(String clock) {
      final match = RegExp(r'^([01]\d|2[0-3]):([0-5]\d)$').firstMatch(clock);
      if (match == null) return null;
      final date = shift.date;
      return DateTime(
        date.year,
        date.month,
        date.day,
        int.parse(match[1]!),
        int.parse(match[2]!),
      );
    }

    final start = at(shift.start);
    final end = at(shift.end);
    if (start == null ||
        end == null ||
        !end.isAfter(localNow) ||
        !start.isBefore(end)) {
      continue;
    }
    if (earliest == null || start.isBefore(earliest)) {
      result = shift;
      earliest = start;
    }
  }
  return result;
}
