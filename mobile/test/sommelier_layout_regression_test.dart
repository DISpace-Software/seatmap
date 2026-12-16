import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/screens/sommelier_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';

import 'menu_preorder_test.dart' as fixture;
import 'sommelier_test.dart' as wine;

void main() {
  for (final textScale in [1.0, 1.6]) {
    testWidgets(
      'serving label stays inside expanded filters at text scale $textScale',
      (tester) async {
        fixture.phone(tester);
        SharedPreferences.setMockInitialValues({});
        final controller = AppController(
          initialLanguage: 'en',
          repository: wine.WineRepository(),
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: seatMapTheme(),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context)
                  .copyWith(textScaler: TextScaler.linear(textScale)),
              child: child!,
            ),
            home: SommelierScreen(
              controller: controller,
              restaurant: fixture.restaurant,
              dishes: fixture.dishes,
              dish: fixture.dishes.first,
              canOrder: true,
            ),
          ),
        );
        await tester.pumpAndSettle();
        final expansion = find.byType(ExpansionTile);
        await tester.ensureVisible(expansion);
        await tester.tap(find.text('Refine pairing (optional)'));
        await tester.pumpAndSettle();
        final label = find.text('Serving');
        await tester.ensureVisible(label);
        await tester.pumpAndSettle();
        // Check geometry, not a padding constant: a visible label can still be
        // partially cut off by ExpansionTile's animated ClipRect.
        final clips = find.ancestor(of: label, matching: find.byType(ClipRect));
        expect(clips, findsWidgets);
        expect(
          tester.getTopLeft(label).dy,
          greaterThanOrEqualTo(tester.getTopLeft(clips.first).dy),
        );
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller.dispose();
      },
    );
  }
}
