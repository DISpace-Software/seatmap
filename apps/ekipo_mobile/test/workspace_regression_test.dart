import 'dart:convert';

import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/features/demo_entry.dart';
import 'package:ekipo_mobile/features/leave_screen.dart';
import 'package:ekipo_mobile/features/payroll_screen.dart';
import 'package:ekipo_mobile/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'remote_api_test.dart' show snapshot;

http.Response json(Map body) => http.Response(
  jsonEncode(body),
  200,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

Future<EkipoStore> connected(MockClientHandler handler) async {
  final api = EkipoApi(
    'https://api.example.test',
    'test',
    client: MockClient(handler),
  );
  final store = EkipoStore();
  addTearDown(() {
    store.dispose();
    api.close();
  });
  await store.connect(api);
  return store;
}

void smallPhone(WidgetTester tester) {
  tester.view.physicalSize = const Size(320, 568);
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = 1.5;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetViewInsets);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
}

void main() {
  testWidgets('a role change hides payroll and any open rate editor', (
    tester,
  ) async {
    var role = 'Owner';
    final store = await connected((req) async {
      if (req.url.path.endsWith('/payroll')) {
        return json({
          'items': [
            {
              'id': 2,
              'name': 'Confidential',
              'hourlyRate': 15.00,
              'estimatedGross': 120,
              'hoursWorked': 8,
            },
          ],
        });
      }
      return json({
        ...snapshot('A'),
        'actor': {'id': 1, 'name': 'A', 'role': role},
      });
    });
    await tester.pumpWidget(MaterialApp(home: PayrollScreen(store: store)));
    await tester.pumpAndSettle();
    expect(find.text('Confidential'), findsOneWidget);
    await tester.ensureVisible(find.byIcon(Icons.edit_outlined));
    await tester.tap(find.byIcon(Icons.edit_outlined));
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsOneWidget);
    role = 'Waiter';
    await store.refresh();
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsNothing);
    expect(find.text('Confidential', skipOffstage: false), findsNothing);
    expect(find.text('Достъпът е променен'), findsOneWidget);
  });

  test('a rejected shift is not shown as a network outage', () async {
    final store = await connected(
      (r) async => r.method == 'POST'
          ? http.Response('{}', 409)
          : json(snapshot('Employee')),
    );
    await expectLater(store.startShift(), throwsA(isA<EkipoApiException>()));
    expect(store.syncFailed, isFalse);
    expect(store.isOnShift, isFalse);
  });

  test(
    'a broken progress list cannot replace the last valid courses',
    () async {
      var broken = false;
      final store = await connected(
        (_) async => json({
          ...snapshot('Employee'),
          'trainingCourses': [
            {'id': broken ? 'later' : 'first'},
          ],
          'trainingProgress': broken ? [false] : [],
        }),
      );
      broken = true;
      await expectLater(store.refresh(), throwsA(anything));
      expect(store.trainingCourses.single['id'], 'first');
      expect(store.syncFailed, isTrue);
    },
  );

  test(
    'demo uses actual author id and supports deleting only own messages',
    () async {
      final store = await createDemoProfile(demoProfiles.first);
      addTearDown(store.dispose);
      final old = store.messages.last;
      expect(store.owns(old), isFalse);
      await store.sendMessage('test');
      final mine = store.messages.last;
      expect(store.owns(mine), isTrue);
      expect(mine.authorId, store.actorId);
      await store.deleteMessage(mine.id);
      expect(store.messages.last.id, old.id);
    },
  );

  testWidgets('no hidden leave requests and rapid taps only start one shift', (
    tester,
  ) async {
    var starts = 0;
    var leave = 0;
    final store = await connected((req) async {
      if (req.url.path.endsWith('/leave')) {
        leave++;
        return http.Response('', 503);
      }
      if (req.url.path.endsWith('/time/start')) starts++;
      return json({
        ...snapshot('Test'),
        if (starts > 0) 'activeShiftStartedAt': '2026-12-18T13:00:00Z',
      });
    });
    await tester.pumpWidget(EkipoApp(store: store));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Започни смяна'));
    await tester.tap(find.text('Започни смяна'));
    await tester.pumpAndSettle();
    expect(starts, 1);
    expect(leave, 0);
    expect(find.textContaining('На смяна от'), findsOneWidget);
    await tester.tap(find.text('График'));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(CalendarDatePicker), const Offset(0, -390));
    await tester.pumpAndSettle();
    expect(leave, 1);
    expect(find.textContaining('Отсъствията не се заредиха'), findsOneWidget);
    await store.refresh();
    await tester.pumpAndSettle();
    expect(leave, 1);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a failed year switch cannot display the prior balance', (
    tester,
  ) async {
    final store = await connected((req) async {
      if (!req.url.path.endsWith('/leave')) return json(snapshot('Employee'));
      if (req.url.queryParameters['year'] == '2027') {
        return http.Response('', 503);
      }
      return json({
        'mine': {
          'requests': [],
          'paidUsed': 1,
          'unpaidUsed': 0,
          'policy': {'paid': 20, 'unpaid': 60},
        },
      });
    });
    await tester.pumpWidget(
      MaterialApp(
        home: LeaveScreen(store: store, initialDate: DateTime(2026)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('19 / 20'), findsOneWidget);
    await tester.tap(find.byTooltip('Следваща година'));
    await tester.pumpAndSettle();
    expect(find.textContaining('19 / 20'), findsNothing);
    expect(find.textContaining('Неуспешно зареждане'), findsOneWidget);
    await tester.tap(find.byTooltip('Предишна година'));
    await tester.pumpAndSettle();
    expect(find.textContaining('19 / 20'), findsOneWidget);
    expect(find.textContaining('Неуспешно зареждане'), findsNothing);
  });

  testWidgets('compact chat retains its draft and supports a tall keyboard', (
    tester,
  ) async {
    smallPhone(tester);
    final store = await createDemoProfile(demoProfiles.first);
    addTearDown(store.dispose);
    await tester.pumpWidget(EkipoApp(store: store, onLogout: () {}));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Чат').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Днес\nУтре\nПетък');
    tester.view.viewInsets = const FakeViewPadding(bottom: 328);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    tester.view.resetViewInsets();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Задачи').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Чат').last);
    await tester.pumpAndSettle();
    expect(
      tester.widget<TextField>(find.byType(TextField)).controller!.text,
      contains('Утре'),
    );
    await tester.tap(find.byTooltip('Изпрати'));
    await tester.pumpAndSettle();
    expect(find.text('Вие'), findsOneWidget);
    expect(
      tester.widget<TextField>(find.byType(TextField)).controller!.text,
      isEmpty,
    );
  });
}
