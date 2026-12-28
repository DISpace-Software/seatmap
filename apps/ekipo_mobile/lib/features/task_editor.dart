import 'dart:convert';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import '../core/certificate_viewer.dart';
import '../core/document.dart';
import '../core/ekipo_store.dart';
import '../core/ekipo_api.dart';
import '../ui/workspace_widgets.dart';
import 'demo_entry.dart';

/// Shared by the task list, editor and the chat task picker.
class TaskLabels {
  const TaskLabels(this.language);
  final String language;
  String tr(String bg, String en) => language == 'bg' ? bg : en;
  String department(String value) => switch (value) {
    'kitchen' => tr('Кухня', 'Kitchen'),
    'bar' => tr('Бар', 'Bar'),
    'dining' || 'service' => tr('Салон', 'Dining room'),
    'management' => tr('Управление', 'Management'),
    'general' => tr('Общо', 'General'),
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
  String deadline(BuildContext context, DateTime due, DateTime now) {
    final day = DateUtils.isSameDay(due, now)
        ? tr('Днес', 'Today')
        : DateUtils.isSameDay(due, DateTime(now.year, now.month, now.day + 1))
        ? tr('Утре', 'Tomorrow')
        : '${due.day.toString().padLeft(2, '0')}.${due.month.toString().padLeft(2, '0')}${due.year == now.year ? "" : ".${due.year}"}';
    return '$day · ${TimeOfDay.fromDateTime(due).format(context)}';
  }
}

class TaskEditor extends StatefulWidget {
  const TaskEditor({
    super.key,
    required this.store,
    this.task,
    this.lunchTask,
    this.lunchDish,
  });
  final String? lunchTask, lunchDish;
  final EkipoStore store;
  final WorkTask? task;
  @override
  State<TaskEditor> createState() => _TaskEditorState();
}

class _TaskEditorState extends State<TaskEditor> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _title, _description;
  final _titleFocus = FocusNode();
  final _scroll = ScrollController();
  bool _closing = false;
  TaskLabels get labels => TaskLabels(widget.store.language);
  late DateTime _due;
  late String _priority, _department;
  int? _assignee;
  late final String _draftId;
  late List<Map<String, dynamic>> _files;
  List<Map<String, dynamic>> _people = [];
  bool _busy = false, _loading = true, _dirty = false;
  bool _fileBusy = false, _loadFailed = false;
  String? _error;
  bool get bg => widget.store.language == 'bg';
  String tr(String b, String e) => bg ? b : e;
  @override
  void initState() {
    super.initState();
    final t = widget.task;
    _draftId = t?.id ?? 'task-${DateTime.now().microsecondsSinceEpoch}';
    _title = TextEditingController(text: t?.title ?? widget.lunchTask ?? '');
    _description = TextEditingController(
      text: t?.description ?? widget.lunchDish ?? '',
    );
    _due = t?.due.toLocal() ?? DateTime.now().add(const Duration(hours: 2));
    _priority = t?.priority ?? 'normal';
    _department =
        t?.department ?? (widget.lunchTask == null ? 'dining' : 'kitchen');
    _assignee = t?.assigneeId;
    _files = (t?.attachments ?? [])
        .map((f) => Map<String, dynamic>.from(f))
        .toList();
    _loadPeople();
  }

  Future<void> _loadPeople() async {
    if (_loadFailed) {
      setState(() {
        _loading = true;
        _loadFailed = false;
      });
    }
    try {
      final api = widget.store.api;
      final people = api == null
          ? demoProfiles
                .map(
                  (p) => <String, dynamic>{
                    'id': p.id,
                    'name': bg ? p.bg : p.en,
                  },
                )
                .toList()
          : ((await api.request('GET', '/api/ekipo/task-people'))['people']
                    as List)
                .map((p) => Map<String, dynamic>.from(p))
                .toList();
      if (mounted) {
        setState(() {
          _people = people;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _loading = false;
          _loadFailed = true;
        });
      }
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    _titleFocus.dispose();
    _title.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    if (_files.length >= 3 || _fileBusy || _busy) return;
    setState(() => _fileBusy = true);
    try {
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: 'PDF / JPEG / PNG',
            extensions: ['pdf', 'jpg', 'jpeg', 'png'],
            uniformTypeIdentifiers: [
              'com.adobe.pdf',
              'public.jpeg',
              'public.png',
            ],
          ),
        ],
      );
      if (file == null) return;
      if (await file.length() > EkipoDocument.attachmentLimit) {
        throw StateError('size');
      }
      final bytes = await file.readAsBytes();
      if (bytes.length > EkipoDocument.attachmentLimit ||
          file.name.length > 180 ||
          file.name.trim().isEmpty ||
          RegExp(r'[\x00-\x1f/\\]').hasMatch(file.name)) {
        throw StateError('file');
      }
      final mime = EkipoDocument.mime(bytes);
      if (mounted) {
        setState(() {
          _files.add({
            'name': file.name,
            'mime': mime,
            'size': bytes.length,
            'base64': base64Encode(bytes),
          });
          _dirty = true;
          _error = null;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = tr(
            'Изберете PDF, JPEG или PNG до 2 MB.',
            'Choose PDF, JPEG or PNG up to 2 MB.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _fileBusy = false);
    }
  }

  Future<void> _preview(Map<String, dynamic> f) async {
    if (_fileBusy || _busy) return;
    setState(() => _fileBusy = true);
    try {
      final bytes = f['base64'] != null
          ? base64Decode(f['base64'])
          : await widget.store.api!.taskFile(widget.task!.id, f['id']);
      if (!mounted) return;
      if (bytes.length > EkipoDocument.attachmentLimit ||
          EkipoDocument.mime(bytes) != f['mime']) {
        throw StateError('file');
      }
      if ((f['mime'] as String).startsWith('image/')) {
        // A compressed photo can decode to a much larger bitmap. Keep a
        // bounded preview and evict only that image after closing the viewer.
        final image = ResizeImage(
          MemoryImage(bytes),
          width: 2400,
          height: 2400,
          policy: ResizeImagePolicy.fit,
        );
        try {
          await showDialog<void>(
            context: context,
            builder: (c) => Dialog.fullscreen(
              child: Scaffold(
                appBar: AppBar(title: Text(f['name'])),
                body: Center(
                  child: InteractiveViewer(
                    child: Image(
                      image: image,
                      errorBuilder: (_, _, _) => Text(
                        tr(
                          'Файлът не може да се покаже.',
                          'Cannot preview file.',
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        } finally {
          await image.evict();
        }
      } else {
        if (kIsWeb) {
          final location = await getSaveLocation(suggestedName: f['name']);
          if (location != null && mounted) {
            await XFile.fromData(
              bytes,
              mimeType: 'application/pdf',
              name: f['name'],
            ).saveTo(location.path);
          }
        } else {
          await openCertificate(bytes, 'application/pdf');
        }
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = tr(
            'Файлът не може да се отвори.',
            'Could not open attachment.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _fileBusy = false);
    }
  }

  Future<void> _date() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _due,
      firstDate: _due.year < 2020 ? _due : DateTime(2020),
      lastDate: _due.year > 2100 ? _due : DateTime(2100, 12, 31),
    );
    if (picked == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_due),
    );
    if (time == null || !mounted) return;
    _setDue(
      DateTime(picked.year, picked.month, picked.day, time.hour, time.minute),
    );
  }

  void _setDue(DateTime value) {
    setState(() {
      _due = value;
      _dirty = true;
    });
  }

  // A poll may have replaced the task while this editor was open. Never
  // silently roll back another employee’s changes (including file additions).
  bool _sameDetails(WorkTask original, WorkTask current) =>
      original.title == current.title &&
      original.department == current.department &&
      original.description == current.description &&
      original.priority == current.priority &&
      original.assigneeId == current.assigneeId &&
      original.due.isAtSameMomentAs(current.due) &&
      original.attachments.length == current.attachments.length &&
      original.attachments.asMap().entries.every(
        (entry) => mapEquals(entry.value, current.attachments[entry.key]),
      );

  Future<void> _save() async {
    if (_busy || _loading || _fileBusy || _closing) return;
    if (_title.text.trim().isEmpty || !_form.currentState!.validate()) {
      if (_scroll.hasClients) _scroll.jumpTo(0);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _titleFocus.requestFocus();
      });
      setState(() => _error = tr('Въведете заглавие', 'Enter a title'));
      return;
    }
    FocusScope.of(context).unfocus();
    final original = widget.task;
    final latest = original == null
        ? null
        : widget.store.tasks.where((t) => t.id == original.id).firstOrNull;
    if (original != null &&
        (latest == null || !_sameDetails(original, latest))) {
      setState(
        () => _error = tr(
          'Задачата е променена от колега. Копирайте текста и отворете задачата отново.',
          'This task has changed. Copy your edits and reopen the task.',
        ),
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.store.saveTask(
        WorkTask(
          id: _draftId,
          title: _title.text.trim(),
          description: _description.text.trim(),
          department: _department,
          priority: _priority,
          status: latest?.status ?? 'new',
          revision: latest?.revision,
          due: _due,
          assigneeId: _assignee,
          attachments: _files,
        ),
        create: widget.task == null,
      );
      if (mounted) {
        // The route remains mounted throughout its reverse transition.
        _closing = true;
        Navigator.pop(context);
      }
    } catch (error) {
      if (mounted) {
        final conflict =
            error is EkipoApiException && error.message == 'task-changed';
        setState(() {
          _busy = false;
          _error = conflict
              ? tr(
                  'Задачата е променена от колега. Копирайте текста и отворете задачата отново.',
                  'This task has changed. Copy your edits and reopen the task.',
                )
              : tr(
                  'Не е запазено. Данните остават тук — опитайте отново.',
                  'Not saved. Your draft is retained — try again.',
                );
        });
        if (conflict) await refreshWorkspace(widget.store.refresh);
      }
    }
  }

  Future<void> _close() async {
    if (_busy || _fileBusy || _closing) return;
    _closing = true;
    if (_dirty) {
      final discard = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(tr('Да отхвърля ли промените?', 'Discard changes?')),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c, false),
              child: Text(tr('Продължи', 'Keep editing')),
            ),
            TextButton(
              onPressed: () => Navigator.pop(c, true),
              child: Text(tr('Отхвърли', 'Discard')),
            ),
          ],
        ),
      );
      if (discard != true) {
        _closing = false;
        return;
      }
    }
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_dirty && !_busy && !_fileBusy,
    onPopInvokedWithResult: (didPop, _) {
      if (!didPop) _close();
    },
    child: Scaffold(
      appBar: AppBar(
        leading: IconButton(
          onPressed: _close,
          icon: const Icon(Icons.close),
          tooltip: tr('Затвори', 'Close'),
        ),
        actions: [
          if (MediaQuery.viewInsetsOf(context).bottom > 0)
            IconButton(
              tooltip: widget.task == null
                  ? tr('Създай задача', 'Create task')
                  : tr('Запази промените', 'Save changes'),
              onPressed: _busy || _loading || _fileBusy ? null : _save,
              icon: const Icon(Icons.check),
            ),
        ],
        title: Text(
          widget.task == null
              ? tr('Нова задача', 'New task')
              : tr('Детайли на задачата', 'Task details'),
        ),
      ),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Center(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Semantics(
                      liveRegion: true,
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Text(
                          _error!,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(
                                color: Theme.of(context).colorScheme.error,
                              ),
                        ),
                      ),
                    ),
                  FilledButton.icon(
                    onPressed: _busy || _loading || _fileBusy ? null : _save,
                    icon: _busy
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.check),
                    label: Text(
                      widget.task == null
                          ? tr('Създай задача', 'Create task')
                          : tr('Запази промените', 'Save changes'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
            child: Form(
              key: _form,
              onChanged: () {
                if (!_dirty) setState(() => _dirty = true);
              },
              child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.all(20),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                children: [
                  TextFormField(
                    enabled: !_busy,
                    controller: _title,
                    onChanged: (_) {
                      if (_error == tr('Въведете заглавие', 'Enter a title')) {
                        setState(() => _error = null);
                      }
                    },
                    focusNode: _titleFocus,
                    textCapitalization: TextCapitalization.sentences,
                    textInputAction: TextInputAction.next,
                    maxLength: 160,
                    decoration: InputDecoration(
                      labelText: tr('Заглавие *', 'Title *'),
                    ),
                    validator: (v) => v == null || v.trim().isEmpty
                        ? tr('Въведете заглавие', 'Enter a title')
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    enabled: !_busy,
                    controller: _description,
                    textCapitalization: TextCapitalization.sentences,
                    minLines: 2,
                    maxLines: 8,
                    maxLength: 4000,
                    decoration: InputDecoration(
                      labelText: tr(
                        'Описание и инструкции',
                        'Description and instructions',
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (_loading)
                    const LinearProgressIndicator()
                  else if (_loadFailed)
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _loadPeople,
                      icon: const Icon(Icons.refresh),
                      label: Text(
                        tr(
                          'Екипът не се зареди. Опитайте отново.',
                          'Could not load team. Try again.',
                        ),
                      ),
                    )
                  else
                    DropdownButtonFormField<int>(
                      initialValue: _assignee,
                      isExpanded: true,
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.person_outline),
                        labelText: tr('Отговорник', 'Assignee'),
                      ),
                      items: [
                        DropdownMenuItem<int>(
                          value: null,
                          child: Text(tr('Без отговорник', 'Unassigned')),
                        ),
                        if (_assignee != null &&
                            !_people.any((p) => p['id'] == _assignee))
                          DropdownMenuItem(
                            value: _assignee,
                            child: Text(
                              tr('Неактивен служител', 'Inactive employee'),
                            ),
                          ),
                        if (_people.any((p) => p['id'] == widget.store.actorId))
                          DropdownMenuItem<int>(
                            value: widget.store.actorId,
                            child: Text(
                              tr(
                                'За мен · ${widget.store.actorName}',
                                'Me · ${widget.store.actorName}',
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        for (final p in _people)
                          if (p['id'] != widget.store.actorId)
                            DropdownMenuItem<int>(
                              value: p['id'],
                              child: Text(
                                p['name'],
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                      ],
                      onChanged: _busy
                          ? null
                          : (v) => setState(() {
                              _assignee = v;
                              _dirty = true;
                            }),
                    ),
                  const SizedBox(height: 16),
                  DropdownButtonFormField<String>(
                    isExpanded: true,
                    initialValue: _department,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.groups_outlined),
                      labelText: tr('Отдел', 'Department'),
                    ),
                    items: [
                      for (final department in {
                        'dining',
                        'kitchen',
                        'bar',
                        _department,
                      })
                        DropdownMenuItem(
                          value: department,
                          child: Text(
                            labels.department(department),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: _busy
                        ? null
                        : (v) => setState(() {
                            _department = v!;
                            _dirty = true;
                          }),
                  ),
                  const SizedBox(height: 16),
                  DropdownButtonFormField<String>(
                    isExpanded: true,
                    initialValue: _priority,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.flag_outlined),
                      labelText: tr('Приоритет', 'Priority'),
                    ),
                    items: [
                      for (final priority in taskPriorities)
                        DropdownMenuItem(
                          value: priority,
                          child: Text(labels.priority(priority)),
                        ),
                    ],
                    onChanged: _busy
                        ? null
                        : (v) => setState(() {
                            _priority = v!;
                            _dirty = true;
                          }),
                  ),
                  const SizedBox(height: 16),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.event),
                    title: Text(tr('Краен срок', 'Deadline')),
                    subtitle: Text(
                      '${_due.day.toString().padLeft(2, '0')}.${_due.month.toString().padLeft(2, '0')}.${_due.year} · ${_due.hour.toString().padLeft(2, '0')}:${_due.minute.toString().padLeft(2, '0')}',
                    ),
                    trailing: const Icon(Icons.edit_calendar),
                    onTap: _busy ? null : _date,
                  ),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final hours in [1, 2])
                        ActionChip(
                          onPressed: _busy
                              ? null
                              : () => _setDue(
                                  DateTime.now().add(Duration(hours: hours)),
                                ),
                          label: Text(tr('След $hours ч.', 'In ${hours}h')),
                        ),
                      ActionChip(
                        onPressed: _busy
                            ? null
                            : () {
                                final now = DateTime.now();
                                _setDue(
                                  DateTime(
                                    now.year,
                                    now.month,
                                    now.day + 1,
                                    _due.hour,
                                    _due.minute,
                                  ),
                                );
                              },
                        label: Text(tr('Утре', 'Tomorrow')),
                      ),
                    ],
                  ),
                  const Divider(height: 32),
                  Text(
                    tr('Документи и снимки', 'Documents and photos'),
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  Text(
                    tr(
                      'До 3 файла · PDF, JPEG, PNG · до 2 MB всеки',
                      'Up to 3 files · PDF, JPEG, PNG · 2 MB each',
                    ),
                  ),
                  if (_fileBusy) const LinearProgressIndicator(),
                  for (final f in _files)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(
                        f['mime'] == 'application/pdf'
                            ? Icons.picture_as_pdf
                            : Icons.image_outlined,
                      ),
                      title: Text(
                        f['name'],
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: Text(
                        '${((f['size'] as num) / 1024).ceil()} KB',
                      ),
                      onTap: _busy || _fileBusy ? null : () => _preview(f),
                      trailing: IconButton(
                        tooltip: tr('Премахни', 'Remove'),
                        onPressed: _busy || _fileBusy
                            ? null
                            : () => setState(() {
                                _files.remove(f);
                                _dirty = true;
                              }),
                        icon: const Icon(Icons.close),
                      ),
                    ),
                  OutlinedButton.icon(
                    onPressed: _busy || _fileBusy || _files.length >= 3
                        ? null
                        : _pick,
                    icon: const Icon(Icons.attach_file),
                    label: Text(tr('Прикачи файл', 'Attach file')),
                  ),
                  const SizedBox(height: 24),
                ],
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
