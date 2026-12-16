import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/demo_data.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/components.dart';
import 'package:seatmap_mobile/ui/screens/discovery_screens.dart';
import 'package:seatmap_mobile/ui/screens/seat_map_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';
import 'package:seatmap_mobile/ui/widgets/selection_motion.dart';
import 'package:seatmap_mobile/ui/widgets/visit_times.dart';
import 'package:shared_preferences/shared_preferences.dart';

Widget _host(Widget child, {bool reduced = false}) => MaterialApp(
  theme: seatMapTheme(),
  builder: (context, navigator) => MediaQuery(
    data: MediaQuery.of(context).copyWith(disableAnimations: reduced),
    child: navigator!,
  ),
  home: child,
);

AppController _fixture(WidgetTester tester) {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final repository = SeatMapRepository(baseUrl: '');
  addTearDown(repository.close);
  return AppController(initialLanguage: 'en', repository: repository);
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets(
    'a second tap or drag interrupts time centering without losing the choice',
    (tester) async {
      _fixture(tester);
      var selected = '19:30';
      await tester.pumpWidget(
        _host(
          Scaffold(
            body: StatefulBuilder(
              builder: (_, update) => VisitTimes(
                times: List.generate(14, (hour) => '${hour + 10}:30'),
                selected: selected,
                onSelected: (time) => update(() => selected = time),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> startScroll() async {
        await tester.tap(find.text('20:30'));
        await tester.pump();
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 80));
        expect(selected, '20:30');
      }

      await startScroll();
      await tester.tap(find.text('19:30'));
      await tester.pumpAndSettle();
      expect(selected, '19:30');
      expect(tester.getCenter(find.text(selected)).dx, closeTo(195, 1));

      await startScroll();
      await tester.drag(find.byType(VisitTimes), const Offset(130, 0));
      await tester.pumpAndSettle();
      expect(selected, '20:30');
      expect(tester.getCenter(find.text(selected)).dx, greaterThan(250));
    },
  );

  for (final reduced in [false, true]) {
    testWidgets(
      'restaurant photos from discovery and search have a single source, reduced = $reduced',
      (tester) async {
        final controller = _fixture(tester);
        await controller.initialize();
        await tester.pumpWidget(
          _host(AppShell(controller: controller), reduced: reduced),
        );
        await tester.pumpAndSettle();
        final photo = find.byWidgetPredicate(
          (w) => w is RestaurantPhoto && w.asset == 'assets/images/cosmos.png',
        );
        for (final tab in [0, 1]) {
          await tester.tap(find.byKey(ValueKey('navigation-tab-$tab')));
          await tester.pumpAndSettle();
          final initial = tester.getSize(photo);
          expect(find.byType(Hero), reduced ? findsNothing : findsWidgets);
          await tester.tap(photo);
          await tester.pump();
          await tester.pump(const Duration(milliseconds: 125));
          // During a reduced-motion push the original card is still mounted
          // behind the fully visible detail, with no hero overlay.
          final during = tester.getSize(
            reduced
                ? find.descendant(
                    of: find.byType(RestaurantScreen),
                    matching: photo,
                  )
                : photo,
          );
          await tester.pumpAndSettle();
          final expanded = tester.getSize(photo);
          expect(during.height, greaterThan(initial.height));
          if (reduced) {
            expect(during, expanded);
          } else {
            expect(during.height, lessThan(expanded.height));
          }
          await tester.pageBack();
          await tester.pumpAndSettle();
          expect(tester.getSize(photo), initial);
          expect(tester.takeException(), isNull);
        }
        await tester.pumpWidget(const SizedBox.shrink());
      },
    );

    testWidgets(
      'the selected time starts on screen and stays visible, reduced = $reduced',
      (tester) async {
        _fixture(tester);
        var selected = '19:30';
        await tester.pumpWidget(
          _host(
            Scaffold(
              body: StatefulBuilder(
                builder: (_, update) => VisitTimes(
                  times: List.generate(14, (hour) => '${hour + 10}:30'),
                  selected: selected,
                  onSelected: (time) => update(() => selected = time),
                ),
              ),
            ),
            reduced: reduced,
          ),
        );
        await tester.pumpAndSettle();
        double x(String time) => tester.getCenter(find.text(time)).dx;
        expect(x(selected), closeTo(195, 1));
        final start = x('20:30');
        await tester.tap(find.text('20:30'));
        await tester.pump();
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 70));
        expect(selected, '20:30');
        if (!reduced) {
          expect(x(selected), greaterThan(195));
          expect(x(selected), lessThan(start));
        } else {
          expect(x(selected), closeTo(195, 1));
        }
        await tester.pumpAndSettle();
        expect(x(selected), closeTo(195, 1));
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'selection feedback never delays or duplicates the current table, reduced = $reduced',
      (tester) async {
        final controller = _fixture(tester);
        final venue = demoRestaurants.first;
        await tester.pumpWidget(
          _host(
            SeatMapScreen(controller: controller, restaurant: venue),
            reduced: reduced,
          ),
        );
        await tester.pumpAndSettle();
        final seat = find.byKey(const ValueKey('seat-table-01'));
        final pulse = find.descendant(
          of: seat,
          matching: find.byType(Transform),
        );
        final summary = find.byType(SelectionSummary);
        final bounds = tester.getRect(seat);
        await tester.tap(seat);
        await tester.pump();
        expect(find.text('4 seats · Selected'), findsOneWidget);
        expect(find.text('2 seats · Selected'), findsNothing);
        expect(
          tester.widget<PrimaryButton>(find.byType(PrimaryButton)).onPressed,
          isNotNull,
        );
        await tester.pump(const Duration(milliseconds: 100));
        expect(pulse, reduced ? findsNothing : findsOneWidget);
        expect(
          find.descendant(of: summary, matching: find.byType(Opacity)),
          reduced ? findsNothing : findsOneWidget,
        );
        expect(tester.getRect(seat), bounds);
        await tester.tap(seat);
        await tester.pump();
        expect(find.text('4 seats · Selected'), findsNothing);
        expect(
          tester.widget<PrimaryButton>(find.byType(PrimaryButton)).onPressed,
          isNull,
        );
        await tester.pumpAndSettle();
        expect(pulse, findsNothing);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox.shrink());
      },
    );
  }
}
