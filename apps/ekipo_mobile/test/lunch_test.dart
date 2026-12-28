import 'package:ekipo_mobile/features/lunch_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'dart:convert';

void main() {
  test('Only public lunch during service hours. No staff session.', () async {
    var now = '12:30';
    final client = MockClient((req) async {
      expect(req.url.path, '/api/v1/restaurants/cofein/pickup');
      expect(req.headers.containsKey('authorization'), false);
      return http.Response(
        jsonEncode({
          'date': '2026-12-28',
          'now': now,
          'lunchStart': '11:30',
          'lunchEnd': '15:00',
          'lunch': {'date': '2026-12-28', 'published': true},
        }),
        200,
      );
    });
    expect((await readLunch('cofein', client))['lunch'], isNotNull);
    now = '15:00';
    expect((await readLunch('cofein', client))['lunch'], isNull);
    await expectLater(readLunch('../other', client), throwsFormatException);
  });
}
