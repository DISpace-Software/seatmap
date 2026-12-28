import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/guest_account_repository.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/components.dart';
import 'package:seatmap_mobile/ui/screens/account_screens.dart';
import 'package:seatmap_mobile/ui/theme.dart';

import 'guest_account_test.dart'
    show MemorySessions, authenticated, profile, utf8Response;

Finder _field(String label) => find.byWidgetPredicate(
  (widget) => widget is TextField && widget.decoration?.labelText == label,
);

Future<void> _tap(WidgetTester tester, Finder item) async {
  await tester.ensureVisible(item);
  await tester.pumpAndSettle();
  await tester.tap(item);
  await tester.pumpAndSettle();
}

Future<void> _open(
  WidgetTester tester,
  MockClient client, {
  bool security = false,
  ValueChanged<bool?>? result,
  Size size = const Size(390, 844),
  double scale = 1,
  bool light = false,
}) async {
  const base = 'https://api.example.test';
  final accounts = GuestAccountRepository(
    baseUrl: base,
    store: MemorySessions(),
    client: client,
  );
  final controller = AppController(
    initialLanguage: 'en',
    repository: SeatMapRepository(baseUrl: base),
    accounts: accounts,
  );
  if (security) {
    controller
      ..profile = profile
      ..isLoggedIn = true;
  }
  addTearDown(accounts.close);
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    MaterialApp(
      theme: light ? ThemeData.light() : seatMapTheme(),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context)
            .copyWith(textScaler: TextScaler.linear(scale)),
        child: child!,
      ),
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              final value = await Navigator.push<bool>(
                context,
                MaterialPageRoute(
                  builder: (_) => security
                      ? GuestSecurityScreen(controller: controller)
                      : LoginScreen(controller: controller),
                ),
              );
              result?.call(value);
            },
            child: const Text('Open'),
          ),
        ),
      ),
    ),
  );
  await _tap(tester, find.text('Open'));
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  testWidgets(
    'password re-hides on backgrounding, failed login keeps only the address',
    (tester) async {
      await _open(
        tester,
        MockClient(
          (request) async =>
              utf8Response('{"code":"INVALID_CREDENTIALS"}', 401),
        ),
        size: const Size(320, 568),
        scale: 1.55,
      );
      final email = _field('Email');
      final password = _field('Password');
      expect(
        tester.widget<TextField>(email).autofillHints,
        contains(AutofillHints.username),
      );
      expect(
        tester.widget<TextField>(password).autofillHints,
        contains(AutofillHints.password),
      );
      expect(
        tester.widget<TextField>(password).enableIMEPersonalizedLearning,
        isFalse,
      );
      await tester.enterText(email, profile.email);
      await tester.enterText(password, 'rejected credential');
      await _tap(tester, find.byTooltip('Show password'));
      expect(tester.widget<TextField>(password).obscureText, isFalse);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(password).obscureText, isTrue);
      await tester.showKeyboard(password);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Incorrect email or password'),
        findsOneWidget,
      );
      expect(tester.widget<TextField>(password).controller!.text, isEmpty);
      expect(tester.widget<TextField>(email).controller!.text, profile.email);
      await _tap(tester, find.byTooltip('Back'));
      expect(find.text('Open'), findsOneWidget);
    },
  );

  testWidgets(
    'recovery clears previous secrets, updates the login address and returns once',
    (tester) async {
      const address = 'new@example.test';
      final requests = <String>[];
      await _open(
        tester,
        MockClient((request) async {
          final body = jsonDecode(request.body) as Map;
          if (request.url.path.endsWith('/password/forgot')) {
            requests.add(body['email'] as String);
            return utf8Response(
              '{"challengeId":"challenge","resendAfterSeconds":30}',
              200,
            );
          }
          expect(request.url.path, endsWith('/password/reset'));
          expect(body['code'], '654321');
          return http.Response('', 204);
        }),
        size: const Size(900, 700),
        scale: 1.3,
        light: true,
      );
      await tester.enterText(_field('Email'), profile.email);
      await tester.enterText(_field('Password'), 'old credential');
      await _tap(tester, find.text('Forgot password?'));
      await _tap(tester, find.byType(PrimaryButton));
      final code = _field('6-digit code');
      expect(
        tester.widget<TextField>(code).autofillHints,
        contains(AutofillHints.oneTimeCode),
      );
      await tester.enterText(code, '123456');
      await tester.enterText(
        _field('New password'),
        'previously used credential',
      );
      await _tap(tester, find.text('Use another email'));
      await tester.enterText(_field('Email'), address);
      await _tap(tester, find.byType(PrimaryButton));
      expect(requests, [profile.email, address]);
      expect(tester.widget<TextField>(code).controller!.text, isEmpty);
      expect(
        tester.widget<TextField>(_field('New password')).controller!.text,
        isEmpty,
      );
      await tester.enterText(code, '654-321');
      for (final label in ['New password', 'Confirm new password']) {
        await tester.enterText(_field(label), 'changed credential');
      }
      await _tap(tester, find.byType(PrimaryButton));
      expect(find.textContaining('Password changed.'), findsOneWidget);
      await _tap(tester, find.byType(PrimaryButton));
      expect(
        tester.widget<TextField>(_field('Email')).controller!.text,
        address,
      );
      expect(
        tester.widget<TextField>(_field('Password')).controller!.text,
        isEmpty,
      );
    },
  );

  testWidgets(
    'one pending login prevents duplicate submits and returns true once',
    (tester) async {
      final response = Completer<http.Response>();
      var calls = 0;
      final results = <bool?>[];
      await _open(
        tester,
        MockClient((request) async {
          calls++;
          return response.future;
        }),
        result: results.add,
      );
      await tester.enterText(_field('Email'), profile.email);
      await tester.enterText(_field('Password'), 'valid credential');
      final action = find.byType(PrimaryButton);
      await tester.ensureVisible(action);
      await tester.tap(action);
      await tester.tap(action);
      await tester.pump();
      await tester.binding.handlePopRoute();
      await tester.pump();
      expect(results, isEmpty);
      expect(calls, 1);
      response.complete(authenticated());
      await tester.pumpAndSettle();
      expect(results, [true]);
      expect(find.text('Open'), findsOneWidget);
    },
  );

  testWidgets(
    'account deletion requires an isolated password and cancel clears it',
    (tester) async {
      var calls = 0;
      await _open(
        tester,
        MockClient((request) async {
          calls++;
          return http.Response('', 204);
        }),
        security: true,
      );
      final deletion = _field('Password to delete account');
      expect(deletion, findsNothing);
      await _tap(tester, find.text('Delete account'));
      expect(tester.widget<TextField>(deletion).autofillHints, isNull);
      await tester.enterText(deletion, 'sensitive credential');
      await _tap(tester, find.text('Delete my account'));
      await _tap(tester, find.text('Keep account'));
      expect(tester.widget<TextField>(deletion).controller!.text, isEmpty);
      expect(calls, 0);
    },
  );
}
