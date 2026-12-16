import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:seatmap_mobile/data/guest_account_repository.dart';

class _Sessions implements GuestSessionStore {
  String? token;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async {
    token = value;
  }

  @override
  Future<void> clear() async {
    token = null;
  }
}

class _StreamingClient extends http.BaseClient {
  _StreamingClient(this.handle);
  final Future<http.StreamedResponse> Function(http.BaseRequest) handle;
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) =>
      handle(request);
}

const _token = 'a-server-session-token-with-at-least-32-characters';
void main() {
  for (final phase in ['headers', 'body']) {
    test('account timeout covers stalled response $phase', () async {
      final headers = Completer<http.StreamedResponse>();
      final body = StreamController<List<int>>();
      final store = _Sessions()..token = _token;
      final api = GuestAccountRepository(
        baseUrl: 'https://api.example.test',
        store: store,
        requestTimeout: const Duration(milliseconds: 15),
        client: _StreamingClient(
          (_) => phase == 'headers'
              ? headers.future
              : Future.value(http.StreamedResponse(body.stream, 200)),
        ),
      );
      // A connection failure must leave a saved session available for retry.
      await expectLater(
        api.fetchProfile(),
        throwsA(isA<GuestAccountException>()),
      );
      expect(store.token, _token);
      if (phase == 'headers') {
        headers.complete(
          http.StreamedResponse(Stream.value(utf8.encode('{}')), 200),
        );
      } else {
        body.add(utf8.encode('{}'));
        await body.close();
      }
      api.close();
    });
  }
  for (final payload in [
    '',
    '<html>upstream error</html>',
    '[]',
    'null',
    '42',
  ]) {
    test(
      'invalid profile response ${jsonEncode(payload)} is recoverable',
      () async {
        final store = _Sessions()..token = _token;
        final api = GuestAccountRepository(
          baseUrl: 'https://api.example.test',
          store: store,
          client: MockClient((_) async => http.Response(payload, 200)),
        );
        await expectLater(
          api.fetchProfile(),
          throwsA(isA<GuestAccountException>()),
        );
        expect(store.token, _token);
        api.close();
      },
    );
  }
  for (final result in [
    {'token': 123, 'profile': <String, dynamic>{}},
    {
      'token': _token,
      'profile': {'email': 123},
    },
    {
      'token': _token,
      'profile': {'marketingConsent': 'yes'},
    },
    {'token': _token, 'profile': []},
    {'token': 'short', 'profile': <String, dynamic>{}},
  ]) {
    test('malformed login never persists credentials: $result', () async {
      final store = _Sessions();
      final api = GuestAccountRepository(
        baseUrl: 'https://api.example.test',
        store: store,
        client: MockClient((_) async => http.Response(jsonEncode(result), 200)),
      );
      await expectLater(
        api.login('a@example.test', 'password'),
        throwsA(isA<GuestAccountException>()),
      );
      expect(store.token, isNull);
      api.close();
    });
  }
  for (final status in [401, 403, 429, 503]) {
    test('HTTP $status retains status and only 401 revokes session', () async {
      final store = _Sessions()..token = _token;
      final api = GuestAccountRepository(
        baseUrl: 'https://api.example.test',
        store: store,
        client: MockClient(
          (_) async => http.Response('<html>error</html>', status),
        ),
      );
      await expectLater(
        api.fetchProfile(),
        throwsA(
          isA<GuestAccountException>().having(
            (e) => e.status,
            'status',
            status,
          ),
        ),
      );
      expect(store.token, status == 401 ? isNull : _token);
      api.close();
    });
  }
  test('empty successful logout clears session', () async {
    final store = _Sessions()..token = _token;
    final api = GuestAccountRepository(
      baseUrl: 'https://api.example.test',
      store: store,
      client: MockClient((_) async => http.Response('', 204)),
    );
    await api.logout();
    expect(store.token, isNull);
    api.close();
  });
}
