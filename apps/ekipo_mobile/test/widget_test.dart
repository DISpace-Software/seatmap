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
}
