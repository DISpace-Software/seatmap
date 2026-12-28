import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
import '../core/ekipo_api.dart';
import '../ui/workspace_widgets.dart';
import 'task_editor.dart';

/// The same task model drives list filters and workflow actions.
class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key, required this.store});
  final EkipoStore store;
  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  String _filter = 'all';
  bool _byPriority = false;
  final _query = TextEditingController();
  final _queues = ScrollController();
  final _moving = <String>{};
  bool _editing = false;
  @override
  void dispose() {
    _query.dispose();
    _queues.dispose();
    super.dispose();
  }

  String tr(String b, String e) => widget.store.language == 'bg' ? b : e;
  TaskLabels get labels => TaskLabels(widget.store.language);

  String filterName(String value) => switch (value) {
    'all' => tr('Всички', 'All'),
    'mine' => tr('Мои активни', 'My open'),
    'urgent' => tr('Спешни', 'Urgent'),
    'overdue' => tr('Просрочени', 'Overdue'),
    _ => labels.status(value),
  };

  void reset() {
    if (_queues.hasClients) _queues.jumpTo(0);
    setState(() {
      _filter = 'all';
      _query.clear();
    });
  }

  Future<void> openTask(WorkTask? task) async {
    if (_editing || _moving.contains(task?.id)) return;
    _editing = true;
    try {
      FocusScope.of(context).unfocus();
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TaskEditor(store: widget.store, task: task),
        ),
      );
    } finally {
      _editing = false;
    }
  }

  Future<void> moveTask(WorkTask task, String value) async {
    if (!mounted || task.status == value || _moving.contains(task.id)) return;
    final current = widget.store.tasks
        .where((t) => t.id == task.id)
        .firstOrNull;
    if (current?.status != task.status || current?.revision != task.revision) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            tr(
              'Задачата е променена. Проверете етапа.',
              'Task updated. Check its stage.',
            ),
          ),
        ),
      );
      return;
    }
    setState(() => _moving.add(task.id));
    try {
      await widget.store.moveTask(task.id, value);
    } catch (error) {
      if (mounted) {
        final conflict =
            error is EkipoApiException && error.message == 'task-changed';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              conflict
                  ? tr(
                      'Задачата е променена. Проверете етапа.',
                      'Task updated. Check its stage.',
                    )
                  : tr('Промяната не е запазена.', 'Change was not saved.'),
            ),
          ),
        );
        if (conflict) await refreshWorkspace(widget.store.refresh);
      }
    } finally {
      if (mounted) setState(() => _moving.remove(task.id));
    }
  }

  int _compare(WorkTask a, WorkTask b) {
    if ((a.status == 'done') != (b.status == 'done')) {
      return a.status == 'done' ? 1 : -1;
    }
    final date = a.due.compareTo(b.due);
    final rank = taskPriorities
        .indexOf(a.priority)
        .compareTo(taskPriorities.indexOf(b.priority));
    final first = _byPriority ? rank : date;
    if (first != 0) return first;
    final second = _byPriority ? date : rank;
    return second == 0 ? a.id.compareTo(b.id) : second;
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.store,
    builder: (context, _) {
      final query = _query.text.trim().toLowerCase();
      final now = DateTime.now();
      final actor = widget.store.actorId;
      final counts = {
        'all': 0,
        if (actor != null) 'mine': 0,
        'overdue': 0,
        'urgent': 0,
        for (final stage in taskStatuses) stage: 0,
      };
      final tasks = <WorkTask>[];
      final text = Theme.of(context).textTheme;
      final colors = Theme.of(context).colorScheme;
      final all = widget.store.tasks;
      int open = 0;
      for (final task in all) {
        final active = task.status != 'done';
        if (active) open++;
        if (query.isNotEmpty &&
            !'${task.title} ${task.description} ${labels.department(task.department)}'
                .toLowerCase()
                .contains(query)) {
          continue;
        }
        final queues = [
          'all',
          task.status,
          if (active && actor != null && task.assigneeId == actor) 'mine',
          if (active && task.due.isBefore(now)) 'overdue',
          if (active && task.priority == 'urgent') 'urgent',
        ];
        for (final queue in queues) {
          counts[queue] = counts[queue]! + 1;
        }
        if (queues.contains(_filter)) tasks.add(task);
      }
      tasks.sort(_compare);
      return CustomScrollView(
        key: const PageStorageKey('tasks'),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            sliver: SliverToBoxAdapter(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: SectionHeading(
                          tr(
                            'Активни $open · Готови ${all.length - open}',
                            '$open open · ${all.length - open} done',
                          ),
                          tr('Задачи', 'Tasks'),
                        ),
                      ),
                      IconButton.filled(
                        onPressed: () => openTask(null),
                        tooltip: tr('Нова задача', 'New task'),
                        icon: const Icon(Icons.add),
                      ),
                    ],
                  ),
                  TextField(
                    controller: _query,
                    textInputAction: TextInputAction.search,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      hintText: tr('Търсене на задачи', 'Search tasks'),
                      suffixIcon: _query.text.isEmpty
                          ? null
                          : IconButton(
                              tooltip: tr('Изчисти търсенето', 'Clear search'),
                              onPressed: () => setState(_query.clear),
                              icon: const Icon(Icons.clear),
                            ),
                      prefixIcon: const Icon(Icons.search),
                    ),
                  ),
                  const SizedBox(height: 10),
                  SingleChildScrollView(
                    controller: _queues,
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final item in counts.entries)
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              showCheckmark: false,
                              selected: _filter == item.key,
                              label: Text(
                                '${filterName(item.key)}  ${item.value}',
                              ),
                              onSelected: (_) =>
                                  setState(() => _filter = item.key),
                            ),
                          ),
                      ],
                    ),
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: Semantics(
                          liveRegion: true,
                          child: Text(
                            '${filterName(_filter)} · ${tasks.length}',
                            style: text.labelLarge,
                          ),
                        ),
                      ),
                      PopupMenuButton<bool>(
                        tooltip: tr('Сортиране', 'Sort tasks'),
                        initialValue: _byPriority,
                        onSelected: (value) =>
                            setState(() => _byPriority = value),
                        itemBuilder: (_) => [
                          PopupMenuItem(
                            value: false,
                            child: Text(tr('По срок', 'By deadline')),
                          ),
                          PopupMenuItem(
                            value: true,
                            child: Text(tr('По приоритет', 'By priority')),
                          ),
                        ],
                        child: SizedBox(
                          height: 48,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.sort_rounded,
                                size: 18,
                                color: colors.primary,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                _byPriority
                                    ? tr('Приоритет', 'Priority')
                                    : tr('Срок', 'Deadline'),
                                style: text.labelLarge?.copyWith(
                                  color: colors.primary,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          if (tasks.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    Icon(Icons.task_alt, size: 44, color: colors.primary),
                    const SizedBox(height: 12),
                    Text(
                      tr('Няма задачи в този изглед', 'No tasks in this view'),
                      textAlign: TextAlign.center,
                    ),
                    if (query.isNotEmpty || _filter != 'all')
                      TextButton(
                        onPressed: reset,
                        child: Text(tr('Покажи всички', 'Show all')),
                      ),
                  ],
                ),
              ),
            ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
            sliver: SliverList.builder(
              itemCount: tasks.length,
              itemBuilder: (context, index) {
                final task = tasks[index];
                return _TaskCard(
                  key: ValueKey(task.id),
                  task: task,
                  now: now,
                  labels: labels,
                  mine: actor != null && actor == task.assigneeId,
                  busy: _moving.contains(task.id),
                  onOpen: () => openTask(task),
                  onMove: (value) => moveTask(task, value),
                );
              },
            ),
          ),
        ],
      );
    },
  );
}

class _TaskCard extends StatelessWidget {
  const _TaskCard({
    super.key,
    required this.task,
    required this.labels,
    required this.now,
    required this.mine,
    required this.busy,
    required this.onOpen,
    required this.onMove,
  });
  final WorkTask task;
  final TaskLabels labels;
  final DateTime now;
  final bool mine, busy;
  final VoidCallback onOpen;
  final ValueChanged<String> onMove;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final dark = colors.brightness == Brightness.dark;
    final late = task.status != 'done' && task.due.isBefore(now);
    final (flag, color) = switch (task.priority) {
      'urgent' => (Icons.error_outline, colors.error),
      'high' => (
        Icons.keyboard_double_arrow_up,
        dark ? const Color(0xffffce7b) : const Color(0xff824700),
      ),
      'low' => (
        Icons.arrow_downward,
        dark ? const Color(0xff88d8b7) : const Color(0xff15684a),
      ),
      _ => (
        Icons.drag_handle,
        dark ? const Color(0xff9fcbff) : const Color(0xff285894),
      ),
    };
    final tr = labels.tr;
    final dueColor = late ? colors.error : colors.onSurfaceVariant;
    final stageColor = task.status == 'blocked' ? colors.error : colors.primary;
    final stageIcon = switch (task.status) {
      'done' => Icons.check_circle_outline,
      'blocked' => Icons.block,
      'review' => Icons.fact_check_outlined,
      'progress' => Icons.timelapse,
      _ => Icons.circle_outlined,
    };
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        onTap: busy ? null : onOpen,
        borderRadius: BorderRadius.circular(18),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 10,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: color.withValues(alpha: .09),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(flag, size: 16, color: color),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              labels.priority(task.priority),
                              style: text.labelMedium?.copyWith(
                                color: color,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Text(
                    labels.department(task.department),
                    style: text.labelMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  if (mine)
                    Text(
                      tr('За мен', 'For me'),
                      style: text.labelMedium?.copyWith(color: colors.primary),
                    ),
                  if (task.attachments.isNotEmpty)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.attach_file,
                          size: 16,
                          color: colors.onSurfaceVariant,
                        ),
                        Text(
                          '${task.attachments.length}',
                          semanticsLabel: tr(
                            'Файлове ${task.attachments.length}',
                            'Files ${task.attachments.length}',
                          ),
                          style: text.labelMedium,
                        ),
                      ],
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                task.title,
                style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              if (task.description.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    task.description,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: text.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              LayoutBuilder(
                builder: (context, box) {
                  final due = Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        late ? Icons.warning_amber_rounded : Icons.schedule,
                        size: 17,
                        color: dueColor,
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          '${labels.deadline(context, task.due, now)}${late ? "\n${tr('Просрочена', 'Overdue')}" : ""}',
                          style: text.labelMedium?.copyWith(color: dueColor),
                        ),
                      ),
                    ],
                  );
                  final stage = PopupMenuButton<String>(
                    enabled: !busy,
                    tooltip: tr('Промени етапа', 'Change stage'),
                    initialValue: task.status,
                    onSelected: onMove,
                    itemBuilder: (_) => [
                      for (final value in taskStatuses)
                        PopupMenuItem(
                          value: value,
                          child: Text(labels.status(value)),
                        ),
                    ],
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 48),
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        color: stageColor.withValues(alpha: .08),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (busy)
                            const SizedBox.square(
                              dimension: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          else
                            Icon(stageIcon, size: 16, color: stageColor),
                          const SizedBox(width: 6),
                          Flexible(
                            child: Text(
                              labels.status(task.status),
                              style: text.labelLarge?.copyWith(
                                color: stageColor,
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Icon(Icons.expand_more, size: 16, color: stageColor),
                        ],
                      ),
                    ),
                  );
                  if (box.maxWidth <
                      285 * MediaQuery.textScalerOf(context).scale(14) / 14) {
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [due, const SizedBox(height: 8), stage],
                    );
                  }
                  return Row(
                    children: [
                      Expanded(child: due),
                      const SizedBox(width: 8),
                      stage,
                    ],
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}
