import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ekipo_mobile/features/google_calendar_screen.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';

void main() {
  testWidgets('demo calendar does not pretend to connect to Google', (tester) async {
    final store = EkipoStore();
    await tester.pumpWidget(MaterialApp(home: GoogleCalendarScreen(store: store)));
    expect(find.text('Google Calendar'), findsOneWidget);
    expect(find.textContaining('Демонстрационен режим'), findsOneWidget);
    expect(find.text('Свържи Google Календар'), findsNothing);
    expect(tester.takeException(), isNull);
    store.dispose();
  });
}
