import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/features/chat_screen.dart';
import 'package:ekipo_mobile/features/task_editor.dart';
import 'package:ekipo_mobile/features/tasks_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/ui/ekipo_theme.dart';
import 'package:material_ui/material_ui.dart';

import 'core_test.dart' show MemoryRepository;

void main() {
  late MemoryRepository repo;
  late EkipoStore store;
  Future<void> initStore() async {
    repo = MemoryRepository();
    store = EkipoStore(repository: repo);
    await store.load();
    store.actorId = 101;
    addTearDown(store.dispose);
  }

  Future<void> showScreen(
    WidgetTester tester,
    Widget screen, {
    bool compact = false,
  }) async {
    tester.view.physicalSize = compact
        ? const Size(320, 568)
        : const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = compact ? 1.5 : 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetViewInsets);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(
      MaterialApp(
        theme: compact ? darkTheme : lightTheme,
        home: Scaffold(body: screen),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets(
    'personal task queue excludes completed tasks and reflects stage changes',
    (tester) async {
      await initStore();
      for (final stage in ['done', 'review']) {
        await store.saveTask(
          WorkTask(
            id: stage,
            title: 'Kitchen $stage',
            department: 'kitchen',
            status: stage,
            priority: 'high',
            due: DateTime.now().add(const Duration(days: 1)),
            assigneeId: 101,
          ),
          create: true,
        );
      }
      await showScreen(tester, TasksScreen(store: store));
      await tester.tap(find.text('Мои активни  1'));
      await tester.pumpAndSettle();
      expect(find.text('Kitchen review'), findsOneWidget);
      expect(find.text('Kitchen done'), findsNothing);
      await tester.tap(find.byTooltip('Промени етапа'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Готово').last);
      await tester.pumpAndSettle();
      expect(store.tasks.last.status, 'done');
      expect(find.text('Мои активни  0'), findsOneWidget);
      await tester.tap(find.text('Покажи всички'));
      await tester.pumpAndSettle();
      expect(find.text('Всички · 6'), findsOneWidget);
    },
  );

  testWidgets(
    'empty search resets, compact priority sort keeps source order untouched',
    (tester) async {
      await initStore();
      final ids = store.tasks.map((t) => t.id).toList();
      await showScreen(tester, TasksScreen(store: store), compact: true);
      await tester.enterText(find.byType(TextField), 'wildcard');
      await tester.pumpAndSettle();
      expect(find.text('Покажи всички'), findsOneWidget);
      await tester.ensureVisible(find.text('Покажи всички'));
      await tester.tap(find.text('Покажи всички'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Сортиране'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('По приоритет'));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byType(Card).first,
          matching: find.text(store.tasks[1].title),
        ),
        findsOneWidget,
      );
      expect(store.tasks.map((t) => t.id), ids);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('task editor does not lose another employee’s details on save', (
    tester,
  ) async {
    await initStore();
    final original = store.tasks.first;
    await showScreen(tester, TaskEditor(store: store, task: original));
    await tester.enterText(find.byType(TextFormField).first, 'My draft');
    await store.saveTask(
      WorkTask(
        id: original.id,
        title: 'New details',
        department: original.department,
        status: original.status,
        due: original.due,
        priority: original.priority,
      ),
    );
    await tester.tap(find.text('Запази промените'));
    await tester.pumpAndSettle();
    expect(store.tasks.first.title, 'New details');
    expect(find.text('My draft'), findsOneWidget);
    expect(find.textContaining('променена от колега'), findsOneWidget);
  });

  testWidgets('chat search links a task once, direct navigation opens editor', (
    tester,
  ) async {
    await initStore();
    await showScreen(tester, ChatScreen(store: store));
    await tester.tap(find.byTooltip('Прикачи задача'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Доставка');
    await tester.pumpAndSettle();
    final selected = store.tasks[1];
    await tester.tap(find.text(selected.title));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Изпрати'));
    await tester.tap(find.byTooltip('Изпрати'));
    await tester.pumpAndSettle();
    expect(store.messages.length, 2);
    expect(store.messages.last.taskId, selected.id);
    await tester.tap(find.text(selected.title));
    await tester.pumpAndSettle();
    expect(find.byType(TaskEditor), findsOneWidget);
    expect(find.text(selected.title), findsOneWidget);
  });

  testWidgets(
    'compact chat retains text and attached task when sending fails',
    (tester) async {
      await initStore();
      final draft = ChatDraft()..attach(store.tasks.last.id);
      addTearDown(draft.dispose);
      await showScreen(
        tester,
        ChatScreen(store: store, draft: draft),
        compact: true,
      );
      await tester.enterText(find.byType(TextField), 'Днес\nУтре\nПетък');
      tester.view.viewInsets = const FakeViewPadding(bottom: 328);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      repo.fail = true;
      await tester.tap(find.byTooltip('Изпрати'));
      await tester.pumpAndSettle();
      expect(store.messages.length, 1);
      expect(draft.taskId, store.tasks.last.id);
      expect(draft.text.text, contains('Утре'));
      expect(draft.sending, isFalse);
    },
  );

  testWidgets('a shortcut creates exactly one task on a compact dark screen', (
    tester,
  ) async {
    await initStore();
    await store.setLanguage('en');
    await showScreen(tester, TasksScreen(store: store), compact: true);
    await tester.tap(find.byTooltip('New task'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'Open bar');
    await tester.scrollUntilVisible(
      find.text('Tomorrow'),
      220,
      scrollable: find
          .descendant(
            of: find.byType(ListView),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.ensureVisible(find.text('Tomorrow'));
    await tester.pumpAndSettle();
    final now = DateTime.now();
    await tester.tap(find.text('Tomorrow'));
    await tester.pumpAndSettle();
    // Fire both submissions in the same frame, before the disabled state
    // can rebuild the button or the route begins its reverse transition.
    final submit = tester
        .widget<FilledButton>(
          find.ancestor(
            of: find.text('Create task'),
            matching: find.byWidgetPredicate((w) => w is FilledButton),
          ),
        )
        .onPressed!;
    submit();
    submit();
    await tester.pumpAndSettle();
    expect(store.tasks.where((t) => t.title == 'Open bar'), hasLength(1));
    expect(
      DateUtils.isSameDay(
        store.tasks.last.due,
        DateTime(now.year, now.month, now.day + 1),
      ),
      isTrue,
    );
    expect(tester.takeException(), isNull);
  });
}
