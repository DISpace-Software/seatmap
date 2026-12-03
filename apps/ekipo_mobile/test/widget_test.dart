import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:ekipo_mobile/main.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';

void main() {
  testWidgets('Bulgarian workspace opens with branded navigation', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final store = EkipoStore();
    await store.load();
    await tester.pumpWidget(EkipoApp(store: store));
    await tester.pumpAndSettle();
    expect(find.text('EKIPO'), findsOneWidget);
    expect(find.text('График'), findsOneWidget);
    expect(find.text('Задачи'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('phone navigation and attendance remain usable', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    final store = EkipoStore();
    await store.load();
    await tester.pumpWidget(EkipoApp(store: store));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Започни смяна'));
    await tester.pumpAndSettle();
    expect(store.isOnShift, isTrue);
    for (final title in ['Задачи', 'Чат', 'График', 'Профил', 'Днес']) {
      await tester.tap(find.text(title).last);
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Приключи смяната'));
    await tester.pumpAndSettle();
    expect(store.isOnShift, isFalse);
  });
  for (final width in [320.0, 430.0, 768.0]) {
    testWidgets('Workspace fits ${width.toInt()}px with larger text', (
      tester,
    ) async {
      tester.view.physicalSize = Size(width, 900);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 1.3;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      SharedPreferences.setMockInitialValues({});
      final store = EkipoStore();
      await store.load();
      await tester.pumpWidget(EkipoApp(store: store));
      await tester.pumpAndSettle();
      for (final title in ['Задачи', 'Чат', 'График', 'Профил', 'Днес']) {
        await tester.tap(find.text(title).last);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$title at $width');
      }
    });
  }
  testWidgets('Chat keeps composer usable above the keyboard', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetViewInsets);
    SharedPreferences.setMockInitialValues({});
    final store = EkipoStore();
    await store.load();
    await tester.pumpWidget(EkipoApp(store: store));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Чат').last);
    await tester.pumpAndSettle();
    tester.view.viewInsets = const FakeViewPadding(bottom: 320);
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.byType(TextField), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
