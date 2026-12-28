import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../core/ekipo_store.dart';
import 'task_editor.dart';
import 'voice_recorder.dart';

/// Retain the draft only within this workspace, including tab changes during a send.
class ChatDraft extends ChangeNotifier {
  final text = TextEditingController();
  String? taskId;
  bool sending = false;
  bool _disposed = false;

  void attach(String? id) {
    if (_disposed || sending) return;
    taskId = id;
    notifyListeners();
  }

  Future<void> send(EkipoStore store) async {
    if (_disposed || sending) return;
    final content = text.text.trim();
    if (content.isEmpty && taskId == null) return;
    sending = true;
    notifyListeners();
    try {
      await store.sendMessage(content, taskId: taskId);
      if (!_disposed) {
        if (text.text.trim() == content) text.clear();
        taskId = null;
      }
    } finally {
      sending = false;
      if (!_disposed) notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    text.dispose();
    super.dispose();
  }
}

class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.store, this.draft});
  final EkipoStore store;
  final ChatDraft? draft;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  late final _draft = widget.draft ?? ChatDraft();
  TextEditingController get _text => _draft.text;
  String? get _taskId => _draft.taskId;
  bool get _sending => _draft.sending;
  final _scroll = ScrollController();
  final _away = ValueNotifier(false);
  final _deleting = <String>{};
  bool _opening = false;
  @override
  void initState() {
    super.initState();
    _scroll.addListener(() => _away.value = _scroll.offset > 240);
  }

  void latest() {
    if (!mounted || !_scroll.hasClients) return;
    if (MediaQuery.disableAnimationsOf(context) || _scroll.offset > 1200) {
      _scroll.jumpTo(0);
    } else {
      _scroll.animateTo(
        0,
        duration: const Duration(milliseconds: 175),
        curve: Curves.easeOutCubic,
      );
    }
  }

  bool get bg => widget.store.language == 'bg';
  String tr(String b, String e) => bg ? b : e;
  @override
  void dispose() {
    if (widget.draft == null) _draft.dispose();
    _scroll.dispose();
    _away.dispose();
    super.dispose();
  }

  Future<void> send() async {
    if (_sending || (_text.text.trim().isEmpty && _taskId == null)) return;
    try {
      await _draft.send(widget.store);
      if (!mounted) return;
      WidgetsBinding.instance.addPostFrameCallback((_) => latest());
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              tr(
                'Съобщението не е запазено. Опитайте отново.',
                'Message was not saved. Please try again.',
              ),
            ),
          ),
        );
      }
    }
  }

  Future<void> attach() async {
    if (_opening || _sending) return;
    _opening = true;
    try {
      final id = await showModalBottomSheet<String>(
        context: context,
        useSafeArea: true,
        showDragHandle: true,
        isScrollControlled: true,
        builder: (_) => _TaskPicker(store: widget.store),
      );
      if (id != null && mounted) _draft.attach(id);
    } finally {
      _opening = false;
    }
  }

  Future<void> details(WorkTask task) async {
    if (_opening) return;
    _opening = true;
    try {
      FocusScope.of(context).unfocus();
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TaskEditor(store: widget.store, task: task),
        ),
      );
    } finally {
      _opening = false;
    }
  }

  Future<void> delete(String id) async {
    if (!mounted || _deleting.contains(id)) return;
    setState(() => _deleting.add(id));
    try {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(tr('Изтриване на съобщението?', 'Delete message?')),
          content: Text(
            tr(
              'Това действие не може да бъде отменено.',
              'This cannot be undone.',
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(tr('Отказ', 'Cancel')),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(tr('Изтрий', 'Delete')),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
      await widget.store.deleteMessage(id);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              tr('Неуспешно изтриване.', 'Could not delete message.'),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _deleting.remove(id));
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: Listenable.merge([widget.store, _draft]),
    builder: (context, _) => _conversation(context),
  );

  Widget _conversation(BuildContext context) {
    final messages = widget.store.messages;
    final tasks = {for (final task in widget.store.tasks) task.id: task};
    final keyboard = MediaQuery.viewInsetsOf(context).bottom > 0;
    final compact = MediaQuery.sizeOf(context).height < 650;
    final colors = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final now = DateTime.now();
    return Column(
      children: [
        if (!keyboard && !compact)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: Row(
              children: [
                CircleAvatar(
                  backgroundColor: colors.primaryContainer,
                  foregroundColor: colors.onPrimaryContainer,
                  child: const Icon(Icons.groups_rounded),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        tr('Общ чат', 'Team chat'),
                        style: text.titleLarge?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      Text(
                        tr('Видим за целия екип', 'Visible to the entire team'),
                        style: text.bodySmall?.copyWith(
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        Expanded(
          child: messages.isEmpty
              ? Center(
                  child: Text(
                    tr(
                      'Започнете разговор с екипа.',
                      'Start a team conversation.',
                    ),
                  ),
                )
              : Stack(
                  children: [
                    ListView.builder(
                      keyboardDismissBehavior:
                          ScrollViewKeyboardDismissBehavior.onDrag,
                      reverse: true,
                      controller: _scroll,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                      itemCount: messages.length,
                      itemBuilder: (context, position) {
                        final index = messages.length - 1 - position;
                        final message = messages[index];
                        final own = widget.store.owns(message);
                        final date = message.createdAt;
                        final newDay =
                            index == 0 ||
                            !DateUtils.isSameDay(
                              messages[index - 1].createdAt,
                              date,
                            );
                        final task = tasks[message.taskId];
                        return Column(
                          key: ValueKey(message.id),
                          children: [
                            if (newDay)
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 12,
                                ),
                                child: Text(
                                  DateUtils.isSameDay(now, date)
                                      ? tr('Днес', 'Today')
                                      : DateUtils.isSameDay(
                                          DateTime(
                                            now.year,
                                            now.month,
                                            now.day - 1,
                                          ),
                                          date,
                                        )
                                      ? tr('Вчера', 'Yesterday')
                                      : MaterialLocalizations.of(context)
                                            .formatMediumDate(date),
                                  style: text.labelMedium?.copyWith(
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                              ),
                            _MessageBubble(
                              message: message,
                              own: own,
                              store: widget.store,
                              task: task,
                              onOpen: task == null ? null : () => details(task),
                              onDelete: _deleting.contains(message.id)
                                  ? null
                                  : () => delete(message.id),
                            ),
                          ],
                        );
                      },
                    ),
                    Positioned(
                      bottom: 8,
                      right: 12,
                      child: ValueListenableBuilder<bool>(
                        valueListenable: _away,
                        builder: (_, away, _) => away
                            ? IconButton.filledTonal(
                                tooltip: tr(
                                  'Към последното съобщение',
                                  'Jump to latest',
                                ),
                                icon: const Icon(Icons.arrow_downward),
                                onPressed: latest,
                              )
                            : const SizedBox.shrink(),
                      ),
                    ),
                  ],
                ),
        ),
        Container(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(
              top: BorderSide(
                color: Theme.of(context).dividerColor.withValues(alpha: .15),
              ),
            ),
          ),
          child: Column(
            children: [
              if (_taskId != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      const Icon(Icons.task_alt, size: 18),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          tasks[_taskId]?.title ??
                              tr('Задачата не е налична', 'Task unavailable'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      IconButton(
                        onPressed: _sending ? null : () => _draft.attach(null),
                        tooltip: tr(
                          'Премахни прикачването',
                          'Remove attachment',
                        ),
                        icon: const Icon(Icons.close, size: 18),
                      ),
                    ],
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    onPressed: _sending ? null : attach,
                    tooltip: tr('Прикачи задача', 'Attach task'),
                    icon: const Icon(Icons.attach_file),
                  ),
                  Expanded(
                    child: Focus(
                      onKeyEvent: (_, event) {
                        if (event is KeyDownEvent &&
                            event.logicalKey == LogicalKeyboardKey.enter &&
                            !HardwareKeyboard.instance.isShiftPressed &&
                            _text.value.composing.isCollapsed) {
                          send();
                          return KeyEventResult.handled;
                        }
                        return KeyEventResult.ignored;
                      },
                      child: TextField(
                        controller: _text,
                        readOnly: _sending,
                        textCapitalization: TextCapitalization.sentences,
                        minLines: 1,
                        maxLines: keyboard && compact
                            ? (_taskId == null ? 2 : 1)
                            : 5,
                        maxLength: 4000,
                        decoration: InputDecoration(
                          counterText: '',
                          hintText: tr('Съобщение…', 'Message…'),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(20),
                            borderSide: BorderSide.none,
                          ),
                          filled: true,
                        ),
                      ),
                    ),
                  ),
                  if (widget.store.isRemote)
                    VoiceRecorderButton(
                      bg: bg,
                      enabled: !_sending,
                      onSend: (draft) => widget.store.sendVoice(
                        draft.bytes,
                        draft.filename,
                        draft.mimeType,
                        draft.duration.inMilliseconds / 1000,
                      ),
                    ),
                  const SizedBox(width: 8),
                  ValueListenableBuilder<TextEditingValue>(
                    valueListenable: _text,
                    builder: (_, value, _) => IconButton.filled(
                      onPressed:
                          _sending ||
                              (value.text.trim().isEmpty && _taskId == null)
                          ? null
                          : send,
                      tooltip: tr('Изпрати', 'Send'),
                      icon: _sending
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.arrow_upward),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.message,
    required this.store,
    required this.own,
    required this.task,
    required this.onOpen,
    required this.onDelete,
  });
  final TeamMessage message;
  final EkipoStore store;
  final bool own;
  final WorkTask? task;
  final VoidCallback? onOpen, onDelete;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final labels = TaskLabels(store.language);
    final tr = labels.tr;
    final foreground = own ? colors.onPrimaryContainer : colors.onSurface;
    final bg = store.language == 'bg';
    final clock = TimeOfDay.fromDateTime(message.createdAt).format(context);
    return Align(
      alignment: own ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width > 650
              ? 500
              : MediaQuery.sizeOf(context).width * .84,
        ),
        margin: const EdgeInsets.only(bottom: 8),
        padding: EdgeInsets.fromLTRB(14, own ? 0 : 12, 14, 12),
        decoration: BoxDecoration(
          color: own ? colors.primaryContainer : colors.surface,
          border: own ? null : Border.all(color: colors.outlineVariant),
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18),
            topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(own ? 18 : 5),
            bottomRight: Radius.circular(own ? 5 : 18),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    own ? tr('Вие', 'You') : message.author,
                    style: text.labelLarge?.copyWith(
                      color: own ? foreground : colors.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Text(
                  clock,
                  style: text.labelSmall?.copyWith(
                    color: foreground.withValues(alpha: .80),
                  ),
                ),
                if (own)
                  PopupMenuButton<String>(
                    enabled: onDelete != null,
                    padding: EdgeInsets.zero,
                    tooltip: tr('Действия', 'Actions'),
                    onSelected: (_) => onDelete?.call(),
                    itemBuilder: (_) => [
                      PopupMenuItem(
                        value: 'delete',
                        child: Text(
                          tr('Изтрий', 'Delete'),
                          style: TextStyle(color: colors.error),
                        ),
                      ),
                    ],
                    icon: Icon(Icons.more_horiz, size: 20, color: foreground),
                  ),
              ],
            ),
            if (!own) const SizedBox(height: 4),
            if (message.voice)
              _ServerVoice(store: store, id: message.id, bg: bg),
            if (message.text.isNotEmpty)
              SelectableText(
                message.text,
                style: text.bodyLarge?.copyWith(color: foreground),
              ),
            if (message.taskId != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Material(
                  color: colors.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(12),
                  child: InkWell(
                    onTap: onOpen,
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 48),
                      padding: const EdgeInsets.all(10),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.task_alt, size: 18, color: colors.primary),
                          const SizedBox(width: 8),
                          Flexible(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  task?.title ??
                                      tr(
                                        'Задачата не е налична',
                                        'Task unavailable',
                                      ),
                                  style: text.bodyMedium?.copyWith(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (task != null)
                                  Text(
                                    labels.status(task!.status),
                                    style: text.labelSmall?.copyWith(
                                      color: colors.onSurfaceVariant,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          if (onOpen != null)
                            const Icon(Icons.chevron_right, size: 18),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _TaskPicker extends StatefulWidget {
  const _TaskPicker({required this.store});
  final EkipoStore store;
  @override
  State<_TaskPicker> createState() => _TaskPickerState();
}

class _TaskPickerState extends State<_TaskPicker> {
  String _query = '';
  @override
  Widget build(BuildContext context) {
    final labels = TaskLabels(widget.store.language);
    final tr = labels.tr;
    final now = DateTime.now();
    final tasks = widget.store.tasks
        .where(
          (task) =>
              _query.isEmpty ||
              '${task.title} ${labels.department(task.department)}'
                  .toLowerCase()
                  .contains(_query),
        )
        .toList();
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: MediaQuery.sizeOf(context).height * .70,
          child: CustomScrollView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            slivers: [
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  child: TextField(
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.search),
                      hintText: tr('Търсене на задачи', 'Search tasks'),
                    ),
                    onChanged: (value) =>
                        setState(() => _query = value.trim().toLowerCase()),
                    textInputAction: TextInputAction.search,
                  ),
                ),
              ),
              if (tasks.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Center(
                      child: Text(
                        tr('Няма намерени задачи', 'No matching tasks'),
                      ),
                    ),
                  ),
                ),
              SliverList.builder(
                itemCount: tasks.length,
                itemBuilder: (context, index) {
                  final task = tasks[index];
                  return ListTile(
                    leading: const Icon(Icons.task_alt),
                    title: Text(task.title),
                    subtitle: Text(
                      '${labels.department(task.department)} · ${labels.status(task.status)}\n${labels.deadline(context, task.due, now)}',
                    ),
                    isThreeLine: true,
                    trailing: const Icon(Icons.add_circle_outline),
                    onTap: () => Navigator.pop(context, task.id),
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

class _ServerVoice extends StatefulWidget {
  final EkipoStore store;
  final String id;
  final bool bg;
  const _ServerVoice({required this.store, required this.id, required this.bg});
  @override
  State<_ServerVoice> createState() => _ServerVoiceState();
}

class _ServerVoiceState extends State<_ServerVoice> {
  Future<Uint8List>? audio;
  @override
  Widget build(BuildContext context) => audio == null
      ? TextButton.icon(
          onPressed: () =>
              setState(() => audio = widget.store.loadVoice(widget.id)),
          icon: const Icon(Icons.play_arrow),
          label: Text(widget.bg ? 'Гласово съобщение' : 'Voice message'),
        )
      : FutureBuilder<Uint8List>(
          future: audio,
          builder: (context, state) {
            if (state.hasError) {
              return TextButton(
                onPressed: () =>
                    setState(() => audio = widget.store.loadVoice(widget.id)),
                child: Text(widget.bg ? 'Опитай отново' : 'Retry'),
              );
            }
            if (!state.hasData) {
              return const SizedBox(
                width: 24,
                height: 24,
                child: CircularProgressIndicator(),
              );
            }
            return VoiceMessagePlayer(bytes: state.data!, bg: widget.bg);
          },
        );
}
