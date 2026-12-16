import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/l10n/language.dart';

import 'sommelier_test.dart' as wine;

void main() {
  for (final language in ['en', 'bg', 'ru']) {
    testWidgets(
      '$language accessible text and keyboard keep filters and waiter visible',
      (tester) async {
        final strings = lookupAppLocalizations(Locale(language));
        await wine.openWine(
          tester,
          wine.WineRepository(),
          selected: wine.menu.first,
          language: language,
          scale: 1.6,
        );
        tester.view.physicalSize = const Size(320, 640);
        addTearDown(tester.view.resetViewInsets);
        await tester.pumpAndSettle();
        await wine.tapText(tester, strings.sommelierFilters);
        await tester.ensureVisible(find.byType(TextField));
        await tester.enterText(find.byType(TextField), '12,50');
        tester.view.viewInsets = const FakeViewPadding(bottom: 260);
        await tester.pumpAndSettle();
        final field = find.byType(TextField);
        await tester.ensureVisible(field);
        await tester.pumpAndSettle();
        expect(tester.getBottomLeft(field).dy, lessThanOrEqualTo(380));
        tester.view.resetViewInsets();
        await wine.tapText(tester, strings.sommelierFind);
        await wine.tapText(tester, strings.sommelierShow);
        await tester.ensureVisible(find.text(strings.sommelierCopy));
        await tester.pumpAndSettle();
        expect(find.text(strings.sommelierCopy).hitTestable(), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }
}
