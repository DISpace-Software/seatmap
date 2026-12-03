import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/core/repository.dart';

class MemoryRepository implements EkipoRepository {
  String? value;
  bool fail = false;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String value) async {
    if (fail) throw StateError('Disk full');
    this.value = value;
  }
}

void main() {
  late MemoryRepository repo;
  late EkipoStore store;
  late DateTime now;
  setUp(() async {
    repo = MemoryRepository();
    now = DateTime.utc(2026, 12, 3, 10);
    store = EkipoStore(repository: repo, clock: () => now);
    await store.load();
  });
  test('task creation, movement and persistence survive restart', () async {
    await store.addTask(' Test ', priority: 'urgent');
    final id = store.tasks.last.id;
    await store.moveTask(id, 'done');
    await store.setLanguage('en');
    final other = EkipoStore(repository: repo);
    await other.load();
    expect(other.tasks.last.title, 'Test');
    expect(other.tasks.last.status, 'done');
    expect(other.language, 'en');
  });
  test('invalid task states never mutate data', () async {
    final count = store.tasks.length;
    await expectLater(store.addTask(' '), throwsArgumentError);
    await expectLater(
      store.addTask('Test', priority: 'invalid'),
      throwsArgumentError,
    );
    await expectLater(store.moveTask('task-1', 'invalid'), throwsArgumentError);
    expect(store.tasks.length, count);
    expect(store.tasks.first.status, 'progress');
  });
  test('chat validates links and ownership', () async {
    await expectLater(
      store.sendMessage('test', taskId: 'missing'),
      throwsArgumentError,
    );
    await expectLater(store.deleteMessage('welcome'), throwsStateError);
    await store.sendMessage('', taskId: 'task-1');
    final message = store.messages.last;
    expect(message.taskId, 'task-1');
    await store.deleteMessage(message.id);
    expect(store.messages.length, 1);
  });
  test(
    'timekeeping prevents overlapping shifts and counts elapsed minutes',
    () async {
      await store.startShift();
      await expectLater(store.startShift(), throwsStateError);
      now = now.add(const Duration(hours: 2, minutes: 30));
      await store.stopShift();
      expect(store.workedMinutes, 150);
      expect(store.isOnShift, false);
      await expectLater(store.stopShift(), throwsStateError);
    },
  );
  test('persistence failure rolls back and queue recovers', () async {
    repo.fail = true;
    await expectLater(store.addTask('Lost'), throwsStateError);
    expect(store.tasks.any((t) => t.title == 'Lost'), false);
    repo.fail = false;
    await store.addTask('Saved');
    expect(store.tasks.last.title, 'Saved');
  });
  test('concurrent commands preserve all writes and unique IDs', () async {
    await Future.wait([
      store.addTask('A'),
      store.addTask('B'),
      store.sendMessage('Hi'),
    ]);
    expect(store.tasks.length, 6);
    expect(store.tasks.map((t) => t.id).toSet().length, 6);
    expect(store.messages.last.text, 'Hi');
  });
  test('corrupt persisted data is surfaced and not overwritten', () async {
    repo.value = '{broken';
    final other = EkipoStore(repository: repo);
    await expectLater(other.load(), throwsFormatException);
    expect(repo.value, '{broken');
  });
  test('collections cannot be mutated outside application commands', () {
    expect(() => store.tasks.clear(), throwsUnsupportedError);
  });
}
