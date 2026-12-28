import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/ekipo_store.dart';
import '../ui/workspace_widgets.dart';
import '../core/training.dart';

class TrainingScreen extends StatefulWidget {
  final EkipoStore store;
  const TrainingScreen({super.key, required this.store});
  @override
  State<TrainingScreen> createState() => _TrainingScreenState();
}

class _TrainingScreenState extends State<TrainingScreen> {
  String filter = 'all';
  bool busy = false;
  String t(String bg, String en) => widget.store.language == 'en' ? en : bg;
  String label(String key) =>
      {
        'all': t('Всички', 'All'),
        'kitchen': t('Кухня', 'Kitchen'),
        'service': t('Сервитьори', 'Waiters'),
        'bar': t('Бар', 'Bar'),
        'management': t('Управление', 'Management'),
        'general': t('Общо', 'General'),
      }[key] ??
      key;
  String text(Map c, String key) =>
      (widget.store.language == 'en' ? c['${key}En'] ?? c[key] : c[key])
          as String? ??
      '';
  Map<String, dynamic>? progress(Map c) {
    for (final p in widget.store.trainingProgress) {
      if (p['courseId'] == c['id'] &&
          p['revision'] == c['revision'] &&
          p['userId'] == (widget.store.actorId ?? 1)) {
        return p;
      }
    }
    return null;
  }

  String status(Map? p) =>
      {
        'review': t('За проверка', 'Awaiting review'),
        'approved': t('Потвърдено', 'Approved'),
        'returned': t('За доработка', 'Changes requested'),
        'progress': t('В процес', 'In progress'),
      }[p?['status']] ??
      t('Не е започнато', 'Not started');
  void editor([Map<String, dynamic>? course]) => Navigator.of(context).push(
    MaterialPageRoute(
      builder: (_) => TrainingEditor(store: widget.store, course: course),
    ),
  );
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.store,
    builder: (context, _) {
      final courses = widget.store.trainingCourses
          .where((c) => filter == 'all' || c['department'] == filter)
          .toList();
      final waiting = widget.store.trainingProgress
          .where(
            (p) =>
                p['status'] == 'review' &&
                widget.store.trainingCourses.any(
                  (c) =>
                      c['id'] == p['courseId'] &&
                      c['revision'] == p['revision'],
                ),
          )
          .toList();
      return Scaffold(
        appBar: AppBar(title: Text(t('Обучение', 'Training'))),
        body: ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: detailInsets(context),
          children: [
            Text(
              t('Академия на екипа', 'Team academy'),
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 8),
            Text(
              t(
                'Материали, практика и потвърждение от ръководител.',
                'Materials, practice and supervisor sign-off.',
              ),
            ),
            const SizedBox(height: 20),
            if (widget.store.canManageTraining)
              OutlinedButton.icon(
                onPressed: () => editor(),
                icon: const Icon(Icons.add),
                label: Text(t('Нова програма', 'New programme')),
              ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final d in ['all', ...trainingDepartments])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(label(d)),
                        selected: filter == d,
                        onSelected: (_) => setState(() => filter = d),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            if (courses.isEmpty)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Text(
                  t(
                    'Все още няма програми в тази категория.',
                    'No programmes in this category yet.',
                  ),
                ),
              ),
            for (final c in courses)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Card(
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () => detail(c['id']),
                    child: Padding(
                      padding: const EdgeInsets.all(22),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(
                                c['department'] == 'kitchen'
                                    ? Icons.restaurant
                                    : c['department'] == 'bar'
                                    ? Icons.local_bar
                                    : Icons.school_outlined,
                                color: Theme.of(context).colorScheme.primary,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  '${label(c['department'])} · v${c['revision']}',
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Text(
                            text(c, 'title'),
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          const SizedBox(height: 8),
                          Text(text(c, 'description')),
                          const SizedBox(height: 18),
                          LinearProgressIndicator(
                            value:
                                ((progress(c)?['completedStepIds'] as List?)
                                        ?.length ??
                                    0) /
                                (c['steps'] as List).length,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            '${(progress(c)?['completedStepIds'] as List?)?.length ?? 0}/${(c['steps'] as List).length} · ${status(progress(c))}',
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            if (widget.store.canManageTraining) ...[
              const SizedBox(height: 20),
              Text(
                t('Очакват потвърждение', 'Awaiting sign-off'),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              if (waiting.isEmpty)
                Text(
                  t(
                    'Няма обучения за проверка.',
                    'No training awaiting review.',
                  ),
                ),
              for (final p in waiting)
                ListTile(
                  leading: const Icon(Icons.fact_check_outlined),
                  title: Text(
                    text(
                      widget.store.trainingCourses.firstWhere(
                        (c) => c['id'] == p['courseId'],
                      ),
                      'title',
                    ),
                  ),
                  subtitle: Text(
                    '${t('Служител', 'Employee')} #${p['userId']}',
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => detail(p['courseId']),
                ),
            ],
          ],
        ),
      );
    },
  );
  void detail(String id) => Navigator.of(context).push(
    MaterialPageRoute(
      builder: (_) => TrainingDetail(store: widget.store, id: id),
    ),
  );
}

class TrainingDetail extends StatefulWidget {
  final EkipoStore store;
  final String id;
  const TrainingDetail({super.key, required this.store, required this.id});
  @override
  State<TrainingDetail> createState() => _TrainingDetailState();
}

class _TrainingDetailState extends State<TrainingDetail> {
  bool busy = false;
  String? error;
  final feedback = TextEditingController();
  Map<int, String> names = {};
  String t(String bg, String en) => widget.store.language == 'en' ? en : bg;
  String text(Map c, String key) =>
      (widget.store.language == 'en' ? c['${key}En'] ?? c[key] : c[key])
          as String? ??
      '';
  @override
  void initState() {
    super.initState();
    loadPeople();
  }

  Future<void> loadPeople() async {
    if (!widget.store.isRemote) return;
    try {
      final result = await widget.store.api!.request(
        'GET',
        '/api/ekipo/task-people',
      );
      if (mounted) {
        setState(
          () => names = {
            for (final p in result['people'])
              p['id'] as int: p['name'] as String,
          },
        );
      }
    } catch (_) {
      /* Stable employee IDs remain visible offline. */
    }
  }

  @override
  void dispose() {
    feedback.dispose();
    super.dispose();
  }

  Future<void> act(String action, Map<String, dynamic> p) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.store.trainingAction(action, p);
    } catch (_) {
      if (mounted) {
        setState(
          () => error = t(
            'Не е запазено. Обновете и опитайте отново.',
            'Could not save. Refresh and retry.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> material(String url) async {
    try {
      if (!trainingUrl(url) ||
          !await launchUrl(
            Uri.parse(url),
            mode: LaunchMode.externalApplication,
          )) {
        throw StateError('link');
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => error = t(
            'Материалът не може да бъде отворен.',
            'Could not open material.',
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.store,
    builder: (context, _) {
      final c = widget.store.trainingCourses.firstWhere(
            (c) => c['id'] == widget.id,
          ),
          steps = c['steps'] as List;
      final own = widget.store.trainingProgress
          .where(
            (p) =>
                p['courseId'] == widget.id &&
                p['revision'] == c['revision'] &&
                p['userId'] == (widget.store.actorId ?? 1),
          )
          .firstOrNull;
      final completed = own?['completedStepIds'] as List? ?? [],
          base = {'courseId': c['id'], 'revision': c['revision']};
      return Scaffold(
        appBar: AppBar(title: Text(text(c, 'title'))),
        body: ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: detailInsets(context),
          children: [
            Text(text(c, 'description')),
            const SizedBox(height: 16),
            Text(
              '${completed.length}/${steps.length} · ${t('Версия', 'Version')} ${c['revision']}',
            ),
            const SizedBox(height: 12),
            LinearProgressIndicator(value: completed.length / steps.length),
            if (error != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (widget.store.canManageTraining)
              TextButton.icon(
                onPressed: busy
                    ? null
                    : () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) =>
                              TrainingEditor(store: widget.store, course: c),
                        ),
                      ),
                icon: const Icon(Icons.edit_outlined),
                label: Text(t('Редактирай програмата', 'Edit programme')),
              ),
            for (var i = 0; i < steps.length; i++)
              Card(
                margin: const EdgeInsets.only(top: 16),
                child: ExpansionTile(
                  key: ValueKey('${c['revision']}-$i-${completed.length}'),
                  initiallyExpanded: i == completed.length,
                  leading: CircleAvatar(
                    radius: 17,
                    child: completed.contains(steps[i]['id'])
                        ? const Icon(Icons.check, size: 18)
                        : Text('${i + 1}'),
                  ),
                  title: Text(text(steps[i], 'title')),
                  childrenPadding: const EdgeInsets.all(18),
                  expandedCrossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SelectableText(text(steps[i], 'body')),
                    if ((steps[i]['url'] as String).isNotEmpty)
                      TextButton.icon(
                        onPressed: () => material(steps[i]['url']),
                        icon: const Icon(Icons.open_in_new),
                        label: Text(t('Отвори материала', 'Open material')),
                      ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed:
                          !busy &&
                              i == completed.length &&
                              (own == null || own['status'] == 'progress')
                          ? () => act('complete', {
                              ...base,
                              'stepId': steps[i]['id'],
                            })
                          : null,
                      child: Text(
                        completed.contains(steps[i]['id'])
                            ? t('Преминат етап', 'Stage completed')
                            : t(
                                'Прегледах и изпълних етапа',
                                'I have reviewed and practised this stage',
                              ),
                      ),
                    ),
                  ],
                ),
              ),
            if (own?['status'] == 'review')
              Padding(
                padding: const EdgeInsets.all(18),
                child: Text(
                  t(
                    'Изпратено за проверка от ръководител.',
                    'Sent to a supervisor for review.',
                  ),
                ),
              ),
            if (own?['status'] == 'approved')
              ListTile(
                leading: const Icon(
                  Icons.verified_outlined,
                  color: Colors.green,
                ),
                title: Text(t('Обучението е потвърдено', 'Training approved')),
              ),
            if ((own?['feedback'] as String? ?? '').isNotEmpty)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(own!['feedback']),
              ),
            if (own?['status'] == 'returned')
              FilledButton(
                onPressed: busy ? null : () => act('resubmit', base),
                child: Text(
                  t('Изпрати отново за проверка', 'Resubmit for review'),
                ),
              ),
            if (widget.store.canManageTraining)
              for (final p in widget.store.trainingProgress.where(
                (p) =>
                    p['courseId'] == widget.id &&
                    p['revision'] == c['revision'] &&
                    p['status'] == 'review',
              ))
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          names[p['userId']] ??
                              '${t('Служител', 'Employee')} #${p['userId']}',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        if (p['userId'] == widget.store.actorId)
                          Text(
                            t(
                              'Друг ръководител трябва да потвърди вашето обучение.',
                              'Another manager must sign off your training.',
                            ),
                          )
                        else ...[
                          TextField(
                            controller: feedback,
                            maxLength: 2000,
                            maxLines: 3,
                            decoration: InputDecoration(
                              labelText: t('Обратна връзка', 'Feedback'),
                            ),
                          ),
                          Wrap(
                            spacing: 8,
                            children: [
                              FilledButton(
                                onPressed: busy
                                    ? null
                                    : () => act('review', {
                                        ...base,
                                        'userId': p['userId'],
                                        'decision': 'approved',
                                        'feedback': feedback.text,
                                      }),
                                child: Text(t('Потвърди', 'Approve')),
                              ),
                              OutlinedButton(
                                onPressed: busy
                                    ? null
                                    : () {
                                        if (feedback.text.trim().isEmpty) {
                                          setState(
                                            () => error = t(
                                              'Добавете причина за връщане.',
                                              'Add a reason for requesting changes.',
                                            ),
                                          );
                                          return;
                                        }
                                        act('review', {
                                          ...base,
                                          'userId': p['userId'],
                                          'decision': 'returned',
                                          'feedback': feedback.text,
                                        });
                                      },
                                child: Text(t('Върни', 'Request changes')),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
          ],
        ),
      );
    },
  );
}

class TrainingEditor extends StatefulWidget {
  final EkipoStore store;
  final Map<String, dynamic>? course;
  const TrainingEditor({super.key, required this.store, this.course});
  @override
  State<TrainingEditor> createState() => _TrainingEditorState();
}

class _TrainingEditorState extends State<TrainingEditor> {
  final form = GlobalKey<FormState>();
  late TextEditingController title, description;
  late String department;
  late List<Map<String, dynamic>> steps;
  bool busy = false, dirty = false;
  String? error;
  String t(String bg, String en) => widget.store.language == 'en' ? en : bg;
  @override
  void initState() {
    super.initState();
    title = TextEditingController(text: widget.course?['title'] ?? '');
    description = TextEditingController(
      text: widget.course?['description'] ?? '',
    );
    department = widget.course?['department'] ?? 'general';
    steps = widget.course == null
        ? [
            {'title': '', 'body': '', 'url': ''},
          ]
        : List<Map<String, dynamic>>.from(
            (jsonDecode(jsonEncode(widget.course!['steps'])) as List).map(
              (s) => Map<String, dynamic>.from(s),
            ),
          );
  }

  @override
  void dispose() {
    title.dispose();
    description.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy || !form.currentState!.validate()) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.store.trainingAction('save', {
        'id': widget.course?['id'],
        'revision': widget.course?['revision'],
        'title': title.text,
        'description': description.text,
        'department': department,
        'steps': steps,
      });
      if (mounted) {
        setState(() {
          dirty = false;
          busy = false;
        });
        Navigator.pop(context);
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          busy = false;
          error = t(
            'Не е запазено. Проверете данните и опитайте отново.',
            'Could not save. Check the details and retry.',
          );
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !dirty && !busy,
    onPopInvokedWithResult: (didPop, _) async {
      if (didPop || busy) return;
      final discard = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(t('Да отхвърля промените?', 'Discard changes?')),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(t('Назад', 'Back')),
            ),
            TextButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(t('Отхвърли', 'Discard')),
            ),
          ],
        ),
      );
      if (discard == true && context.mounted) {
        setState(() => dirty = false);
        Navigator.pop(context);
      }
    },
    child: Scaffold(
      appBar: AppBar(
        title: Text(t('Програма за обучение', 'Training programme')),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: detailInsets(context, vertical: 16),
          child: FilledButton(
            onPressed: busy ? null : save,
            child: Text(
              busy
                  ? t('Запазване…', 'Saving…')
                  : t('Запази програмата', 'Save programme'),
            ),
          ),
        ),
      ),
      body: Form(
        key: form,
        onChanged: () {
          if (!dirty) setState(() => dirty = true);
        },
        child: ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: detailInsets(context),
          children: [
            if (error != null)
              Text(
                error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            TextFormField(
              enabled: !busy,
              controller: title,
              maxLength: 160,
              decoration: InputDecoration(
                labelText: t('Наименование', 'Title'),
              ),
              validator: (v) => v == null || v.trim().isEmpty
                  ? t('Задължително', 'Required')
                  : null,
            ),
            DropdownButtonFormField<String>(
              initialValue: department,
              decoration: InputDecoration(
                labelText: t('Категория', 'Category'),
              ),
              items: [
                for (final d in trainingDepartments)
                  DropdownMenuItem(
                    value: d,
                    child: Text(
                      {
                        'kitchen': t('Кухня', 'Kitchen'),
                        'service': t('Сервитьори', 'Waiters'),
                        'bar': t('Бар', 'Bar'),
                        'management': t('Управление', 'Management'),
                        'general': t('Общо', 'General'),
                      }[d]!,
                    ),
                  ),
              ],
              onChanged: busy
                  ? null
                  : (v) => setState(() {
                      department = v!;
                      dirty = true;
                    }),
            ),
            const SizedBox(height: 16),
            TextFormField(
              enabled: !busy,
              controller: description,
              maxLines: 3,
              maxLength: 2000,
              decoration: InputDecoration(
                labelText: t('Описание', 'Description'),
              ),
            ),
            if (widget.course != null)
              Text(
                t(
                  'Промяната създава нова версия. Етапите се преминават отначало.',
                  'Changes create a new version. Employees restart the stages.',
                ),
              ),
            for (var i = 0; i < steps.length; i++)
              Card(
                key: ObjectKey(steps[i]),
                margin: const EdgeInsets.symmetric(vertical: 12),
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${t('Етап', 'Stage')} ${i + 1}',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      TextFormField(
                        enabled: !busy,
                        initialValue: steps[i]['title'],
                        maxLength: 160,
                        decoration: InputDecoration(
                          labelText: t('Заглавие', 'Title'),
                        ),
                        onChanged: (v) => steps[i]['title'] = v,
                        validator: (v) => v == null || v.trim().isEmpty
                            ? t('Задължително', 'Required')
                            : null,
                      ),
                      TextFormField(
                        enabled: !busy,
                        initialValue: steps[i]['body'],
                        maxLength: 10000,
                        minLines: 4,
                        maxLines: 8,
                        decoration: InputDecoration(
                          labelText: t(
                            'Инструкции и практика',
                            'Instructions and practice',
                          ),
                        ),
                        onChanged: (v) => steps[i]['body'] = v,
                        validator: (v) => v == null || v.trim().isEmpty
                            ? t('Добавете инструкции', 'Add instructions')
                            : null,
                      ),
                      TextFormField(
                        enabled: !busy,
                        initialValue: steps[i]['url'],
                        keyboardType: TextInputType.url,
                        maxLength: 2000,
                        decoration: InputDecoration(
                          labelText: t(
                            'Линк към документ или видео',
                            'Document or video link',
                          ),
                          hintText: 'https://',
                        ),
                        onChanged: (v) => steps[i]['url'] = v,
                        validator: (v) => trainingUrl(v ?? '')
                            ? null
                            : t('Използвайте HTTPS линк', 'Use an HTTPS link'),
                      ),
                      TextButton.icon(
                        onPressed: busy || steps.length == 1
                            ? null
                            : () => setState(() {
                                steps.removeAt(i);
                                dirty = true;
                              }),
                        icon: const Icon(Icons.delete_outline),
                        label: Text(t('Премахни етапа', 'Remove stage')),
                      ),
                    ],
                  ),
                ),
              ),
            OutlinedButton.icon(
              onPressed: busy || steps.length >= 20
                  ? null
                  : () => setState(() {
                      steps.add({'title': '', 'body': '', 'url': ''});
                      dirty = true;
                    }),
              icon: const Icon(Icons.add),
              label: Text(t('Добави етап', 'Add stage')),
            ),
          ],
        ),
      ),
    ),
  );
}
