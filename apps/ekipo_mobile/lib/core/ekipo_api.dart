import 'dart:convert';
import 'dart:typed_data';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:http_parser/http_parser.dart';

import 'voice_draft.dart';

import 'package:http/http.dart' as http;

class EkipoApiException implements Exception {
  final int status;
  final String message;
  const EkipoApiException(this.status, this.message);
  @override
  String toString() => message;
}

/// The tenant comes from the managed application configuration. The server
/// independently validates session membership; a header is never authorization.
class EkipoApi {
  final Uri base;
  final String tenant;
  final http.Client client;
  String? token;
  final Map<String, String> _pendingKeys = {};
  String _keyFor(String fingerprint) => _pendingKeys.putIfAbsent(
    fingerprint,
    () => List.generate(
      24,
      (_) => Random.secure().nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join(),
  );
  Future<http.Response> _send(http.BaseRequest req, Duration timeout) =>
      (() async => http.Response.fromStream(
        await client.send(req),
      ))().timeout(timeout);
  bool _settled(int status) =>
      (status >= 200 && status < 300) || (status >= 400 && status < 500);

  EkipoApi(String url, this.tenant, {http.Client? client})
    : base = Uri.parse(url),
      client = client ?? http.Client() {
    if (base.scheme != 'https' &&
        !(base.scheme == 'http' &&
            ['localhost', '127.0.0.1', '10.0.2.2'].contains(base.host))) {
      throw ArgumentError('EKIPO API requires HTTPS');
    }
  }
  Uri uri(String path) => base.resolve(path);
  Map<String, String> get headers => {
    'Content-Type': 'application/json',
    'X-Tenant-Id': tenant,
    if (token != null) 'Authorization': 'Bearer $token',
  };
  Future<Map<String, dynamic>> request(
    String method,
    String path, [
    Map<String, dynamic>? body,
  ]) async {
    final req = http.Request(method, uri(path))..headers.addAll(headers);
    if (body != null) req.body = jsonEncode(body);
    final mutation = method != 'GET' && path.startsWith('/api/ekipo/');
    final fingerprint =
        '$token:$method:$path:${sha256.convert(utf8.encode(req.body))}';
    if (mutation) req.headers['X-Idempotency-Key'] = _keyFor(fingerprint);
    final response = await _send(req, const Duration(seconds: 20));
    if (mutation && _settled(response.statusCode)) {
      _pendingKeys.remove(fingerprint);
    }
    try {
      return decode(response);
    } on FormatException {
      if (mutation && response.statusCode >= 200 && response.statusCode < 300) {
        return {};
      }
      rethrow;
    }
  }

  Map<String, dynamic> decode(http.Response response) {
    if (response.statusCode < 200 || response.statusCode >= 300) {
      // Only explicitly public business failures may cross this boundary.
      const publicErrors = {
        'No chargeable days in range.': 'no-days',
        'Absence overlaps an existing request.': 'overlap',
        'Attach medical certificate first.': 'certificate',
        'Insufficient leave balance.': 'balance',
        'Published shifts conflict. Reassign or remove them first.': 'shifts',
        'Choose a range within one calendar year.': 'date-range',
        'Use PDF, PNG or JPEG up to 5 MiB.': 'file',
        'Document storage limit reached.': 'storage',
      };
      try {
        final body = jsonDecode(response.body);
        final code = body is Map ? publicErrors[body['message']] : null;
        if (code != null) throw EkipoApiException(response.statusCode, code);
      } on FormatException {
        /* non-JSON response uses a generic message */
      }
      // Do not surface database diagnostics or credentials in user-facing errors.
      throw EkipoApiException(
        response.statusCode,
        response.statusCode == 401
            ? 'Session expired or invalid credentials'
            : response.statusCode == 403
            ? 'You do not have permission'
            : response.statusCode == 409
            ? 'Data changed. Refresh and retry.'
            : 'Request failed (${response.statusCode})',
      );
    }
    if (response.body.isEmpty) return {};
    return jsonDecode(response.body) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> uploadVoice(
    Uint8List bytes,
    String filename,
    String mime,
    double seconds,
  ) async {
    VoiceDraft.validate(
      bytes,
      Duration(microseconds: (seconds * 1000000).round()),
    );
    if (!['audio/mp4', 'audio/webm', 'audio/ogg'].contains(mime)) {
      throw ArgumentError('Unsupported voice MIME');
    }
    final fingerprint =
        '$token:voice:$filename:$mime:$seconds:${sha256.convert(bytes)}';
    final req = http.MultipartRequest('POST', uri('/api/ekipo/voice'))
      ..headers.addAll({...headers}..remove('Content-Type'))
      ..headers['X-Idempotency-Key'] = _keyFor(fingerprint)
      ..fields['durationSeconds'] = seconds.ceil().clamp(1, 60).toString()
      ..files.add(
        http.MultipartFile.fromBytes(
          'file',
          bytes,
          filename: filename,
          contentType: MediaType.parse(mime),
        ),
      );
    final response = await _send(req, const Duration(seconds: 45));
    if (_settled(response.statusCode)) _pendingKeys.remove(fingerprint);
    try {
      return decode(response);
    } on FormatException {
      if (response.statusCode >= 200 && response.statusCode < 300) return {};
      rethrow;
    }
  }

  Future<Uint8List> voice(String id) async {
    final response = await client
        .get(
          uri('/api/ekipo/voice/${Uri.encodeComponent(id)}'),
          headers: headers,
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw EkipoApiException(response.statusCode, 'Audio unavailable');
    }
    return response.bodyBytes;
  }

  Future<void> uploadCertificate(
    String id,
    Uint8List bytes,
    String mime,
  ) async {
    final path = '/api/ekipo/leave/${Uri.encodeComponent(id)}/document';
    final fingerprint = '$token:$path:${sha256.convert(bytes)}';
    final req = http.MultipartRequest('POST', uri(path))
      ..headers.addAll({...headers}..remove('Content-Type'))
      ..headers['X-Idempotency-Key'] = _keyFor(fingerprint)
      ..files.add(
        http.MultipartFile.fromBytes(
          'file',
          bytes,
          filename: 'certificate',
          contentType: MediaType.parse(mime),
        ),
      );
    final response = await _send(req, const Duration(seconds: 45));
    if (_settled(response.statusCode)) _pendingKeys.remove(fingerprint);
    decode(response);
  }

  Future<Uint8List> certificate(String id) async {
    final response = await client
        .get(
          uri('/api/ekipo/leave/${Uri.encodeComponent(id)}/document'),
          headers: headers,
        )
        .timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      throw EkipoApiException(response.statusCode, 'Certificate unavailable');
    }
    return response.bodyBytes;
  }

  Future<Uint8List> taskFile(String task, String file) async {
    final response = await client
        .get(
          uri(
            '/api/ekipo/tasks/${Uri.encodeComponent(task)}/files/${Uri.encodeComponent(file)}',
          ),
          headers: headers,
        )
        .timeout(const Duration(seconds: 30));
    if (response.statusCode != 200) {
      throw EkipoApiException(response.statusCode, 'Attachment unavailable');
    }
    return response.bodyBytes;
  }

  void close() => client.close();
}
