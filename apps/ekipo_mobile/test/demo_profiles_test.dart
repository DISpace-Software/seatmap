import 'package:material_ui/material_ui.dart';
import 'package:ekipo_mobile/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/features/demo_entry.dart';
import 'package:ekipo_mobile/core/leave_service.dart';

void main() {
  testWidgets('Switching profiles preserves isolation and owner-only payroll', (
    tester,
  ) async {
    await tester.pumpWidget(
      DemoEntry(
        workspace: (s, logout) =>
            EkipoApp(key: ValueKey(s.actorId), store: s, onLogout: logout),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Барман'));
    await tester.pumpAndSettle();
    expect(find.text('Смени профила'), findsOneWidget);
    await tester.tap(find.text('Профил').last);
    await tester.pumpAndSettle();
    expect(find.text('Заплати на екипа'), findsNothing);
    expect(find.text('Барман · DEMO'), findsOneWidget);
    await tester.tap(find.text('Смени профила'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Собственик'), 200);
    await tester.tap(find.text('Собственик'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Профил').last);
    await tester.pumpAndSettle();
    expect(find.text('Заплати на екипа'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test(
    'Seven isolated profiles use actual roles and never construct API clients',
    () async {
      expect(demoProfiles.map((p) => p.id).toSet().length, 7);
      for (final p in demoProfiles) {
        final s = await createDemoProfile(p);
        expect(s.api, isNull);
        expect(s.actorId, p.id);
        expect(s.role, p.role);
        expect(LeaveService.forStore(s).owner, p.role == 'Owner');
        expect(s.payroll!['hourlyRate'], p.rate);
        s.dispose();
      }
    },
  );
}
