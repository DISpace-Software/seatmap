import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ekipo_mobile/brand/ekipo_brand.dart';

void main() {
  testWidgets('Startup releases input after joining the mark', (tester) async {
    var tapped = false;
    await tester.pumpWidget(
      EkipoStartup(
        child: MaterialApp(
          home: Scaffold(
            body: TextButton(
              onPressed: () => tapped = true,
              child: const Text('Enter'),
            ),
          ),
        ),
      ),
    );
    expect(find.text('EKIPO'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('EKIPO'), findsNothing);
    await tester.tap(find.text('Enter'));
    expect(tapped, isTrue);
    expect(tester.takeException(), isNull);
  });
}
