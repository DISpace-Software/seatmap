import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../core/ekipo_store.dart';
import 'voice_recorder.dart';

/// Drafts stay on screen until persistence succeeds; links reference existing tasks.
class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.store});
  final EkipoStore store;
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _text = TextEditingController();
  final _scroll = ScrollController();
  String? _taskId;
  bool _sending = false;
  bool get bg => widget.store.language == 'bg';
  String tr(String b, String e) => bg ? b : e;
  @override
  void dispose() {
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> send() async {
    if (_sending || (_text.text.trim().isEmpty && _taskId == null)) return;
    setState(() => _sending = true);
    try {
      await widget.store.sendMessage(_text.text.trim(), taskId: _taskId);
      if (!mounted) return;
      _text.clear();
      setState(() => _taskId = null);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.animateTo(
            _scroll.position.maxScrollExtent,
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOut,
          );
        }
      });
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
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> attach() async {
    final id = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (context) => SafeArea(
        child: SizedBox(
          height: MediaQuery.sizeOf(context).height * .65,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(18),
                child: Text(
                  tr('Прикачи задача', 'Attach a task'),
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              Expanded(
                child: ListView(
                  children: [
                    for (final task in widget.store.tasks)
                      ListTile(
                        leading: const Icon(Icons.task_alt),
                        title: Text(task.title),
                        subtitle: Text(task.id),
                        trailing: const Icon(Icons.add_circle_outline),
                        onTap: () => Navigator.pop(context, task.id),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (id != null && mounted) setState(() => _taskId = id);
  }

  Future<void> delete(String id) async {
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
    if (confirmed != true) return;
    try {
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
    }
  }

  String taskTitle(String id) {
    for (final task in widget.store.tasks) {
      if (task.id == id) return task.title;
    }
    return tr('Задачата не е налична', 'Task unavailable');
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.store,
    builder: (context, _) => Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 10),
          child: Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.primaryContainer,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: const Icon(Icons.groups_rounded),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      tr('Общ чат', 'Team chat'),
                      style: Theme.of(context).textTheme.titleLarge
                          ?.copyWith(fontWeight: FontWeight.w800),
                    ),
                    Text(
                      tr('Разговорите на екипа', 'Team conversations'),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: widget.store.messages.isEmpty
              ? Center(
                  child: Text(
                    tr(
                      'Започнете разговор с екипа.',
                      'Start a team conversation.',
                    ),
                  ),
                )
              : ListView.builder(
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.onDrag,
                  controller: _scroll,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 20,
                    vertical: 12,
                  ),
                  itemCount: widget.store.messages.length,
                  itemBuilder: (context, index) {
                    final message = widget.store.messages[index];
                    final own = (widget.store.isRemote
                        ? message.authorId == widget.store.actorId
                        : message.author == EkipoStore.actor);
                    final newDay =
                        index == 0 ||
                        DateUtils.dateOnly(
                              widget.store.messages[index - 1].createdAt,
                            ) !=
                            DateUtils.dateOnly(message.createdAt);
                    return Column(
                      children: [
                        if (newDay)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            child: Text(
                              '${message.createdAt.day}.${message.createdAt.month}.${message.createdAt.year}',
                              style: Theme.of(context).textTheme.labelSmall,
                            ),
                          ),
                        Align(
                          alignment: own
                              ? Alignment.centerRight
                              : Alignment.centerLeft,
                          child: Container(
                            constraints: BoxConstraints(
                              maxWidth: MediaQuery.sizeOf(context).width > 650
                                  ? 500
                                  : MediaQuery.sizeOf(context).width * .84,
                            ),
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.fromLTRB(14, 8, 14, 12),
                            decoration: BoxDecoration(
                              color: own
                                  ? Theme.of(context)
                                        .colorScheme
                                        .primaryContainer
                                  : Theme.of(context).colorScheme.surface,
                              borderRadius: BorderRadius.only(
                                topLeft: const Radius.circular(20),
                                topRight: const Radius.circular(20),
                                bottomLeft: Radius.circular(own ? 20 : 5),
                                bottomRight: Radius.circular(own ? 5 : 20),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Expanded(
                                      child: Text(
                                        own ? tr('Вие', 'You') : message.author,
                                        style: Theme.of(context)
                                            .textTheme
                                            .labelMedium
                                            ?.copyWith(
                                              fontWeight: FontWeight.w700,
                                            ),
                                      ),
                                    ),
                                    if (own)
                                      SizedBox(
                                        height: 32,
                                        width: 32,
                                        child: PopupMenuButton<String>(
                                          padding: EdgeInsets.zero,
                                          tooltip: tr('Действия', 'Actions'),
                                          onSelected: (_) => delete(message.id),
                                          itemBuilder: (_) => [
                                            PopupMenuItem(
                                              value: 'delete',
                                              child: Text(
                                                tr('Изтрий', 'Delete'),
                                              ),
                                            ),
                                          ],
                                          icon: const Icon(
                                            Icons.more_horiz,
                                            size: 20,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                                if (message.voice)
                                  _ServerVoice(
                                    store: widget.store,
                                    id: message.id,
                                    bg: bg,
                                  ),
                                if (message.text.isNotEmpty)
                                  SelectableText(message.text),
                                if (message.taskId != null)
                                  Container(
                                    margin: const EdgeInsets.only(top: 10),
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: Theme.of(context)
                                          .colorScheme
                                          .surface
                                          .withValues(alpha: .75),
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        const Icon(Icons.task_alt, size: 18),
                                        const SizedBox(width: 8),
                                        Flexible(
                                          child: Text(
                                            taskTitle(message.taskId!),
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                const SizedBox(height: 6),
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: Text(
                                    '${message.createdAt.hour.toString().padLeft(2, '0')}:${message.createdAt.minute.toString().padLeft(2, '0')}',
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    );
                  },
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
                          taskTitle(_taskId!),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      IconButton(
                        onPressed: () => setState(() => _taskId = null),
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
                            !HardwareKeyboard.instance.isShiftPressed) {
                          send();
                          return KeyEventResult.handled;
                        }
                        return KeyEventResult.ignored;
                      },
                      child: TextField(
                        controller: _text,
                        enabled: !_sending,
                        minLines: 1,
                        maxLines: 5,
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
                  IconButton.filled(
                    onPressed: _sending ? null : send,
                    tooltip: tr('Изпрати', 'Send'),
                    icon: _sending
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.arrow_upward),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    ),
  );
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
