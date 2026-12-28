import 'package:ekipo_mobile/features/demo_entry.dart';
import 'package:ekipo_mobile/features/staff_login.dart';
import 'package:ekipo_mobile/main.dart';
import 'package:ekipo_mobile/ui/ekipo_theme.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

void size(WidgetTester t, Size dimensions) {
  t.view.physicalSize = dimensions;
  t.view.devicePixelRatio = 1;
  t.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
  addTearDown(t.view.resetPhysicalSize);
  addTearDown(t.view.resetDevicePixelRatio);
  addTearDown(t.platformDispatcher.clearPlatformBrightnessTestValue);
}

void main() {
  testWidgets(
    'Team login masks a revealed password before resuming on tablet',
    (t) async {
      size(t, const Size(1024, 750));
      await t.pumpWidget(
        StaffLogin(
          tenant: 'casa-di-fratelli',
          busy: false,
          issue: null,
          english: true,
          onLanguage: () {},
          onRetry: () {},
          onLogin: (_, _) async {},
        ),
      );
      await t.pumpAndSettle();
      expect(find.bySemanticsLabel('Casa di Fratelli'), findsOneWidget);
      expect(
        Theme.of(t.element(find.text('Team sign-in'))).brightness,
        Brightness.dark,
      );
      await t.enterText(find.byType(TextFormField).last, 'ephemeral');
      await t.tap(find.byTooltip('Show password'));
      await t.pumpAndSettle();
      expect(
        t.widget<TextField>(find.byType(TextField).last).obscureText,
        isFalse,
      );
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await t.pump();
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await t.pumpAndSettle();
      expect(
        t.widget<TextField>(find.byType(TextField).last).obscureText,
        isTrue,
      );
      expect(t.takeException(), isNull);
    },
  );
  testWidgets(
    'Amounts are absent until requested and concealed on background and navigation',
    (t) async {
      size(t, const Size(430, 932));
      final store = await createDemoProfile(demoProfiles.first);
      addTearDown(store.dispose);
      await t.pumpWidget(EkipoApp(store: store));
      await t.pumpAndSettle();
      await t.tap(find.text('Профил'));
      await t.pumpAndSettle();
      final pay = find.text('14.00 EUR', skipOffstage: false);
      final show = find.text('Покажи моето възнаграждение');
      expect(pay, findsNothing);
      await t.tap(show);
      await t.pumpAndSettle();
      expect(pay, findsOneWidget);
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await t.pump();
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await t.pumpAndSettle();
      expect(pay, findsNothing);
      await t.tap(show);
      await t.pumpAndSettle();
      await t.tap(find.text('Днес'));
      await t.pump();
      expect(pay, findsNothing);
      await t.pumpAndSettle();
      expect(t.takeException(), isNull);
    },
  );
  testWidgets(
    'Tablet uses the side rail and switches to bottom tabs without losing the profile',
    (t) async {
      size(t, const Size(1050, 760));
      final store = await createDemoProfile(demoProfiles.first);
      addTearDown(store.dispose);
      await t.pumpWidget(EkipoApp(store: store));
      await t.pumpAndSettle();
      expect(find.byType(NavigationRail), findsOneWidget);
      await t.tap(find.text('Профил').last);
      await t.pumpAndSettle();
      t.view.physicalSize = const Size(390, 844);
      await t.pumpAndSettle();
      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.text('Покажи моето възнаграждение'), findsOneWidget);
      expect(t.takeException(), isNull);
    },
  );
  testWidgets('Reduced motion removes custom entrance transforms', (t) async {
    await t.pumpWidget(
      const MediaQuery(
        data: MediaQueryData(disableAnimations: true),
        child: PageEntrance(child: SizedBox.square(dimension: 40)),
      ),
    );
    expect(find.byType(Transform), findsNothing);
    expect(t.binding.hasScheduledFrame, isFalse);
  });
}
