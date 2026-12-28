import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:record/record.dart';
import 'package:cross_file/cross_file.dart';
import 'package:path_provider/path_provider.dart';

import '../core/voice_draft.dart';
import '../core/voice_cleanup.dart';

/// Recording is deliberate: opening the sheet never requests microphone access.
class VoiceRecorderButton extends StatelessWidget {
  const VoiceRecorderButton({
    super.key,
    required this.bg,
    required this.onSend,
    this.enabled = true,
  });
  final bool bg;
  final bool enabled;
  final Future<void> Function(VoiceDraft) onSend;
  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: bg ? 'Гласово съобщение' : 'Voice message',
    icon: const Icon(Icons.mic_none_rounded),
    onPressed: !enabled
        ? null
        : () => showModalBottomSheet<void>(
            context: context,
            isDismissible: false,
            enableDrag: false,
            showDragHandle: false,
            builder: (_) => _RecorderSheet(bg: bg, onSend: onSend),
          ),
  );
}

class _RecorderSheet extends StatefulWidget {
  const _RecorderSheet({required this.bg, required this.onSend});
  final bool bg;
  final Future<void> Function(VoiceDraft) onSend;
  @override
  State<_RecorderSheet> createState() => _RecorderSheetState();
}

class _RecorderSheetState extends State<_RecorderSheet>
    with WidgetsBindingObserver {
  final _recorder = AudioRecorder();
  final _watch = Stopwatch();
  Timer? _timer;
  VoiceDraft? _draft;
  bool _recording = false;
  bool _busy = false;
  String? _error;
  String tr(String bg, String en) => widget.bg ? bg : en;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Never leave an invisible recording running in the background.
    if (state == AppLifecycleState.paused && _recording && !_busy) {
      unawaited(_stop());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    unawaited(_recorder.dispose());
    super.dispose();
  }

  Future<void> _start() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (!await _recorder.hasPermission()) {
        throw StateError('permission');
      }
      final path = kIsWeb
          ? 'voice.webm'
          : '${(await getTemporaryDirectory()).path}/ekipo-${DateTime.now().microsecondsSinceEpoch}.m4a';
      await _recorder.start(
        RecordConfig(
          encoder: kIsWeb ? AudioEncoder.opus : AudioEncoder.aacLc,
          bitRate: 64000,
          sampleRate: 24000,
          numChannels: 1,
        ),
        path: path,
      );
      _watch.reset();
      _watch.start();
      if (!mounted) {
        await _recorder.cancel();
        return;
      }
      setState(() {
        _recording = true;
        _draft = null;
      });
      _timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) {
          return;
        }
        setState(() {});
        if (_watch.elapsed >= VoiceDraft.maxDuration && !_busy) {
          unawaited(_stop());
        }
      });
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = tr(
            'Микрофонът не е достъпен. Проверете разрешението в настройките.',
            'Microphone unavailable. Check microphone permission in Settings.',
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  Future<void> _stop() async {
    if (_busy || !_recording) {
      return;
    }
    setState(() => _busy = true);
    _timer?.cancel();
    _watch.stop();
    try {
      final path = await _recorder.stop();
      if (path == null) {
        throw StateError('No recording');
      }
      final bytes = await XFile(path).readAsBytes();
      await deleteVoiceTemporaryFile(path);
      final duration = _watch.elapsed > VoiceDraft.maxDuration
          ? VoiceDraft.maxDuration
          : _watch.elapsed;
      VoiceDraft.validate(bytes, duration);
      if (mounted) {
        setState(
          () => _draft = VoiceDraft(
            bytes: bytes,
            mimeType: kIsWeb ? 'audio/webm' : 'audio/mp4',
            duration: duration,
            filename: kIsWeb ? 'voice.webm' : 'voice.m4a',
          ),
        );
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = tr(
            'Записът не е запазен. Опитайте отново.',
            'Recording could not be saved. Try again.',
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _recording = false;
          _busy = false;
        });
      }
    }
  }

  Future<void> _send() async {
    if (_draft == null || _busy) {
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.onSend(_draft!);
      if (mounted) {
        Navigator.pop(context);
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = tr(
            'Не е изпратено. Записът е запазен тук — опитайте отново.',
            'Not sent. Your recording is retained here — try again.',
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_busy && !_recording,
    child: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              tr('Гласово съобщение', 'Voice message'),
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 16),
            Text(
              '${_watch.elapsed.inMinutes}:${(_watch.elapsed.inSeconds % 60).toString().padLeft(2, '0')} / 1:00',
              style: Theme.of(context).textTheme.headlineMedium,
            ),
            if (_draft != null)
              VoiceMessagePlayer(bytes: _draft!.bytes, bg: widget.bg),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.all(12),
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                TextButton(
                  onPressed: _busy
                      ? null
                      : () async {
                          await _recorder.cancel();
                          if (context.mounted) {
                            Navigator.pop(context);
                          }
                        },
                  child: Text(tr('Отказ', 'Cancel')),
                ),
                if (_draft == null)
                  FilledButton.icon(
                    onPressed: _busy ? null : (_recording ? _stop : _start),
                    icon: Icon(_recording ? Icons.stop : Icons.mic),
                    label: Text(
                      _recording ? tr('Спри', 'Stop') : tr('Запиши', 'Record'),
                    ),
                  ),
                if (_draft != null)
                  FilledButton.icon(
                    onPressed: _busy ? null : _send,
                    icon: _busy
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.send),
                    label: Text(tr('Изпрати', 'Send')),
                  ),
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

/// Accepts downloaded bytes, so protected media never needs a public URL.
class VoiceMessagePlayer extends StatefulWidget {
  const VoiceMessagePlayer({super.key, required this.bytes, required this.bg});
  final Uint8List bytes;
  final bool bg;
  @override
  State<VoiceMessagePlayer> createState() => _VoiceMessagePlayerState();
}

class _VoiceMessagePlayerState extends State<VoiceMessagePlayer> {
  final _player = AudioPlayer();
  StreamSubscription<PlayerState>? _subscription;
  bool _playing = false;
  bool _failed = false;
  bool _loaded = false;
  @override
  void initState() {
    super.initState();
    _subscription = _player.onPlayerStateChanged.listen((state) {
      if (mounted) {
        setState(() => _playing = state == PlayerState.playing);
      }
    });
  }

  @override
  void dispose() {
    unawaited(_subscription?.cancel());
    unawaited(_player.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      IconButton(
        tooltip: _playing
            ? (widget.bg ? 'Пауза' : 'Pause')
            : (widget.bg ? 'Пусни' : 'Play'),
        icon: Icon(
          _playing ? Icons.pause_circle_filled : Icons.play_circle_fill,
        ),
        onPressed: () async {
          try {
            if (_playing) {
              await _player.pause();
            } else {
              if (_loaded && _player.state == PlayerState.paused) {
                await _player.resume();
              } else {
                await _player.play(BytesSource(widget.bytes));
                _loaded = true;
              }
            }
            if (mounted) {
              setState(() => _failed = false);
            }
          } catch (_) {
            if (mounted) {
              setState(() => _failed = true);
            }
          }
        },
      ),
      Flexible(
        child: Text(
          _failed
              ? (widget.bg ? 'Неуспешно възпроизвеждане' : 'Playback failed')
              : (widget.bg ? 'Гласово съобщение' : 'Voice message'),
        ),
      ),
    ],
  );
}
