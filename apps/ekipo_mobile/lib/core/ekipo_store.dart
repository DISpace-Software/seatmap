import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'certificate_viewer.dart';
import 'ekipo_api.dart';
import 'models.dart';
import 'repository.dart';
import 'training.dart';

export 'models.dart';

/// A session-scoped workspace. Only local demos persist through the repository.
class EkipoStore extends ChangeNotifier {
  final EkipoRepository _repository;
  final DateTime Function() _clock;
  EkipoStore({EkipoRepository? repository, DateTime Function()? clock})
    : _repository = repository ?? LocalEkipoRepository(),
      _clock = clock ?? DateTime.now;
  EkipoApi? _api;
  EkipoApi? get api => _api;
  bool get isRemote => api != null;
  String actorName = actor;
  int? actorId;
  String restaurantName = restaurant;
  String role = '';
  Map<String, dynamic>? payroll;
  DateTime? lastSynced;
  bool syncFailed = false;
  bool sessionExpired = false;
  Timer? _poll;
  bool _refreshing = false;
  bool _disposed = false;
  Future<void> connect(EkipoApi client) async {
    if (_disposed || isRemote || _loaded) {
      throw StateError('A session requires a fresh workspace');
    }
    _api = client;
    // Leave, payroll and attachment requests can bypass the workspace queue.
    client.onSessionExpired = _expire;
    await refresh();
    if (_disposed || sessionExpired) throw StateError('Session unavailable');
    _loaded = true;
    setForeground(true, refreshNow: false);
  }

  void _expire() {
    if (_disposed || sessionExpired) return;
    sessionExpired = true;
    api?.close();
    _clearSession();
    notifyListeners();
  }

  void _clearSession() {
    _poll?.cancel();
    _poll = null;
    _loaded = false;
    _active = null;
    _tasks = [];
    _messages = [];
    _shifts = [];
    _sessions = [];
    trainingCourses = [];
    trainingProgress = [];
    payroll = null;
    lastSynced = null;
    actorName = restaurantName = role = '';
    actorId = null;
    unawaited(clearPrivatePreviews());
  }

  void setForeground(bool active, {bool refreshNow = true}) {
    _poll?.cancel();
    _poll = null;
    if (!active || _disposed || api == null || sessionExpired) return;
    if (refreshNow) {
      unawaited(refresh().catchError((Object _) {}));
    }
    _poll = Timer.periodic(const Duration(seconds: 8), (_) {
      refresh().catchError((Object _) {});
    });
  }

  void _serverSnapshot(Map<String, dynamic> j) {
    // Validate the entire response before replacing any visible state.
    final tasks = (j['tasks'] as List)
        .map((v) => WorkTask.fromJson(Map<String, dynamic>.from(v)))
        .toList();
    final messages = (j['messages'] as List)
        .map((v) => TeamMessage.fromJson(Map<String, dynamic>.from(v)))
        .toList();
    final shifts = (j['shifts'] as List)
        .map((v) => WorkShift.fromJson(Map<String, dynamic>.from(v)))
        .toList();
    final sessions = (j['sessions'] as List)
        .map((v) => TimeSession.fromJson(Map<String, dynamic>.from(v)))
        .toList();
    final active = j['activeShiftStartedAt'] == null
        ? null
        : DateTime.parse(j['activeShiftStartedAt']).toLocal();
    final user = j['actor'] as Map<String, dynamic>;
    final name = user['name'] as String,
        id = user['id'] as int,
        userRole = user['role'] as String;
    if (id <= 0 || (actorId != null && id != actorId)) {
      // A server-side role change is valid. Switching employees within an
      // existing authenticated widget tree would mix drafts and private data.
      _expire();
      throw const EkipoApiException(401, 'Session unavailable');
    }
    final restaurant =
        (j['restaurant'] is String ? j['restaurant'] : j['restaurant']['name'])
            as String;
    final pay = j['payroll'] as Map<String, dynamic>?;
    final courses = (j['trainingCourses'] as List? ?? [])
        .map((x) => Map<String, dynamic>.from(x))
        .toList();
    final progress = (j['trainingProgress'] as List? ?? [])
        .map((x) => Map<String, dynamic>.from(x))
        .toList();
    trainingCourses = courses;
    trainingProgress = progress;
    _tasks = tasks;
    _messages = messages;
    _shifts = shifts;
    _sessions = sessions;
    _active = active;
    actorName = name;
    actorId = id;
    role = userRole;
    restaurantName = restaurant;
    payroll = pay;
    lastSynced = DateTime.now();
    syncFailed = false;
    sessionExpired = false;
  }

  /// Reads and writes share one queue: an older poll cannot overwrite a command.
  Future<void> _remote(
    Future<Map<String, dynamic>> Function() action, {
    bool committedOnSuccess = false,
  }) {
    final result = _queue.then((_) async {
      if (_disposed || sessionExpired) throw StateError('Session unavailable');
      try {
        final snapshot = await action();
        if (!_disposed && !sessionExpired) {
          try {
            _serverSnapshot(snapshot);
          } catch (_) {
            if (sessionExpired) rethrow;
            syncFailed = true;
            // HTTP succeeded. Do not offer a retry that would repeat the mutation.
            if (!committedOnSuccess) rethrow;
          }
        }
      } catch (e) {
        if (_disposed || sessionExpired) rethrow;
        // A business rejection is not a network outage.
        if (!committedOnSuccess || e is! EkipoApiException || e.status >= 500) {
          syncFailed = true;
        }
        rethrow;
      } finally {
        if (!_disposed && !sessionExpired) notifyListeners();
      }
    });
    _queue = result.catchError((Object _) {});
    return result;
  }

  Future<void> refresh() async {
    if (api == null || _refreshing || _disposed || sessionExpired) return;
    _refreshing = true;
    try {
      await _remote(() => api!.request('GET', '/api/ekipo/workspace'));
    } finally {
      _refreshing = false;
    }
  }

  Future<void> _command(
    String method,
    String path, [
    Map<String, dynamic>? body,
  ]) => _remote(
    () => api!.request(method, '/api/ekipo$path', body),
    committedOnSuccess: true,
  );

  Future<void> trainingAction(String action, Map<String, dynamic> payload) {
    if (isRemote) {
      final path = action == 'save'
          ? '/training'
          : '/training/${Uri.encodeComponent(payload['courseId'])}/$action';
      return _command('POST', path, payload);
    }
    return _change(() {
      final next = applyTraining(
        trainingCourses,
        trainingProgress,
        action,
        payload,
        actorId ?? 1,
        canManageTraining,
        _id(),
      );
      trainingCourses = (next['courses'] as List)
          .map((x) => Map<String, dynamic>.from(x))
          .toList();
      trainingProgress = (next['progress'] as List)
          .map((x) => Map<String, dynamic>.from(x))
          .toList();
    });
  }

  Future<void> sendVoice(
    Uint8List bytes,
    String filename,
    String mime,
    double seconds,
  ) {
    if (api == null) throw StateError('Voice requires a server connection');
    return _remote(
      () => api!.uploadVoice(bytes, filename, mime, seconds),
      committedOnSuccess: true,
    );
  }

  Future<Uint8List> loadVoice(String id) => api!.voice(id);
  @override
  void dispose() {
    _disposed = true;
    // ServerEntry owns and closes the client, including failed login attempts.
    api?.onSessionExpired = null;
    if (isRemote && !sessionExpired) _clearSession();
    super.dispose();
  }

  static const restaurant = 'Casa di Fratelli';
  static const actor = 'Elena';
  List<Map<String, dynamic>> trainingCourses = [];
  List<Map<String, dynamic>> trainingProgress = [];
  bool get canManageLunch =>
      ['owner', 'developer', 'administrator'].contains(role.toLowerCase());
  bool get canManageTraining =>
      ['owner', 'developer', 'administrator'].contains(role.toLowerCase());
  List<WorkTask> _tasks = [];
  List<TeamMessage> _messages = [];
  List<WorkShift> _shifts = [];
  List<TimeSession> _sessions = [];
  String _language = 'bg';
  DateTime? _active;
  Future<void> _queue = Future.value();
  bool _loaded = false;
  int _sequence = 0;
  List<WorkTask> get tasks => List.unmodifiable(_tasks);
  List<TeamMessage> get messages => List.unmodifiable(_messages);
  List<WorkShift> get shifts => List.unmodifiable(_shifts);
  List<TimeSession> get sessions => List.unmodifiable(_sessions);
  String get language => _language;
  DateTime? get activeShiftStartedAt => _active;
  bool get isOnShift => _active != null;
  double get workedMinutes => _sessions.fold(0.0, (n, s) => n + s.minutes);
  String _id() => '${_clock().microsecondsSinceEpoch}-${_sequence++}';
  Map<String, dynamic> _snapshot() => {
    'trainingCourses': trainingCourses,
    'trainingProgress': trainingProgress,
    'version': 1,
    'tenant': 'casa',
    'language': _language,
    'tasks': _tasks.map((v) => v.toJson()).toList(),
    'messages': _messages.map((v) => v.toJson()).toList(),
    'shifts': _shifts.map((v) => v.toJson()).toList(),
    'sessions': _sessions.map((v) => v.toJson()).toList(),
    'active': _active?.toIso8601String(),
  };
  void _restore(Map<String, dynamic> j) {
    if (j['version'] != 1 ||
        j['tenant'] != 'casa' ||
        !['bg', 'en'].contains(j['language'])) {
      throw const FormatException('Unsupported local snapshot');
    }
    // Parse everything before assignment: a corrupt snapshot never partially loads.
    final tasks = (j['tasks'] as List)
        .map((v) => WorkTask.fromJson(Map<String, dynamic>.from(v as Map)))
        .toList();
    final messages = (j['messages'] as List)
        .map((v) => TeamMessage.fromJson(Map<String, dynamic>.from(v as Map)))
        .toList();
    final shifts = (j['shifts'] as List)
        .map((v) => WorkShift.fromJson(Map<String, dynamic>.from(v as Map)))
        .toList();
    final sessions = (j['sessions'] as List)
        .map((v) => TimeSession.fromJson(Map<String, dynamic>.from(v as Map)))
        .toList();
    final active = j['active'] == null
        ? null
        : DateTime.parse(j['active'] as String);
    final courses = (j['trainingCourses'] as List? ?? demoTrainingCourses())
        .map((x) => Map<String, dynamic>.from(x))
        .toList();
    final progress = (j['trainingProgress'] as List? ?? [])
        .map((x) => Map<String, dynamic>.from(x))
        .toList();
    trainingCourses = courses;
    trainingProgress = progress;
    _tasks = tasks;
    _messages = messages;
    _shifts = shifts;
    _sessions = sessions;
    _active = active;
    _language = j['language'] as String;
  }

  Future<void> load() async {
    if (_disposed || isRemote) throw StateError('Local load unavailable');
    final raw = await _repository.read();
    if (_disposed || isRemote) throw StateError('Local load unavailable');
    if (raw != null) {
      _restore(jsonDecode(raw) as Map<String, dynamic>);
    } else {
      _seed();
    }
    _loaded = true;
    notifyListeners();
  }

  void _seed() {
    trainingCourses = demoTrainingCourses();
    final now = _clock(),
        today = DateTime(_clock().year, _clock().month, _clock().day);
    _tasks = [
      WorkTask(
        id: 'task-1',
        title: 'Подготовка на салона',
        department: 'dining',
        priority: 'high',
        status: 'progress',
        due: today,
      ),
      WorkTask(
        id: 'task-2',
        title: 'Проверка на доставката',
        department: 'kitchen',
        priority: 'urgent',
        status: 'new',
        due: today,
      ),
      WorkTask(
        id: 'task-3',
        title: 'Обновяване на бар менюто',
        department: 'bar',
        priority: 'normal',
        status: 'review',
        due: today.add(const Duration(days: 1)),
      ),
      WorkTask(
        id: 'task-4',
        title: 'Инвентаризация на чашите',
        department: 'bar',
        priority: 'low',
        status: 'done',
        due: today,
      ),
    ];
    _messages = [
      TeamMessage(
        id: 'welcome',
        text: 'Добро утро, екип! Подготовката за вечерната смяна е в задачите.',
        author: 'Martin',
        createdAt: now.subtract(const Duration(minutes: 25)),
        taskId: 'task-1',
      ),
    ];
    _shifts = List.generate(
      5,
      (i) => WorkShift(
        date: today.add(Duration(days: i)),
        start: i.isEven ? '14:00' : '10:00',
        end: i.isEven ? '22:00' : '18:00',
        department: 'dining',
      ),
    );
  }

  /// Serializes local writes and rolls back on persistence failure. The UI only
  /// receives a notification after a successful durable write.
  Future<void> _change(void Function() action) {
    final result = _queue.then((_) async {
      if (!_loaded || isRemote || _disposed) {
        throw StateError('Local write unavailable');
      }
      final before = _snapshot();
      try {
        action();
        await _repository.write(jsonEncode(_snapshot()));
      } catch (_) {
        _restore(before);
        rethrow;
      }
      if (!_disposed) notifyListeners();
    });
    _queue = result.catchError((Object _) {});
    return result;
  }

  Future<void> addTask(
    String title, {
    String department = 'dining',
    String priority = 'normal',
    DateTime? due,
  }) => isRemote
      ? _command('POST', '/tasks', {
          'title': title,
          'department': department,
          'priority': priority,
          'due': (due ?? _clock()).toUtc().toIso8601String(),
        })
      : _change(() {
          final clean = title.trim();
          if (clean.isEmpty || clean.length > 160) {
            throw ArgumentError('Task title must contain 1–160 characters');
          }
          if (!taskPriorities.contains(priority)) {
            throw ArgumentError('Unknown priority');
          }
          _tasks = [
            ..._tasks,
            WorkTask(
              id: _id(),
              title: clean,
              department: department,
              priority: priority,
              status: 'new',
              due: due ?? _clock(),
            ),
          ];
        });
  Future<void> saveTask(WorkTask task, {bool create = false}) => isRemote
      ? _command(
          create ? 'POST' : 'PUT',
          create ? '/tasks' : '/tasks/${task.id}',
          {
            ...(task.toJson()..remove('revision')),
            if (!create && task.revision != null)
              'expectedRevision': task.revision,
            'due': task.due.toUtc().toIso8601String(),
          },
        )
      : _change(() {
          if (task.title.trim().isEmpty ||
              task.title.length > 160 ||
              task.description.length > 4000 ||
              !taskPriorities.contains(task.priority) ||
              !taskStatuses.contains(task.status) ||
              task.attachments.length > 3) {
            throw ArgumentError('Invalid task');
          }
          if (create) {
            _tasks = [..._tasks, task];
          } else {
            if (!_tasks.any((t) => t.id == task.id)) {
              throw StateError('Task not found');
            }
            _tasks = _tasks.map((t) => t.id == task.id ? task : t).toList();
          }
        });

  Future<void> moveTask(String id, String status) => isRemote
      ? _command('PATCH', '/tasks/$id', {
          'status': status,
          'expectedRevision': ?_tasks
              .where((task) => task.id == id)
              .firstOrNull
              ?.revision,
        })
      : _change(() {
          if (!taskStatuses.contains(status) ||
              !_tasks.any((t) => t.id == id)) {
            throw ArgumentError('Invalid task or status');
          }
          _tasks = _tasks
              .map((t) => t.id == id ? t.withStatus(status) : t)
              .toList();
        });
  Future<void> sendMessage(String text, {String? taskId}) => isRemote
      ? _command('POST', '/messages', {'text': text, 'taskId': taskId})
      : _change(() {
          final clean = text.trim();
          if (clean.length > 4000 || (clean.isEmpty && taskId == null)) {
            throw ArgumentError('Message is empty or too long');
          }
          if (taskId != null && !_tasks.any((t) => t.id == taskId)) {
            throw ArgumentError('Task does not exist');
          }
          _messages = [
            ..._messages,
            TeamMessage(
              id: _id(),
              text: clean,
              author: actorName,
              authorId: actorId,
              createdAt: _clock(),
              taskId: taskId,
            ),
          ];
        });
  bool owns(TeamMessage message) => message.authorId != null
      ? message.authorId == actorId
      : !isRemote && message.author == actorName;

  Future<void> deleteMessage(String id) => isRemote
      ? _command('DELETE', '/messages/$id')
      : _change(() {
          final message = _messages.where((m) => m.id == id).firstOrNull;
          if (message == null || !owns(message)) {
            throw StateError('Only your own messages can be deleted');
          }
          _messages = _messages.where((m) => m.id != id).toList();
        });
  Future<void> startShift() => isRemote
      ? _command('POST', '/time/start')
      : _change(() {
          if (_active != null) throw StateError('A shift is already running');
          _active = _clock();
        });
  Future<void> stopShift() => isRemote
      ? _command('POST', '/time/stop')
      : _change(() {
          final start = _active, end = _clock();
          if (start == null || end.isBefore(start)) {
            throw StateError('Invalid shift time');
          }
          _sessions = [..._sessions, TimeSession(start: start, end: end)];
          _active = null;
        });
  Future<void> setLanguage(String value) => isRemote
      ? Future.sync(() {
          if (_disposed || sessionExpired) {
            throw StateError('Session unavailable');
          }
          if (!['bg', 'en'].contains(value)) {
            throw ArgumentError('Unsupported language');
          }
          _language = value;
          notifyListeners();
        })
      : _change(() {
          if (!['bg', 'en'].contains(value)) {
            throw ArgumentError('Unsupported language');
          }
          _language = value;
        });
}
