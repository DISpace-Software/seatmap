import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:ekipo_mobile/brand/ekipo_brand.dart';
import 'package:ekipo_mobile/brand/restaurant_identity.dart';

void main() {
  testWidgets('Brand motion never intercepts first-frame input', (
    tester,
  ) async {
    var tapped = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              const EkipoBrand(animate: true),
              TextButton(
                onPressed: () => tapped = true,
                child: const Text('Enter'),
              ),
            ],
          ),
        ),
      ),
    );
    expect(find.byType(SvgPicture), findsNWidgets(2));
    await tester.tap(find.text('Enter'));
    expect(tapped, isTrue);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
  testWidgets('Reduced motion renders static mark, Casa logo only for Casa', (
    t,
  ) async {
    await t.pumpWidget(
      const MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(disableAnimations: true),
          child: Scaffold(
            body: Column(
              children: [
                EkipoBrand(animate: true),
                RestaurantIdentity(name: 'Casa di Fratelli', featured: true),
                RestaurantIdentity(name: 'Fratelli Casa Nova'),
              ],
            ),
          ),
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.byType(SvgPicture), findsNWidgets(2));
    expect(find.bySemanticsLabel('Casa di Fratelli'), findsOneWidget);
    expect(find.text('Fratelli Casa Nova'), findsOneWidget);
  });
}
