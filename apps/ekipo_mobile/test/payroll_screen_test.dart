import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/features/payroll_screen.dart';

void main() {
  for (final width in [320.0, 430.0]) {
    testWidgets(
      'Payroll route has Material styling and back navigation at $width',
      (tester) async {
        tester.view.physicalSize = Size(width, 844);
        tester.view.devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = 1.3;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        final api = EkipoApi(
          'https://api.example.com',
          'casa',
          client: MockClient((r) async {
            final body = r.url.path.endsWith('/payroll')
                ? {
                    'items': [
                      {
                        'id': 5,
                        'name': 'Служител с много дълго име',
                        'hoursWorked': 176.50,
                        'estimatedGross': 12345.67,
                        'hourlyRate': 70.0,
                        'hasUnratedTime': false,
                      },
                    ],
                  }
                : {
                    'tasks': [],
                    'messages': [],
                    'shifts': [],
                    'sessions': [],
                    'activeShiftStartedAt': null,
                    'actor': {'id': 1, 'name': 'Owner', 'role': 'Developer'},
                    'restaurant': 'Casa di Fratelli',
                    'payroll': null,
                  };
            return http.Response(
              jsonEncode(body),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }),
        );
        final store = EkipoStore();
        await store.connect(api);
        addTearDown(() {
          store.dispose();
          api.close();
        });
        await tester.pumpWidget(
          MaterialApp(
            home: Builder(
              builder: (context) => Scaffold(
                body: TextButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => PayrollScreen(store: store),
                    ),
                  ),
                  child: const Text('Open payroll'),
                ),
              ),
            ),
          ),
        );
        await tester.tap(find.text('Open payroll'));
        await tester.pumpAndSettle();
        final heading = find.text('Заплати на екипа');
        expect(heading, findsOneWidget);
        expect(
          find.ancestor(of: heading, matching: find.byType(Scaffold)),
          findsOneWidget,
        );
        final style = DefaultTextStyle.of(tester.element(heading)).style;
        expect(style.fontSize, lessThan(24));
        expect(style.decoration, isNot(TextDecoration.underline));
        expect(find.byType(BackButton), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Open payroll'), findsOneWidget);
      },
    );
  }
}
