import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
import '../core/shift_summary.dart';
import '../ui/brand_panel.dart';
import '../ui/ekipo_theme.dart';
import '../ui/workspace_widgets.dart';
import 'training_screen.dart';
import 'lunch_screen.dart';

class TodayScreen extends StatelessWidget {
  const TodayScreen({
    super.key,
    required this.store,
    required this.onSchedule,
    required this.onTasks,
    required this.onChat,
    required this.clocking,
    required this.toggle,
  });
  final EkipoStore store;
  final ValueChanged<DateTime> onSchedule;
  final VoidCallback onTasks, onChat, toggle;
  final bool clocking;

  @override
  Widget build(BuildContext context) {
    final s = store;
    final en = s.language == 'en';
    String t(String bg, String english) => en ? english : bg;
    final now = DateTime.now();
    final planned = nextShift(s.shifts, now);
    final loc = MaterialLocalizations.of(context);
    final pending = s.tasks.where((task) => task.status != 'done');
    final count = pending.length;
    final urgent = pending.where((task) => task.priority == 'urgent').length;
    final started = s.activeShiftStartedAt;
    final last = s.messages.lastOrNull?.createdAt.toLocal();
    final time = last == null
        ? null
        : DateUtils.isSameDay(now, last)
        ? TimeOfDay.fromDateTime(last).format(context)
        : loc.formatShortDate(last);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final panel = _ShiftPanel(
      started: started,
      clocking: clocking,
      toggle: toggle,
      english: en,
      minutes: completedMinutesToday(s.sessions, now),
    );
    final links = Column(
      children: [
        WorkspaceTile(
          Icons.calendar_today_outlined,
          t('Моят график', 'My schedule'),
          planned == null
              ? t('Няма предстоящи смени', 'No upcoming shifts')
              : '${loc.formatShortDate(planned.date)} · ${planned.start}–${planned.end} · ${planned.department}',
          onTap: () => onSchedule(DateUtils.dateOnly(planned?.date ?? now)),
        ),
        WorkspaceTile(
          Icons.task_alt_rounded,
          t('Задачи за екипа', 'Team tasks'),
          [
            if (count == 0)
              t('Няма активни задачи', 'No open tasks')
            else if (count == 1)
              t('1 активна задача', '1 active task')
            else
              t('$count активни задачи', '$count active tasks'),
            if (urgent > 0) t('Спешни: $urgent', 'Urgent: $urgent'),
          ].join(' · '),
          accent: urgent > 0
              ? Theme.of(context).colorScheme.error
              : dark
              ? lime
              : const Color(0xff267357),
          onTap: onTasks,
        ),
        WorkspaceTile(
          Icons.forum_outlined,
          t('Чат на екипа', 'Team chat'),
          time == null
              ? t('Започнете разговор', 'Start a conversation')
              : t('Последно съобщение · $time', 'Last message · $time'),
          accent: dark ? const Color(0xff9ec6ff) : const Color(0xff375e9f),
          onTap: onChat,
        ),
        WorkspaceTile(
          Icons.school_outlined,
          t('Обучение', 'Training'),
          t(
            'Програми, материали и напредък',
            'Programmes, materials and progress',
          ),
          accent: dark ? const Color(0xffffc786) : const Color(0xff996025),
          onTap: () => Navigator.of(
            context,
          ).push(MaterialPageRoute(builder: (_) => TrainingScreen(store: s))),
        ),
        if (s.isRemote)
          WorkspaceTile(
            Icons.lunch_dining_outlined,
            t('Обедно меню', 'Lunch menu'),
            t('Меню за гости и задачи', 'Guest menu and tasks'),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => TeamLunch(store: s, tenant: s.api!.tenant),
              ),
            ),
          ),
      ],
    );
    final list = LayoutBuilder(
      builder: (context, box) {
        final wide =
            box.maxWidth >= 720 &&
            MediaQuery.textScalerOf(context).scale(14) < 20;
        return ListView(
          key: const PageStorageKey('today'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(19, 14, 19, 20),
          children: [
            SectionHeading(
              loc.formatFullDate(now),
              t('Здравей, ${s.actorName}', 'Hello, ${s.actorName}'),
            ),
            if (wide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: panel),
                  const SizedBox(width: 18),
                  Expanded(child: links),
                ],
              )
            else ...[
              panel,
              const SizedBox(height: 17),
              links,
            ],
          ],
        );
      },
    );
    if (!s.isRemote) return list;
    return RefreshIndicator.adaptive(
      onRefresh: () => refreshWorkspace(s.refresh),
      child: list,
    );
  }
}

class _ShiftPanel extends StatelessWidget {
  const _ShiftPanel({
    required this.started,
    required this.clocking,
    required this.toggle,
    required this.english,
    required this.minutes,
  });
  final DateTime? started;
  final bool clocking, english;
  final int minutes;
  final VoidCallback toggle;
  @override
  Widget build(BuildContext context) {
    final active = started != null;
    final since = active
        ? TimeOfDay.fromDateTime(started!).format(context)
        : '';
    String t(String bg, String en) => english ? en : bg;
    final status = active
        ? t('На смяна от $since', 'On shift since $since')
        : t('Отработено днес', 'Worked today');
    return BrandPanel(
      active: active,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  active ? Icons.timelapse_rounded : Icons.schedule_rounded,
                  size: 20,
                  color: lime,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    status,
                    style: const TextStyle(
                      color: lime,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Semantics(
              liveRegion: true,
              child: _TimeReadout(started, minutes, english),
            ),
            const SizedBox(height: 5),
            Text(
              active
                  ? t('Текуща смяна', 'Current shift')
                  : t('Само приключени смени', 'Completed shifts only'),
              style: const TextStyle(color: Color(0xffd5cfe5), fontSize: 13),
            ),
            const SizedBox(height: 19),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: active ? Colors.white : lime,
                foregroundColor: ink,
                disabledBackgroundColor: const Color(0xff494059),
                disabledForegroundColor: Colors.white,
                minimumSize: const Size.fromHeight(52),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
              ),
              onPressed: clocking
                  ? null
                  : () {
                      unawaited(HapticFeedback.selectionClick());
                      toggle();
                    },
              icon: clocking
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator.adaptive(strokeWidth: 2),
                    )
                  : Icon(
                      active ? Icons.stop_rounded : Icons.play_arrow_rounded,
                      size: 23,
                    ),
              label: Text(
                active
                    ? t('Приключи смяната', 'Finish shift')
                    : t('Започни смяна', 'Start shift'),
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One timer for the visible active shift, aligned to its real minute boundary.
/// No per-second ticks and no workspace rebuilds or timekeeping writes.
class _TimeReadout extends StatefulWidget {
  const _TimeReadout(this.started, this.minutes, this.english);
  final DateTime? started;
  final int minutes;
  final bool english;
  @override
  State<_TimeReadout> createState() => _TimeReadoutState();
}

class _TimeReadoutState extends State<_TimeReadout>
    with WidgetsBindingObserver {
  Timer? _timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _schedule();
  }

  @override
  void didUpdateWidget(_TimeReadout oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.started != oldWidget.started) _schedule();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      setState(_schedule);
    } else {
      _timer?.cancel();
    }
  }

  void _schedule() {
    _timer?.cancel();
    if (widget.started == null) return;
    final ms = DateTime.now().difference(widget.started!).inMilliseconds;
    _timer = Timer(
      Duration(milliseconds: 60000 - ms % 60000),
      () => setState(_schedule),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final minutes = widget.started == null
        ? widget.minutes
        : DateTime.now().difference(widget.started!).inMinutes;
    return Text(
      elapsedLabel(minutes < 0 ? 0 : minutes, widget.english),
      style: const TextStyle(
        color: Colors.white,
        fontWeight: FontWeight.w700,
        fontSize: 34,
        letterSpacing: -.9,
        height: 1.15,
        fontFeatures: [FontFeature.tabularFigures()],
      ),
    );
  }
}
