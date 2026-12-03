import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/features/task_editor.dart';
import 'package:ekipo_mobile/features/demo_entry.dart';

import 'core_test.dart' show MemoryRepository;

void main() {
  test(
    'Task details and attachments survive persistence and stage changes',
    () async {
      final repo = MemoryRepository();
      final s = EkipoStore(repository: repo);
      await s.load();
      final task = WorkTask(
        id: 'rich',
        title: 'Delivery',
        description: 'Check temperature',
        department: 'kitchen',
        priority: 'urgent',
        status: 'new',
        due: DateTime(2026, 12, 4, 16, 30),
        assigneeId: 102,
        attachments: [
          {
            'name': 'spec.pdf',
            'mime': 'application/pdf',
            'size': 5,
            'base64': 'JVBERi0=',
          },
        ],
      );
      await s.saveTask(task, create: true);
      await s.moveTask('rich', 'progress');
      final reloaded = EkipoStore(repository: repo);
      await reloaded.load();
      final read = reloaded.tasks.singleWhere((t) => t.id == 'rich');
      expect(read.description, 'Check temperature');
      expect(read.assigneeId, 102);
      expect(read.attachments.single['base64'], 'JVBERi0=');
      expect(read.status, 'progress');
      expect(read.due.minute, 30);
      repo.fail = true;
      await expectLater(s.saveTask(task.withStatus('done')), throwsStateError);
      expect(s.tasks.singleWhere((t) => t.id == 'rich').status, 'progress');
      s.dispose();
      reloaded.dispose();
    },
  );
  testWidgets('Mobile task form saves description and opens existing task', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final s = await createDemoProfile(demoProfiles.first);
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (c) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.push(
                c,
                MaterialPageRoute<void>(builder: (_) => TaskEditor(store: s)),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(0), 'Test task');
    await tester.enterText(
      find.byType(TextFormField).at(1),
      'Detailed instructions',
    );
    await tester.tap(find.text('Създай задача'));
    await tester.pumpAndSettle();
    expect(s.tasks.last.description, 'Detailed instructions');
    expect(find.text('Open'), findsOneWidget);
    await tester.pumpWidget(
      MaterialApp(
        home: TaskEditor(store: s, task: s.tasks.last),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Detailed instructions'), findsOneWidget);
    expect(tester.takeException(), isNull);
    s.dispose();
  });
}
