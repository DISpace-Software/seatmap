import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/demo_data.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/main.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/support_screens.dart';
import 'package:seatmap_mobile/ui/screens/account_screens.dart'
    show EditGuestProfileScreen;
import 'package:seatmap_mobile/ui/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

Finder byKey(String name) => find.byKey(ValueKey(name));
Finder tab(int index) => byKey('navigation-tab-$index');
void expectTab(WidgetTester tester, int index) {
  expect(tester.widget<Semantics>(tab(index)).properties.selected, isTrue);
}

AppController fixture(WidgetTester tester) {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final repository = SeatMapRepository(baseUrl: '');
  addTearDown(repository.close);
  return AppController(initialLanguage: 'en', repository: repository);
}

Future<AppController> launch(WidgetTester tester, {bool login = false}) async {
  final controller = fixture(tester);
  await tester.pumpWidget(SeatMapApp(controller: controller));
  await tester.pumpAndSettle();
  if (login) {
    final signedIn = controller.login('demo@seatmap.app', 'SeatMap2026!');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(await signedIn, isTrue);
    await controller.toggleFavorite(demoRestaurants.first.id);
    await tester.pumpAndSettle();
  }
  return controller;
}

Future<void> tap(WidgetTester tester, Finder target) async {
  await tester.tap(target);
  await tester.pumpAndSettle();
}

Future<void> drag(
  WidgetTester tester,
  double from,
  double distance, {
  double y = 53,
}) async {
  await tester.timedDragFrom(
    Offset(from, y),
    Offset(distance, 0),
    const Duration(milliseconds: 350),
  );
  await tester.pumpAndSettle();
}

Future<void> route(
  WidgetTester tester,
  Widget content, {
  bool reduce = false,
}) async {
  final nav = GlobalKey<NavigatorState>();
  await tester.pumpWidget(
    MaterialApp(
      navigatorKey: nav,
      theme: seatMapTheme().copyWith(platform: TargetPlatform.iOS),
      builder: (context, navigator) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: reduce),
        child: navigator!,
      ),
      home: const Scaffold(body: Text('Root')),
    ),
  );
  nav.currentState!.push(MaterialPageRoute<void>(builder: (_) => content));
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets(
    'short drag stays, swipe switches one tab, back retraces history',
    (tester) async {
      await launch(tester);
      await drag(tester, 315, -38);
      expectTab(tester, 0);
      await drag(tester, 315, -235);
      expectTab(tester, 1);
      await tester.enterText(find.byType(TextField).first, 'Made');
      await tester.pumpAndSettle();
      expect(find.text('Cosmos'), findsNothing);
      await tap(tester, find.byTooltip('Clear search'));
      expect(find.text('Cosmos'), findsOneWidget);
      await drag(tester, 310, -200);
      expectTab(tester, 2);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expectTab(tester, 1);
      await drag(tester, 75, 235);
      expectTab(tester, 0);
      await drag(tester, 75, 235);
      expectTab(tester, 0);
    },
  );

  testWidgets(
    'profile masks email, sign out can be cancelled, confirmation clears hidden tabs too',
    (tester) async {
      final c = await launch(tester, login: true);
      await tap(tester, tab(1));
      await tester.enterText(find.byType(TextField).first, 'private-search');
      await tester.pumpAndSettle();
      await tap(tester, tab(4));
      expect(find.text('demo@seatmap.app'), findsNothing);
      await tap(tester, byKey('profile-email-visibility'));
      expect(find.text('demo@seatmap.app'), findsOneWidget);
      await tap(tester, tab(2));
      await tap(tester, tab(4));
      expect(find.text('demo@seatmap.app'), findsNothing);
      await tap(tester, byKey('profile-sign-out'));
      await tap(tester, find.text('Stay'));
      expect(c.isLoggedIn, isTrue);
      expect(c.favorites, isNotEmpty);
      await tap(tester, byKey('profile-sign-out'));
      await tap(tester, byKey('confirm-sign-out'));
      expect(c.isLoggedIn, isFalse);
      expect(c.favorites, isEmpty);
      expectTab(tester, 4);
      expect(find.text('SeatMap guest'), findsOneWidget);
      expect(find.text('Sign in to SeatMap'), findsOneWidget);
      expect(find.text('private-search', skipOffstage: false), findsNothing);
      expect(find.text('demo@seatmap.app', skipOffstage: false), findsNothing);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expectTab(tester, 0);
    },
  );

  testWidgets(
    'session end destroys nested forms, overlay and old route history in one frame',
    (tester) async {
      final c = await launch(tester, login: true);
      final nav = tester.state<NavigatorState>(find.byType(Navigator));
      nav.push(
        MaterialPageRoute<void>(
          builder: (_) =>
              Scaffold(body: TextFormField(initialValue: 'personal-notes')),
        ),
      );
      await tester.pumpAndSettle();
      final context = tester.element(find.byType(TextFormField));
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('private-notice')));
      showDialog<void>(
        context: context,
        builder: (_) => const AlertDialog(title: Text('private-modal')),
      );
      await tester.pumpAndSettle();
      expect(find.text('private-modal'), findsOneWidget);
      final done = c.logout();
      await tester.pump();
      expect(nav.mounted, isFalse);
      for (final value in [
        'private-notice',
        'personal-notes',
        'private-modal',
      ]) {
        expect(find.text(value, skipOffstage: false), findsNothing);
      }
      await done;
      await tester.pumpAndSettle();
      expect(
        tester.state<NavigatorState>(find.byType(Navigator)).canPop(),
        isFalse,
      );
    },
  );

  for (final reduce in [true, false]) {
    testWidgets(
      'both edges return on iOS, center and short drags stay, reduce=$reduce',
      (tester) async {
        fixture(tester);
        for (final left in [true, false]) {
          await route(
            tester,
            const Scaffold(body: Text('Details')),
            reduce: reduce,
          );
          await drag(tester, 220, -168);
          await drag(tester, 388, -35);
          expect(find.text('Details'), findsOneWidget);
          await drag(tester, left ? 2 : 388, left ? 319 : -295);
          expect(find.text('Root'), findsOneWidget);
        }
      },
    );
  }

  testWidgets('pan inside interactive map does not navigate away', (
    tester,
  ) async {
    fixture(tester);
    var changes = 0;
    await route(
      tester,
      Scaffold(
        body: InteractiveViewer(
          constrained: false,
          onInteractionUpdate: (_) => changes++,
          child: const SizedBox(width: 720, height: 1000, child: Text('Plan')),
        ),
      ),
    );
    await drag(tester, 380, -170, y: 430);
    expect(changes, greaterThan(0));
    expect(find.text('Plan'), findsOneWidget);
  });

  testWidgets('back button and edge gesture protect unsaved booking details', (
    tester,
  ) async {
    final c = fixture(tester);
    await route(
      tester,
      BookingFormScreen(
        controller: c,
        restaurant: demoRestaurants.first,
        tables: [demoFloorPlan.tables.first],
      ),
    );
    await tester.drag(find.byType(ListView), const Offset(0, -485));
    await tester.pumpAndSettle();
    final first = find.byType(TextFormField).first;
    await tester.enterText(first, 'Do not lose this');
    await tester.pumpAndSettle();
    await drag(tester, 2, 285);
    await tap(tester, byKey('form-continue'));
    expect(find.text('Do not lose this'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tap(tester, byKey('form-discard'));
    expect(find.text('Root'), findsOneWidget);
  });

  testWidgets('a failed restore still lets the guest end the saved session', (
    tester,
  ) async {
    final c = await launch(tester);
    c.accountError = 'Unreachable';
    await tap(tester, tab(4));
    await tap(tester, byKey('end-unverified-session'));
    await tap(tester, byKey('confirm-sign-out'));
    expect(c.accountError, isNull);
    expect(find.text('SeatMap guest'), findsOneWidget);
    expect(byKey('end-unverified-session'), findsNothing);
  });

  testWidgets(
    'edit profile asks only for unsaved changes and back keeps a clean form simple',
    (tester) async {
      final c = fixture(tester);
      await route(tester, EditGuestProfileScreen(controller: c));
      final first = find.byType(TextFormField).first;
      await tester.enterText(first, 'Lia');
      await tester.pumpAndSettle();
      await tap(tester, find.byTooltip('Back'));
      await tap(tester, byKey('form-continue'));
      expect(find.text('Lia'), findsOneWidget);
      await tester.enterText(first, '');
      await tester.pumpAndSettle();
      await drag(tester, 387, -300);
      expect(find.text('Root'), findsOneWidget);
    },
  );
}
