import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import 'document.dart';
import 'voice_draft.dart';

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
  final http.Client _client;
  final _inFlight = <Completer<void>>{};
  bool _closed = false;
  void Function()? onSessionExpired;

  String? _token;
  String? get token => _token;
  set token(String? value) {
    if (_token == value) return;
    if (_closed) throw StateError('Session unavailable');
    _cancelRequests();
    _token = value;
  }

  void _cancelRequests() {
    for (final request in _inFlight) {
      if (!request.isCompleted) request.complete();
    }
    _inFlight.clear();
    _pendingKeys.clear();
  }

  // This map belongs to exactly one session. Never keep bearer tokens in keys.
  final Map<String, String> _pendingKeys = {};
  final _random = Random.secure();
  String _keyFor(String fingerprint) => _pendingKeys.putIfAbsent(
    fingerprint,
    () => List.generate(
      24,
      (_) => _random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join(),
  );

  /// Use one transport policy for JSON, uploads and private media. Abort the
  /// transport itself on timeout or sign-out, then reject late responses even
  /// when an injected HTTP client does not implement cancellation.
  Future<http.Response> _send(
    http.BaseRequest request,
    Completer<void> abort,
    Duration timeout, {
    int? maxBytes,
    String? fingerprint,
  }) async {
    if (_closed) throw StateError('Session unavailable');
    request.followRedirects = false;
    request.headers['Cache-Control'] = 'no-store';
    request.headers['X-Tenant-Id'] = tenant;
    if (token != null && request.url.path != '/api/admin/login') {
      request.headers['Authorization'] = 'Bearer $token';
    }
    if (fingerprint != null) {
      request.headers['X-Idempotency-Key'] = _keyFor(fingerprint);
    }
    _inFlight.add(abort);
    try {
      final result = await _read(request, abort, maxBytes).timeout(timeout);
      if (abort.isCompleted) throw http.RequestAbortedException();
      if (fingerprint != null &&
          _settled(result.statusCode) &&
          _pendingKeys[fingerprint] == request.headers['X-Idempotency-Key']) {
        _pendingKeys.remove(fingerprint);
      }
      if (result.statusCode == 401) onSessionExpired?.call();
      return result;
    } catch (_) {
      if (!abort.isCompleted) abort.complete();
      rethrow;
    } finally {
      _inFlight.remove(abort);
    }
  }

  Future<http.Response> _read(
    http.BaseRequest request,
    Completer<void> abort,
    int? maxBytes,
  ) async {
    final response = await _client.send(request);
    if (abort.isCompleted || response.statusCode == 401) {
      // Expiration must not wait on I/O cleanup. A slow or broken connection
      // must not turn a definitive 401 into a timeout that retains credentials.
      response.stream.listen(null).cancel().ignore();
      if (abort.isCompleted) throw http.RequestAbortedException();
      return http.Response('', 401);
    }
    if (maxBytes == null) return http.Response.fromStream(response);
    final bytes = BytesBuilder(copy: false);
    await for (final chunk in response.stream) {
      if (abort.isCompleted) throw http.RequestAbortedException();
      if (bytes.length + chunk.length > maxBytes) {
        throw const FormatException('File exceeds size limit');
      }
      bytes.add(chunk);
    }
    return http.Response.bytes(bytes.takeBytes(), response.statusCode);
  }

  bool _settled(int status) =>
      (status >= 200 && status < 300) || (status >= 400 && status < 500);

  EkipoApi(String url, this.tenant, {http.Client? client})
    : base = Uri.parse(url),
      _client = client ?? http.Client() {
    if (base.host.isEmpty ||
        base.userInfo.isNotEmpty ||
        base.hasQuery ||
        base.hasFragment ||
        (base.path.isNotEmpty && base.path != '/') ||
        tenant.trim().isEmpty ||
        tenant.contains(RegExp(r'[\r\n]'))) {
      throw ArgumentError('Invalid EKIPO configuration');
    }
    if (base.scheme != 'https' &&
        !(base.scheme == 'http' &&
            ['localhost', '127.0.0.1', '10.0.2.2'].contains(base.host))) {
      throw ArgumentError('EKIPO API requires HTTPS');
    }
  }

  Uri _uri(String path) {
    final target = base.resolve(path);
    if (!path.startsWith('/api/') ||
        target.origin != base.origin ||
        target.hasFragment ||
        !(target.path.startsWith('/api/ekipo/') ||
            target.path == '/api/admin/login')) {
      throw ArgumentError('Invalid EKIPO route');
    }
    return target;
  }

  Future<Map<String, dynamic>> request(
    String method,
    String path, [
    Map<String, dynamic>? body,
  ]) async {
    final abort = Completer<void>();
    final req = http.AbortableRequest(
      method,
      _uri(path),
      abortTrigger: abort.future,
    )..headers['Content-Type'] = 'application/json';
    if (body != null) req.body = jsonEncode(body);
    final mutation = method != 'GET' && req.url.path.startsWith('/api/ekipo/');
    final response = await _send(
      req,
      abort,
      const Duration(seconds: 20),
      fingerprint: mutation
          ? '$method:$path:${sha256.convert(req.bodyBytes)}'
          : null,
    );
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
        'Task revision changed.': 'task-changed',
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
    if (response.bodyBytes.isEmpty) return {};
    try {
      final body = jsonDecode(response.body);
      if (body is Map<String, dynamic>) return body;
    } on FormatException {
      // JSON parse errors can carry the original payroll or login response.
    }
    throw const FormatException('Invalid EKIPO response');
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
        'voice:$filename:$mime:$seconds:${sha256.convert(bytes)}';
    final abort = Completer<void>();
    final req =
        http.AbortableMultipartRequest(
            'POST',
            _uri('/api/ekipo/voice'),
            abortTrigger: abort.future,
          )
          ..fields['durationSeconds'] = seconds.ceil().clamp(1, 60).toString()
          ..files.add(
            http.MultipartFile.fromBytes(
              'file',
              bytes,
              filename: filename,
              contentType: MediaType.parse(mime),
            ),
          );
    final response = await _send(
      req,
      abort,
      const Duration(seconds: 45),
      fingerprint: fingerprint,
    );
    try {
      return decode(response);
    } on FormatException {
      if (response.statusCode >= 200 && response.statusCode < 300) return {};
      rethrow;
    }
  }

  Future<Uint8List> _download(
    String path,
    int maxBytes,
    String error, {
    int timeoutSeconds = 20,
  }) async {
    final abort = Completer<void>();
    final req = http.AbortableRequest(
      'GET',
      _uri(path),
      abortTrigger: abort.future,
    );
    final response = await _send(
      req,
      abort,
      Duration(seconds: timeoutSeconds),
      maxBytes: maxBytes,
    );
    if (response.statusCode != 200 || response.bodyBytes.isEmpty) {
      throw EkipoApiException(response.statusCode, error);
    }
    return response.bodyBytes;
  }

  Future<Uint8List> voice(String id) => _download(
    '/api/ekipo/voice/${Uri.encodeComponent(id)}',
    VoiceDraft.maxBytes,
    'Audio unavailable',
  );

  Future<void> uploadCertificate(
    String id,
    Uint8List bytes,
    String mime,
  ) async {
    if (EkipoDocument.mime(bytes) != mime) throw StateError('file');
    final path = '/api/ekipo/leave/${Uri.encodeComponent(id)}/document';
    final fingerprint = '$path:${sha256.convert(bytes)}';
    final abort = Completer<void>();
    final req =
        http.AbortableMultipartRequest(
            'POST',
            _uri(path),
            abortTrigger: abort.future,
          )
          ..files.add(
            http.MultipartFile.fromBytes(
              'file',
              bytes,
              filename: 'certificate',
              contentType: MediaType.parse(mime),
            ),
          );
    final response = await _send(
      req,
      abort,
      const Duration(seconds: 45),
      fingerprint: fingerprint,
    );
    decode(response);
  }

  Future<Uint8List> certificate(String id) => _download(
    '/api/ekipo/leave/${Uri.encodeComponent(id)}/document',
    EkipoDocument.certificateLimit,
    'Certificate unavailable',
  );

  Future<Uint8List> taskFile(String task, String file) => _download(
    '/api/ekipo/tasks/${Uri.encodeComponent(task)}/files/${Uri.encodeComponent(file)}',
    EkipoDocument.attachmentLimit,
    'Attachment unavailable',
    timeoutSeconds: 30,
  );

  void close() {
    if (_closed) return;
    _closed = true;
    _token = null;
    onSessionExpired = null;
    _cancelRequests();
    _client.close();
  }
}
