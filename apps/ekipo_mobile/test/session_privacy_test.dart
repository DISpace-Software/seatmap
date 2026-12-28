import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:ekipo_mobile/core/ekipo_api.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/core/leave_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'remote_api_test.dart' show snapshot;

const _origin = 'https://service.test';
const _workspace = '/api/ekipo/workspace';
final _pdf = Uint8List.fromList('%PDF-test'.codeUnits);
final _unauthorized = isA<EkipoApiException>().having(
  (e) => e.status,
  'status',
  401,
);

EkipoApi apiWith(http.Client client) {
  final api = EkipoApi(_origin, 'casa', client: client)..token = 'session';
  addTearDown(api.close);
  return api;
}

http.Response workspace({int actor = 1}) => http.Response(
  jsonEncode({
    ...snapshot('Worker'),
    'actor': {'id': actor, 'name': 'Worker', 'role': 'Owner'},
    'payroll': {'hourlyRate': 14},
    'trainingCourses': [
      {'id': 'private'},
    ],
    'activeShiftStartedAt': '2026-12-19T13:00:00Z',
  }),
  200,
);

void main() {
  test(
    'only the configured service receives login, session and file requests',
    () async {
      var calls = 0;
      final api = apiWith(
        MockClient((request) async {
          calls++;
          expect(request.url.origin, _origin);
          expect(request.followRedirects, isFalse);
          expect(request.headers['Cache-Control'], 'no-store');
          expect(
            request.headers['Authorization'],
            request.url.path == '/api/admin/login' ? isNull : 'Bearer session',
          );
          return http.Response(
            '',
            307,
            headers: {'Location': 'https://other.invalid'},
          );
        }),
      );
      for (final config in [
        'http://service.test',
        'https://user:pw@service.test',
        'https://',
        '$_origin?secret',
      ]) {
        expect(
          () => EkipoApi(
            config,
            'casa',
            client: MockClient((_) async => workspace()),
          ),
          throwsArgumentError,
        );
      }
      for (final path in [
        'https://other.invalid/api/ekipo/workspace',
        '//other.invalid/',
        '/api/admin/users',
        '/api/ekipo/../admin/users',
      ]) {
        await expectLater(api.request('GET', path), throwsArgumentError);
      }
      expect(calls, 0);
      for (final operation in <Future<Object?> Function()>[
        () => api.request('POST', '/api/admin/login', {'password': 'test'}),
        () => api.request('GET', _workspace),
        () => api.voice('m'),
        () => api.taskFile('t', 'f'),
        () => api.certificate('d'),
        () async {
          await api.uploadCertificate('d', _pdf, 'application/pdf');
          return null;
        },
        () => api.uploadVoice(Uint8List(3), 'voice.m4a', 'audio/mp4', 2),
      ]) {
        await expectLater(
          operation(),
          throwsA(
            isA<EkipoApiException>().having((e) => e.status, 'status', 307),
          ),
        );
      }
      expect(calls, 7);
    },
  );

  test('a 401 outside the command queue ends the session and cancels an older poll', () async {
    final poll = Completer<http.Response>();
    var reads = 0;
    final api = apiWith(
      MockClient((req) async {
        if (req.url.path == _workspace) {
          if (reads++ == 0) return workspace();
          return poll.future;
        }
        return http.Response(
          '',
          req.url.path.endsWith('/document') ? 401 : 403,
        );
      }),
    );
    final store = EkipoStore();
    addTearDown(store.dispose);
    await store.connect(api);
    expect(store.payroll, isNotNull);
    await expectLater(
      LeaveService(store).load(2026),
      throwsA(isA<EkipoApiException>()),
    );
    expect(store.sessionExpired, isFalse);
    final waiting = store.refresh();
    await Future<void>.delayed(Duration.zero);
    var notifications = 0;
    store.addListener(() => notifications++);
    await expectLater(api.certificate('document-id'), throwsA(_unauthorized));
    expect(store.sessionExpired, isTrue);
    expect(api.token, isNull);
    expect(store.payroll, isNull);
    expect(store.trainingCourses, isEmpty);
    expect(store.actorId, isNull);
    expect(store.role, isEmpty);
    expect(store.activeShiftStartedAt, isNull);
    poll.complete(workspace());
    await expectLater(waiting, throwsA(isA<http.RequestAbortedException>()));
    expect(store.payroll, isNull);
    expect(notifications, 1);
    await expectLater(store.startShift(), throwsStateError);
    await expectLater(api.request('GET', _workspace), throwsStateError);
  });

  test(
    'a snapshot for a different employee never inherits the current UI session',
    () async {
      var id = 1;
      final api = apiWith(MockClient((_) async => workspace(actor: id++)));
      final store = EkipoStore();
      addTearDown(store.dispose);
      await store.connect(api);
      await expectLater(store.load(), throwsStateError);
      await expectLater(store.connect(api), throwsStateError);
      await expectLater(store.startShift(), throwsA(_unauthorized));
      expect(store.sessionExpired, isTrue);
      expect(store.actorName, isEmpty);
      expect(store.payroll, isNull);
    },
  );

  test('a stale response cannot expire or overwrite a newer token', () async {
    final delayed = Completer<http.Response>();
    final sent = Completer<void>();
    final keys = <String>[];
    final api = apiWith(
      MockClient((req) async {
        if (req.method == 'POST') {
          keys.add(req.headers['X-Idempotency-Key']!);
          return http.Response('', 503);
        }
        sent.complete();
        return delayed.future;
      }),
    );
    Future<void> post() => expectLater(
      api.request('POST', '/api/ekipo/messages', {'text': 'test'}),
      throwsA(isA<EkipoApiException>()),
    );
    await post();
    await post();
    final pending = api.request('GET', _workspace);
    await sent.future;
    api.token = 'new';
    api.onSessionExpired = () => fail('late 401');
    delayed.complete(http.Response('', 401));
    await expectLater(pending, throwsA(isA<http.RequestAbortedException>()));
    await post();
    expect(keys[0], keys[1]);
    expect(keys[2], isNot(keys[1]));
  });

  testWidgets('a slow response cleanup cannot delay a definitive 401', (
    tester,
  ) async {
    final cancelled = Completer<void>();
    final response = StreamController<List<int>>(
      onCancel: () => cancelled.future,
    );
    final api = apiWith(
      MockClient.streaming(
        (req, _) async => http.StreamedResponse(response.stream, 401),
      ),
    );
    var expired = false;
    api.onSessionExpired = () => expired = true;
    final result = expectLater(
      api.request('GET', _workspace),
      throwsA(_unauthorized),
    );
    await tester.pump();
    expect(expired, isTrue);
    cancelled.complete();
    await result;
  });

  testWidgets('a timed-out transport receives a cancellation signal', (
    tester,
  ) async {
    final cancelled = Completer<void>();
    final api = apiWith(
      MockClient.streaming((req, _) async {
        await (req as http.Abortable).abortTrigger;
        cancelled.complete();
        throw http.RequestAbortedException();
      }),
    );
    final timed = expectLater(
      api.request('GET', _workspace),
      throwsA(isA<TimeoutException>()),
    );
    await tester.pump(const Duration(seconds: 21));
    await timed;
    expect(cancelled.isCompleted, isTrue);
  });

  test(
    'unexpected success responses never expose their raw content in errors',
    () async {
      final api = apiWith(
        MockClient(
          (_) async => http.Response('confidential invalid response', 200),
        ),
      );
      await expectLater(
        api.request('GET', _workspace),
        throwsA(
          isA<FormatException>().having(
            (e) => e.toString(),
            'message',
            isNot(contains('confidential')),
          ),
        ),
      );
    },
  );

  test('streamed media has a size limit even without content-length', () async {
    final api = apiWith(
      MockClient.streaming(
        (_, _) async => http.StreamedResponse(
          Stream.fromIterable([Uint8List(2 * 1024 * 1024), Uint8List(1)]),
          200,
        ),
      ),
    );
    await expectLater(api.taskFile('t', 'f'), throwsFormatException);
    await expectLater(api.voice('id'), throwsFormatException);
    await expectLater(
      api.uploadCertificate('id', _pdf, 'image/png'),
      throwsStateError,
    );
  });
}
