import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
import '../core/leave_service.dart';
import '../core/shift_summary.dart';
import '../ui/workspace_widgets.dart';
import 'google_calendar_screen.dart';
import 'leave_screen.dart';

class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({
    super.key,
    required this.store,
    required this.selectedDay,
    required this.onSelected,
  });
  final EkipoStore store;
  final DateTime selectedDay;
  final ValueChanged<DateTime> onSelected;

  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  int _revision = 0;
  int _jump = 0;

  void _go(DateTime date) {
    _jump++;
    widget.onSelected(DateUtils.dateOnly(date));
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.store;
    final selectedDay = widget.selectedDay;
    final now = DateTime.now();
    final shifts = s.shifts;
    final next = nextShift(shifts, now);
    final days = {for (final shift in shifts) DateUtils.dateOnly(shift.date)};
    final selected =
        shifts
            .where((shift) => DateUtils.isSameDay(shift.date, selectedDay))
            .toList()
          ..sort((a, b) => a.start.compareTo(b.start));
    final colors = Theme.of(context).colorScheme;
    String t(String bg, String en) => s.language == 'bg' ? bg : en;
    return ListView(
      key: const PageStorageKey('schedule'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(17, 14, 17, 28),
      children: [
        SectionHeading(
          t('Смени и почивни дни', 'Shifts and days off'),
          t('Моят график', 'My schedule'),
        ),
        Card(
          margin: EdgeInsets.zero,
          child: Column(
            children: [
              CalendarDatePicker(
                key: ValueKey(_jump),
                initialDate: selectedDay,
                firstDate: DateTime(2020),
                lastDate: DateTime(2100),
                onDateChanged: widget.onSelected,
                dayBuilder: (context, details) {
                  if (!days.contains(details.day)) return details.child;
                  return Stack(
                    alignment: Alignment.center,
                    fit: StackFit.expand,
                    children: [
                      details.child,
                      Positioned(
                        bottom: 2,
                        child: Container(
                          width: 6,
                          height: 4,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(4),
                            color: details.states.contains(WidgetState.selected)
                                ? colors.onPrimary
                                : colors.primary,
                          ),
                        ),
                      ),
                    ],
                  );
                },
              ),
              const Divider(height: 1),
              Wrap(
                alignment: WrapAlignment.center,
                children: [
                  TextButton(
                    onPressed: () => _go(now),
                    child: Text(t('Към днес', 'Today')),
                  ),
                  if (next != null)
                    TextButton.icon(
                      icon: const Icon(Icons.circle, size: 7),
                      label: Text(t('Следваща смяна', 'Next shift')),
                      onPressed: () => _go(next.date),
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Text(
          MaterialLocalizations.of(context).formatFullDate(selectedDay),
          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17),
        ),
        const SizedBox(height: 10),
        _ApprovedAbsence(
          key: ValueKey((selectedDay.year, _revision)),
          store: s,
          selected: selectedDay,
        ),
        if (selected.isEmpty)
          WorkspaceTile(
            Icons.event_available_outlined,
            t('Няма планирана смяна', 'No scheduled shift'),
            s.restaurantName,
          ),
        for (final shift in selected)
          WorkspaceTile(
            Icons.schedule,
            '${shift.start} — ${shift.end}',
            '${shift.department} · ${s.restaurantName}',
          ),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          icon: const Icon(Icons.beach_access_outlined),
          label: Text(t('Отпуски и болнични', 'Time off and sickness')),
          onPressed: () async {
            await Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => LeaveScreen(store: s, initialDate: selectedDay),
              ),
            );
            if (mounted) setState(() => _revision++);
          },
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          icon: const Icon(Icons.event_available_outlined),
          label: const Text('Google Calendar'),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => GoogleCalendarScreen(store: s),
            ),
          ),
        ),
      ],
    );
  }
}

/// Fetch only once per visible calendar year, not on every workspace poll.
/// Returning from the leave editor recreates this widget with refreshed data.
class _ApprovedAbsence extends StatefulWidget {
  const _ApprovedAbsence({
    super.key,
    required this.store,
    required this.selected,
  });
  final EkipoStore store;
  final DateTime selected;
  @override
  State<_ApprovedAbsence> createState() => _ApprovedAbsenceState();
}

class _ApprovedAbsenceState extends State<_ApprovedAbsence> {
  late Future<List<Map>> _requests = _load();

  Future<List<Map>> _load() async {
    final data = await LeaveService.forStore(widget.store)
        .load(widget.selected.year);
    return (data['mine']['requests'] as List)
        .whereType<Map>()
        .where((r) => r['status'] == 'approved')
        .toList();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<List<Map>>(
    future: _requests,
    builder: (context, snapshot) {
      final bg = widget.store.language == 'bg';
      if (snapshot.hasError) {
        return TextButton.icon(
          onPressed: () => setState(() => _requests = _load()),
          icon: const Icon(Icons.refresh),
          label: Text(
            bg
                ? 'Отсъствията не се заредиха. Опитайте отново.'
                : 'Time off unavailable. Retry',
          ),
        );
      }
      final day = leaveDate(widget.selected);
      final requests = snapshot.data?.where(
        (r) => r['from'].compareTo(day) <= 0 && r['until'].compareTo(day) >= 0,
      );
      if (requests == null || requests.isEmpty) return const SizedBox.shrink();
      return Card(
        child: ListTile(
          leading: const Icon(Icons.event_available, color: Colors.green),
          title: Text(bg ? 'Одобрено отсъствие' : 'Approved time off'),
          subtitle: Text(
            requests.map((r) => "${r['from']} — ${r['until']}").join('\n'),
          ),
        ),
      );
    },
  );
}
