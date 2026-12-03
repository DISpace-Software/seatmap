import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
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
  String _query = '';
  bool get bg => widget.store.language == 'bg';
  String tr(String b, String e) => bg ? b : e;
  String department(String value) => switch (value) {
    'kitchen' => tr('Кухня', 'Kitchen'),
    'bar' => tr('Бар', 'Bar'),
    'dining' => tr('Салон', 'Dining room'),
    _ => value,
  };
  String priority(String p) => switch (p) {
    'urgent' => tr('Спешна', 'Urgent'),
    'high' => tr('Висока', 'High'),
    'low' => tr('Ниска', 'Low'),
    _ => tr('Нормална', 'Normal'),
  };
  String status(String s) => switch (s) {
    'progress' => tr('В процес', 'In progress'),
    'blocked' => tr('Блокирана', 'Blocked'),
    'review' => tr('За проверка', 'In review'),
    'done' => tr('Готово', 'Done'),
    _ => tr('Нова', 'New'),
  };
  Color priorityColor(String p) => switch (p) {
    'urgent' => const Color(0xffbe344e),
    'high' => const Color(0xff98620c),
    'low' => const Color(0xff348260),
    _ => const Color(0xff6653aa),
  };
  bool overdue(WorkTask task) {
    final now = DateTime.now();
    return task.status != 'done' &&
        task.due.isBefore(DateTime(now.year, now.month, now.day));
  }

  Future<void> createTask() => openTask(null);
  Future<void> openTask(WorkTask? task) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => TaskEditor(store: widget.store, task: task),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.store,
    builder: (context, _) {
      final tasks = widget.store.tasks
          .where(
            (task) =>
                (_filter == 'all' ||
                    (_filter == 'urgent'
                        ? task.priority == 'urgent' && task.status != 'done'
                        : _filter == 'overdue'
                        ? overdue(task)
                        : task.status == _filter)) &&
                '${task.title} ${department(task.department)}'
                    .toLowerCase()
                    .contains(_query.toLowerCase()),
          )
          .toList();
      return CustomScrollView(
        key: const PageStorageKey('tasks'),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            sliver: SliverToBoxAdapter(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              tr('Задачи', 'Tasks'),
                              style: Theme.of(context).textTheme.headlineLarge
                                  ?.copyWith(fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              tr(
                                'Ясен фокус за всяка смяна.',
                                'A clear focus for every shift.',
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton.filled(
                        onPressed: createTask,
                        tooltip: tr('Нова задача', 'New task'),
                        icon: const Icon(Icons.add),
                      ),
                    ],
                  ),
                  const SizedBox(height: 24),
                  TextField(
                    onChanged: (value) => setState(() => _query = value),
                    decoration: InputDecoration(
                      hintText: tr('Търсене на задачи', 'Search tasks'),
                      prefixIcon: const Icon(Icons.search),
                      filled: true,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(18),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final item in [
                          'all',
                          'progress',
                          'urgent',
                          'overdue',
                          'done',
                        ])
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              selected: _filter == item,
                              label: Text(switch (item) {
                                'all' => tr('Всички', 'All'),
                                'urgent' => tr('Спешни', 'Urgent'),
                                'overdue' => tr('Просрочени', 'Overdue'),
                                _ => status(item),
                              }),
                              onSelected: (_) => setState(() => _filter = item),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    '${tasks.length} ${tr('задачи', 'tasks')}',
                    style: Theme.of(context).textTheme.labelMedium,
                  ),
                  const SizedBox(height: 12),
                ],
              ),
            ),
          ),
          if (tasks.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(40),
                child: Column(
                  children: [
                    const Icon(Icons.task_alt, size: 44),
                    const SizedBox(height: 12),
                    Text(
                      tr('Няма задачи в този изглед', 'No tasks in this view'),
                    ),
                    TextButton(
                      onPressed: () => setState(() {
                        _filter = 'all';
                        _query = '';
                      }),
                      child: Text(tr('Покажи всички', 'Show all')),
                    ),
                  ],
                ),
              ),
            ),
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
            sliver: SliverList.builder(
              itemCount: tasks.length,
              itemBuilder: (context, index) {
                final task = tasks[index];
                final color = priorityColor(task.priority);
                return Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  child: InkWell(
                    onTap: () => openTask(task),
                    borderRadius: BorderRadius.circular(22),
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(
                                Icons.groups_outlined,
                                size: 16,
                                color: Theme.of(context).colorScheme.primary,
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  department(task.department),
                                  style: Theme.of(context)
                                      .textTheme
                                      .labelMedium,
                                ),
                              ),
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  color: color.withValues(alpha: .10),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 5,
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        task.priority == 'urgent'
                                            ? Icons.keyboard_double_arrow_up
                                            : task.priority == 'low'
                                            ? Icons.arrow_downward
                                            : Icons.flag_outlined,
                                        size: 14,
                                        color: color,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        priority(task.priority),
                                        style: TextStyle(
                                          color: color,
                                          fontSize: 12,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Text(
                            task.title,
                            style: Theme.of(context).textTheme.titleMedium
                                ?.copyWith(fontWeight: FontWeight.w700),
                          ),
                          if (task.description.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 8),
                              child: Text(
                                task.description,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          if (task.attachments.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 8),
                              child: Text(
                                '📎 ${task.attachments.length} ${tr('файла', 'files')}',
                              ),
                            ),
                          const SizedBox(height: 18),
                          Row(
                            children: [
                              Icon(
                                overdue(task)
                                    ? Icons.warning_amber_rounded
                                    : Icons.event_outlined,
                                size: 16,
                                color: overdue(task)
                                    ? const Color(0xffbe344e)
                                    : null,
                              ),
                              const SizedBox(width: 5),
                              Expanded(
                                child: Text(
                                  '${task.due.day.toString().padLeft(2, '0')}.${task.due.month.toString().padLeft(2, '0')}${overdue(task) ? ' · ${tr('Просрочена', 'Overdue')}' : ''}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: overdue(task)
                                        ? const Color(0xffbe344e)
                                        : null,
                                  ),
                                ),
                              ),
                              PopupMenuButton<String>(
                                tooltip: tr('Промени етапа', 'Change stage'),
                                initialValue: task.status,
                                onSelected: (value) async {
                                  try {
                                    await widget.store.moveTask(task.id, value);
                                  } catch (_) {
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(
                                            SnackBar(
                                              content: Text(
                                                tr(
                                                  'Промяната не е запазена.',
                                                  'Change was not saved.',
                                                ),
                                              ),
                                            ),
                                          );
                                    }
                                  }
                                },
                                itemBuilder: (_) =>
                                    [
                                          'new',
                                          'progress',
                                          'blocked',
                                          'review',
                                          'done',
                                        ]
                                        .map(
                                          (value) => PopupMenuItem(
                                            value: value,
                                            child: Text(status(value)),
                                          ),
                                        )
                                        .toList(),
                                child: Chip(
                                  label: Text(status(task.status)),
                                  avatar: Icon(
                                    task.status == 'done'
                                        ? Icons.check_circle_outline
                                        : Icons.expand_more,
                                    size: 16,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      );
    },
  );
}
