import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/core/training.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/features/training_screen.dart';
import 'package:material_ui/material_ui.dart';

import 'core_test.dart' show MemoryRepository;

void main() {
  test('stages are sequential, reviews require a different manager, updates invalidate completion', () {
    final courses = demoTrainingCourses(),
        c = courses.first,
        base = {'courseId': c['id'], 'revision': 1};
    expect(
      () => applyTraining(
        courses,
        [],
        'complete',
        {...base, 'stepId': c['steps'][1]['id']},
        2,
        false,
        'id',
      ),
      throwsStateError,
    );
    Map<String, dynamic> state = {
      'courses': courses,
      'progress': <Map<String, dynamic>>[],
    };
    for (final step in c['steps']) {
      state = applyTraining(
        List<Map<String, dynamic>>.from(state['courses'] as List),
        List<Map<String, dynamic>>.from(state['progress'] as List),
        'complete',
        {...base, 'stepId': step['id']},
        2,
        false,
        'id',
      );
    }
    final ps = List<Map<String, dynamic>>.from(state['progress'] as List);
    expect(ps.first['status'], 'review');
    expect(
      () => applyTraining(
        courses,
        ps,
        'review',
        {...base, 'userId': 2, 'decision': 'approved'},
        2,
        true,
        'id',
      ),
      throwsStateError,
    );
    final approved = applyTraining(
      courses,
      ps,
      'review',
      {...base, 'userId': 2, 'decision': 'approved'},
      1,
      true,
      'id',
    );
    expect(approved['progress'][0]['status'], 'approved');
    final updated = applyTraining(courses, ps, 'save', c, 1, true, 'new');
    expect(updated['courses'][0]['revision'], 2);
    expect(
      () => applyTraining(
        List<Map<String, dynamic>>.from(updated['courses']),
        ps,
        'complete',
        {...base, 'stepId': c['steps'][0]['id']},
        2,
        false,
        'id',
      ),
      throwsStateError,
    );
  });
  test('failed persistence rolls back training completion', () async {
    final repo = MemoryRepository();
    final s = EkipoStore(repository: repo);
    await s.load();
    s.actorId = 2;
    final c = s.trainingCourses.first;
    repo.fail = true;
    await expectLater(
      s.trainingAction('complete', {
        'courseId': c['id'],
        'revision': 1,
        'stepId': c['steps'][0]['id'],
      }),
      throwsA(anything),
    );
    expect(s.trainingProgress, isEmpty);
    s.dispose();
  });
  testWidgets(
    'phone opens training and completes first stage without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final store = EkipoStore(repository: MemoryRepository());
      await store.load();
      store.actorId = 2;
      store.role = 'Waiter';
      await tester.pumpWidget(MaterialApp(home: TrainingScreen(store: store)));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Готвач'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Прегледах и изпълних етапа').first);
      await tester.tap(find.text('Прегледах и изпълних етапа').first);
      await tester.pumpAndSettle();
      expect(store.trainingProgress.first['completedStepIds'], hasLength(1));
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      store.dispose();
    },
  );
}
