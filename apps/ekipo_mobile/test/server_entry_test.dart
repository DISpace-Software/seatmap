import 'dart:convert';

import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/features/server_entry.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _origin = 'https://test.invalid';
const _tenant = 'casa-di-fratelli';
const _key = 'ekipo.session.$_origin.$_tenant';

Future<void> showLogin(
  WidgetTester t,
  MockClientHandler handle, {
  String? token,
}) async {
  FlutterSecureStorage.setMockInitialValues({_key: ?token});
  await t.pumpWidget(
    ServerEntry(
      url: _origin,
      tenant: _tenant,
      createApi: () => EkipoApi(_origin, _tenant, client: MockClient(handle)),
      workspace: (store, logout) => MaterialApp(
        home: Scaffold(
          body: TextButton(
            onPressed: logout,
            child: Text('Logout ${store.actorName}'),
          ),
        ),
      ),
    ),
  );
  await t.pumpAndSettle();
}

Future<void> login(WidgetTester t) async {
  final fields = find.byType(TextFormField);
  await t.enterText(fields.first, ' worker@ekipo.test ');
  await t.enterText(fields.last, 'synthetic');
  await t.ensureVisible(find.byWidgetPredicate((w) => w is FilledButton));
  await t.tap(find.byWidgetPredicate((w) => w is FilledButton));
  await t.pumpAndSettle();
}

void main() {
  testWidgets(
    'a worker logs in without inherited credentials and signs out through EKIPO',
    (t) async {
      final sequence = <String>[];
      await showLogin(t, (r) async {
        final path = r.url.path;
        sequence.add(path);
        if (path == '/api/admin/login') {
          expect(r.headers['Authorization'], isNull);
          expect(jsonDecode(r.body)['email'], 'worker@ekipo.test');
          return http.Response('{"token":"new"}', 200);
        }
        if (r.headers['Authorization'] == 'Bearer old') {
          return http.Response('{}', 503);
        }
        expect(r.headers['Authorization'], 'Bearer new');
        if (path == '/api/ekipo/logout') return http.Response('', 204);
        return http.Response(
          jsonEncode({
            'tasks': [],
            'messages': [],
            'shifts': [],
            'sessions': [],
            'activeShiftStartedAt': null,
            'actor': {'id': 11, 'name': 'Worker', 'role': 'Waiter'},
            'restaurant': 'Test',
            'payroll': null,
          }),
          200,
        );
      }, token: 'old');
      expect(find.text('Възстанови сесията'), findsOneWidget);
      await login(t);
      expect(await const FlutterSecureStorage().read(key: _key), 'new');
      await t.tap(find.text('Logout Worker'));
      await t.pumpAndSettle();
      expect(await const FlutterSecureStorage().read(key: _key), isNull);
      expect(sequence, [
        '/api/ekipo/workspace',
        '/api/admin/login',
        '/api/ekipo/workspace',
        '/api/ekipo/logout',
      ]);
      expect(find.text('Вход'), findsOneWidget);
      expect(find.text('worker@ekipo.test'), findsNothing);
    },
  );
  testWidgets('small screen, field validation, hidden password and locale', (
    t,
  ) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(320, 568);
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    var requests = 0;
    await showLogin(t, (r) async {
      requests++;
      return http.Response('private server detail', 401);
    });
    expect(find.bySemanticsLabel('Casa di Fratelli'), findsOneWidget);
    await t.ensureVisible(find.byWidgetPredicate((w) => w is FilledButton));
    await t.tap(find.byWidgetPredicate((w) => w is FilledButton));
    await t.pumpAndSettle();
    expect(requests, 0);
    expect(find.text('Въведете парола.'), findsOneWidget);
    await login(t);
    expect(requests, 1);
    expect(find.text('private server detail'), findsNothing);
    expect(find.textContaining('Проверете служебния'), findsOneWidget);
    expect(
      t.widget<TextField>(find.byType(TextField).last).obscureText,
      isTrue,
    );
    await t.ensureVisible(find.text('EN'));
    await t.tap(find.text('EN'));
    await t.pumpAndSettle();
    expect(find.text('Team sign-in'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
  testWidgets('expired restore clears the Keychain entry', (t) async {
    await showLogin(t, (r) async => http.Response('{}', 401), token: 'expired');
    expect(await const FlutterSecureStorage().read(key: _key), isNull);
    expect(find.textContaining('Сесията изтече'), findsOneWidget);
  });
}
