import 'dart:convert';

import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'remote_api_test.dart' show snapshot;

void main() {
  for (final version in [null, 0, 7]) {
    test(
      'edit and stage use revision $version, compatible with older servers',
      () async {
        final task = {
          'id': 'job',
          'title': 'Shift',
          'priority': 'normal',
          'status': 'new',
          'department': 'bar',
          'due': '2026-12-19T13:00:00Z',
          'revision': ?version,
        };
        final requests = <http.Request>[];
        final client = EkipoApi(
          'https://api.example.test',
          'tenant',
          client: MockClient((request) async {
            if (request.method != 'GET') {
              requests.add(request);
              return http.Response('{"message":"Task revision changed."}', 409);
            }
            return http.Response(
              jsonEncode({
                ...snapshot('Worker'),
                'tasks': [task],
              }),
              200,
            );
          }),
        );
        final store = EkipoStore();
        addTearDown(() {
          store.dispose();
          client.close();
        });
        await store.connect(client);
        final before = store.tasks.single;
        final conflict = throwsA(
          isA<EkipoApiException>().having(
            (e) => e.message,
            'code',
            'task-changed',
          ),
        );
        await expectLater(store.saveTask(before), conflict);
        await expectLater(store.moveTask(before.id, 'done'), conflict);
        expect(requests.map((r) => r.method), ['PUT', 'PATCH']);
        for (final req in requests) {
          final body = jsonDecode(req.body) as Map;
          expect(body.containsKey('expectedRevision'), version != null);
          expect(body['expectedRevision'], version);
          expect(body.containsKey('revision'), isFalse);
        }
        expect(store.tasks.single.status, 'new');
        expect(store.syncFailed, isFalse);
      },
    );
  }
}
