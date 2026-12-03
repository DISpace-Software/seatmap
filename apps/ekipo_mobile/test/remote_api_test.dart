import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';

Map<String, dynamic> snapshot(String name) => {
  'tasks': [],
  'messages': [],
  'shifts': [],
  'sessions': [],
  'activeShiftStartedAt': null,
  'actor': {'id': 1, 'name': name, 'role': 'manager'},
  'restaurant': 'Test',
  'payroll': null,
};
void main() {
  test(
    'voice uses accepted MIME, integer seconds and retained retry key',
    () async {
      final keys = <String>[];
      var calls = 0;
      final api = EkipoApi(
        'https://api.example.com',
        'casa',
        client: MockClient((request) async {
          keys.add(request.headers['X-Idempotency-Key']!);
          expect(request.body, contains('content-type: audio/mp4'));
          expect(request.body, contains('name="durationSeconds"\r\n\r\n2'));
          if (calls++ == 0) throw http.ClientException('network');
          return http.Response('{}', 200);
        }),
      );
      final bytes = Uint8List.fromList([1, 2, 3]);
      await expectLater(
        api.uploadVoice(bytes, 'v.m4a', 'audio/mp4', 1.2),
        throwsA(isA<http.ClientException>()),
      );
      await api.uploadVoice(bytes, 'v.m4a', 'audio/mp4', 1.2);
      await api.uploadVoice(bytes, 'v.m4a', 'audio/mp4', 1.2);
      expect(keys[0], keys[1]);
      expect(keys[1], isNot(keys[2]));
    },
  );
  test(
    'poll and mutation serialize; malformed response preserves snapshot',
    () async {
      final delayed = Completer<http.Response>();
      var calls = 0;
      final api = EkipoApi(
        'https://api.example.com',
        'casa',
        client: MockClient((r) async {
          calls++;
          if (calls == 2) return delayed.future;
          if (calls == 4) {
            return http.Response(
              jsonEncode({...snapshot('bad'), 'actor': {}}),
              200,
            );
          }
          return http.Response(
            jsonEncode(snapshot(calls == 3 ? 'new' : 'initial')),
            200,
          );
        }),
      );
      final store = EkipoStore();
      await store.connect(api);
      final poll = store.refresh();
      await Future<void>.delayed(Duration.zero);
      final mutation = store.startShift();
      await Future<void>.delayed(Duration.zero);
      expect(calls, 2);
      delayed.complete(http.Response(jsonEncode(snapshot('old')), 200));
      await poll;
      await mutation;
      expect(store.actorName, 'new');
      await expectLater(store.refresh(), throwsA(anything));
      expect(store.actorName, 'new');
      expect(store.syncFailed, true);
      store.dispose();
      api.close();
    },
  );
  test(
    'voice consumes successful snapshot without a second network request',
    () async {
      var calls = 0;
      final api = EkipoApi(
        'https://api.example.com',
        'casa',
        client: MockClient((r) async {
          calls++;
          return http.Response(jsonEncode(snapshot('user')), 200);
        }),
      );
      final store = EkipoStore();
      await store.connect(api);
      await store.sendVoice(Uint8List(1), 'voice.m4a', 'audio/mp4', 1);
      expect(calls, 2);
      store.dispose();
      api.close();
    },
  );
}
