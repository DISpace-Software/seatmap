import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../core/certificate_viewer.dart';

import 'package:material_ui/material_ui.dart';
import 'package:file_selector/file_selector.dart';

import '../core/ekipo_store.dart';
import 'demo_entry.dart';

class TaskEditor extends StatefulWidget {
  const TaskEditor({super.key, required this.store, this.task});
  final EkipoStore store;
  final WorkTask? task;
  @override
  State<TaskEditor> createState() => _TaskEditorState();
}

class _TaskEditorState extends State<TaskEditor> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _title, _description;
  late DateTime _due;
  late String _priority, _department;
  int? _assignee;
  late final String _draftId;
  late List<Map<String, dynamic>> _files;
  List<Map<String, dynamic>> _people = [];
  bool _busy = false, _loading = true, _dirty = false;
  String? _error;
  bool get bg => widget.store.language == 'bg';
  String tr(String b, String e) => bg ? b : e;
  @override
  void initState() {
    super.initState();
    final t = widget.task;
    _draftId = t?.id ?? 'task-${DateTime.now().microsecondsSinceEpoch}';
    _title = TextEditingController(text: t?.title ?? '');
    _description = TextEditingController(text: t?.description ?? '');
    _due = t?.due.toLocal() ?? DateTime.now().add(const Duration(hours: 2));
    _priority = t?.priority ?? 'normal';
    _department = t?.department ?? 'dining';
    _assignee = t?.assigneeId;
    _files = (t?.attachments ?? [])
        .map((f) => Map<String, dynamic>.from(f))
        .toList();
    _loadPeople();
  }

  Future<void> _loadPeople() async {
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
          _error = tr(
            'Екипът не се зареди. Опитайте отново.',
            'Could not load team. Try again.',
          );
        });
      }
    }
  }

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    if (_files.length >= 3) return;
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
      if (await file.length() > 2 * 1024 * 1024) throw StateError('size');
      final bytes = await file.readAsBytes();
      final mime =
          bytes.length >= 5 &&
              utf8.decode(bytes.take(5).toList(), allowMalformed: true) ==
                  '%PDF-'
          ? 'application/pdf'
          : bytes.length >= 8 &&
                base64Encode(bytes.take(8).toList()) == 'iVBORw0KGgo='
          ? 'image/png'
          : bytes.length >= 3 &&
                bytes[0] == 255 &&
                bytes[1] == 216 &&
                bytes[2] == 255
          ? 'image/jpeg'
          : null;
      if (mime == null || file.name.length > 180) throw StateError('type');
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
    }
  }

  Future<void> _preview(Map<String, dynamic> f) async {
    try {
      final bytes = f['base64'] != null
          ? base64Decode(f['base64'])
          : await widget.store.api!.taskFile(widget.task!.id, f['id']);
      if (!mounted) return;
      if ((f['mime'] as String).startsWith('image/')) {
        await showDialog<void>(
          context: context,
          builder: (c) => Dialog.fullscreen(
            child: Scaffold(
              appBar: AppBar(title: Text(f['name'])),
              body: Center(
                child: InteractiveViewer(
                  child: Image.memory(
                    bytes,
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
      } else {
        if (kIsWeb) {
          final location = await getSaveLocation(suggestedName: f['name']);
          if (location != null) {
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
    }
  }

  Future<void> _date() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _due,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
    );
    if (picked == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_due),
    );
    if (!mounted) return;
    setState(() {
      _due = DateTime(
        picked.year,
        picked.month,
        picked.day,
        time?.hour ?? _due.hour,
        time?.minute ?? _due.minute,
      );
      _dirty = true;
    });
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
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
          status: widget.task?.status ?? 'new',
          due: _due,
          assigneeId: _assignee,
          attachments: _files,
        ),
        create: widget.task == null,
      );
      if (mounted) {
        setState(() {
          _dirty = false;
          _busy = false;
        });
        Navigator.pop(context);
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = tr(
            'Не е запазено. Данните остават тук — опитайте отново.',
            'Not saved. Your draft is retained — try again.',
          );
        });
      }
    }
  }

  Future<void> _close() async {
    if (_busy) return;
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
      if (discard != true) return;
    }
    if (mounted) {
      setState(() => _dirty = false);
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_dirty && !_busy,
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
        title: Text(
          widget.task == null
              ? tr('Нова задача', 'New task')
              : tr('Детайли на задачата', 'Task details'),
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton.icon(
            onPressed: _busy || _loading ? null : _save,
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
        ),
      ),
      body: SafeArea(
        child: Form(
          key: _form,
          onChanged: () => _dirty = true,
          child: ListView(
            padding: const EdgeInsets.all(20),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            children: [
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: Colors.red),
                  ),
                ),
              TextFormField(
                controller: _title,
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
                controller: _description,
                minLines: 3,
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
              else
                DropdownButtonFormField<int>(
                  initialValue: _assignee,
                  isExpanded: true,
                  decoration: InputDecoration(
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
                    ..._people.map(
                      (p) => DropdownMenuItem<int>(
                        value: p['id'],
                        child: Text(p['name'], overflow: TextOverflow.ellipsis),
                      ),
                    ),
                  ],
                  onChanged: (v) => setState(() {
                    _assignee = v;
                    _dirty = true;
                  }),
                ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: _department,
                decoration: InputDecoration(
                  labelText: tr('Отдел', 'Department'),
                ),
                items:
                    {
                          'dining': tr('Салон', 'Dining room'),
                          'kitchen': tr('Кухня', 'Kitchen'),
                          'bar': tr('Бар', 'Bar'),
                          if (![
                            'dining',
                            'kitchen',
                            'bar',
                          ].contains(_department))
                            _department: _department,
                        }.entries
                        .map(
                          (e) => DropdownMenuItem(
                            value: e.key,
                            child: Text(e.value),
                          ),
                        )
                        .toList(),
                onChanged: (v) => setState(() {
                  _department = v!;
                  _dirty = true;
                }),
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: _priority,
                decoration: InputDecoration(
                  labelText: tr('Приоритет', 'Priority'),
                ),
                items:
                    {
                          'urgent': tr('Спешна', 'Urgent'),
                          'high': tr('Висока', 'High'),
                          'normal': tr('Нормална', 'Normal'),
                          'low': tr('Ниска', 'Low'),
                        }.entries
                        .map(
                          (e) => DropdownMenuItem(
                            value: e.key,
                            child: Text(e.value),
                          ),
                        )
                        .toList(),
                onChanged: (v) => setState(() {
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
                onTap: _date,
              ),
              const Divider(),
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
                  subtitle: Text('${((f['size'] as num) / 1024).ceil()} KB'),
                  onTap: () => _preview(f),
                  trailing: IconButton(
                    tooltip: tr('Премахни', 'Remove'),
                    onPressed: _busy
                        ? null
                        : () => setState(() {
                            _files.remove(f);
                            _dirty = true;
                          }),
                    icon: const Icon(Icons.close),
                  ),
                ),
              OutlinedButton.icon(
                onPressed: _busy || _files.length >= 3 ? null : _pick,
                icon: const Icon(Icons.attach_file),
                label: Text(tr('Прикачи файл', 'Attach file')),
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    ),
  );
}
