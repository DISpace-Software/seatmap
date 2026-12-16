import 'package:flutter_test/flutter_test.dart';

import 'check_live_readonly.dart' as smoke;

// The repository imports Flutter libraries: use the Flutter runner, not dart run.
// This explicit opt-in tool is outside test/ so ordinary CI never contacts prod.
void main() {
  const origin = String.fromEnvironment('LIVE_API_URL');
  test('published restaurants, availability and menus respond', () async {
    if (origin.isEmpty || Uri.tryParse(origin)?.scheme != 'https') {
      fail('Supply --dart-define=LIVE_API_URL=https://your-api-host');
    }
    await smoke.main([origin]);
  }, timeout: const Timeout(Duration(minutes: 3)));
}
