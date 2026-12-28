/// Domain values intentionally do not depend on widgets or persistence plugins.
const taskPriorities = ['urgent', 'high', 'normal', 'low'];
const taskStatuses = ['new', 'progress', 'blocked', 'review', 'done'];

class WorkTask {
  final String id, title, department, priority, status;
  final DateTime due;
  final String description;
  final int? assigneeId;
  // Older EKIPO APIs do not expose a server revision.
  final int? revision;
  final List<Map<String, dynamic>> attachments;
  const WorkTask({
    required this.id,
    required this.title,
    required this.department,
    required this.priority,
    required this.status,
    required this.due,
    this.description = '',
    this.assigneeId,
    this.revision,
    this.attachments = const [],
  });
  WorkTask withStatus(String value) => WorkTask(
    id: id,
    title: title,
    department: department,
    priority: priority,
    status: value,
    due: due,
    description: description,
    assigneeId: assigneeId,
    revision: revision,
    attachments: attachments,
  );
  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'department': department,
    'priority': priority,
    'status': status,
    'due': due.toIso8601String(),
    'description': description,
    'assigneeId': assigneeId,
    if (revision != null) 'revision': revision,
    'attachments': attachments,
  };
  factory WorkTask.fromJson(Map<String, dynamic> j) {
    if (!taskPriorities.contains(j['priority']) ||
        !taskStatuses.contains(j['status'])) {
      throw const FormatException('Unknown task state');
    }
    return WorkTask(
      id: j['id'] as String,
      title: j['title'] as String,
      department: j['department'] as String,
      priority: j['priority'] as String,
      status: j['status'] as String,
      due: DateTime.parse(j['due'] as String).toLocal(),
      description: j['description'] as String? ?? '',
      assigneeId: j['assigneeId'] as int?,
      revision: j['revision'] as int?,
      attachments: (j['attachments'] as List? ?? [])
          .map((x) => Map<String, dynamic>.from(x))
          .toList(),
    );
  }
}

class TeamMessage {
  final String id, text, author;
  final DateTime createdAt;
  final String? taskId;
  final int? authorId;
  final bool voice;
  final String? mimeType;
  final int? durationSeconds;
  const TeamMessage({
    required this.id,
    required this.text,
    required this.author,
    required this.createdAt,
    this.taskId,
    this.authorId,
    this.voice = false,
    this.mimeType,
    this.durationSeconds,
  });
  Map<String, dynamic> toJson() => {
    'id': id,
    'text': text,
    'author': author,
    'createdAt': createdAt.toIso8601String(),
    'taskId': taskId,
    'authorId': authorId,
    'voice': voice,
    'mimeType': mimeType,
    'durationSeconds': durationSeconds,
  };
  factory TeamMessage.fromJson(Map<String, dynamic> j) => TeamMessage(
    id: j['id'] as String,
    text: j['text'] as String,
    author: j['author'] as String,
    createdAt: DateTime.parse(j['createdAt'] as String).toLocal(),
    taskId: j['taskId'] as String?,
    authorId: j['authorId'] as int?,
    voice: j['voice'] == true,
    mimeType: j['mimeType'] as String?,
    durationSeconds: j['durationSeconds'] as int?,
  );
}

class WorkShift {
  final DateTime date;
  final String start, end, department;
  const WorkShift({
    required this.date,
    required this.start,
    required this.end,
    required this.department,
  });
  Map<String, dynamic> toJson() => {
    'date': date.toIso8601String(),
    'start': start,
    'end': end,
    'department': department,
  };
  factory WorkShift.fromJson(Map<String, dynamic> j) => WorkShift(
    date: DateTime.parse(j['date'] as String),
    start: j['start'] as String,
    end: j['end'] as String,
    department: j['department'] as String,
  );
}

class TimeSession {
  final DateTime start, end;
  const TimeSession({required this.start, required this.end});
  double get minutes => end.difference(start).inSeconds / 60;
  Map<String, dynamic> toJson() => {
    'start': start.toIso8601String(),
    'end': end.toIso8601String(),
  };
  factory TimeSession.fromJson(Map<String, dynamic> j) {
    final start = DateTime.parse(j['start'] as String),
        end = DateTime.parse(j['end'] as String);
    if (end.isBefore(start)) throw const FormatException('Invalid session');
    return TimeSession(start: start, end: end);
  }
}
