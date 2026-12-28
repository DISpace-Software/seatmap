import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import '../domain/models.dart';
import '../l10n/language.dart';

class GuestAccountException implements Exception {
  GuestAccountException(
    this.message, {
    this.status = 0,
    this.code = '',
    this.fields = const {},
  });
  final String message, code;
  final int status;
  final Map<String, String> fields;
  @override
  String toString() => message;
}

abstract interface class GuestSessionStore {
  Future<String?> read();
  Future<void> write(String token);
  Future<void> clear();
}

class SecureGuestSessionStore implements GuestSessionStore {
  SecureGuestSessionStore(String origin)
    : key = 'seatmap.guest.${base64Url.encode(utf8.encode(origin))}';
  final String key;
  static const _storage = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  String? _webToken;
  // Native credentials use Keychain/encrypted Android storage. The review-only
  // browser session stays in memory, never SharedPreferences/localStorage.
  @override
  Future<String?> read() async => kIsWeb ? _webToken : _storage.read(key: key);
  @override
  Future<void> write(String token) async {
    if (kIsWeb) {
      _webToken = token;
    } else {
      await _storage.write(key: key, value: token);
    }
  }

  @override
  Future<void> clear() async {
    if (kIsWeb) {
      _webToken = null;
    } else {
      await _storage.delete(key: key);
    }
  }
}

class GuestAccountRepository {
  GuestAccountRepository({
    required this.baseUrl,
    http.Client? client,
    GuestSessionStore? store,
    this.requestTimeout = const Duration(seconds: 20),
  }) : _client = client ?? http.Client(),
       _store = store ?? SecureGuestSessionStore(baseUrl);
  final String baseUrl;
  final Duration requestTimeout;
  final http.Client _client;
  final GuestSessionStore _store;
  String? _token;
  bool _loaded = false;
  int _revision = 0;
  Future<void>? _pendingStorage;
  Future<void> Function(Future<void> clearing)? onSessionExpired;
  bool storageClearFailed = false;

  /// Serialize native writes so a sign-out cannot race a previous keychain
  /// write or clear the credentials of a subsequent login.
  Future<T> _storage<T>(Future<T> Function() work) {
    final pending = _pendingStorage;
    final result = pending == null ? work() : pending.then((_) => work());
    _pendingStorage = result.then<void>((_) {}, onError: (Object _) {});
    return result;
  }

  void _requireCurrent(int revision) {
    if (revision != _revision) {
      throw GuestAccountException(
        appStrings.msgPleaseSignIn,
        code: 'SESSION_CHANGED',
      );
    }
  }

  Future<String?> _credential(int revision) async {
    if (!_loaded) {
      final token = await _storage(_store.read);
      _requireCurrent(revision);
      _token = token;
      _loaded = true;
    }
    return _token;
  }

  Future<void> _expired(int revision) async {
    _requireCurrent(revision);
    final clear = forgetSession();
    await (onSessionExpired?.call(clear) ?? clear);
  }

  Future<dynamic> _request(
    String path, {
    String method = 'GET',
    Map<String, dynamic>? body,
    bool authenticated = true,
    String? restaurantId,
  }) async {
    final revision = _revision;
    final request = http.Request(
      method,
      Uri.parse(
        restaurantId == null
            ? '$baseUrl/api/v1/guest/$path'
            : '$baseUrl/api/v1/restaurants/${Uri.encodeComponent(restaurantId)}/waitlist$path',
      ),
    );
    request.followRedirects = false;
    request.headers.addAll({
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    });
    if (authenticated) {
      final token = await _credential(revision);
      _requireCurrent(revision);
      if (token == null) {
        await _expired(revision);
        throw GuestAccountException(
          appStrings.msgPleaseSignIn,
          status: 401,
          code: 'SESSION_EXPIRED',
        );
      }
      request.headers['Authorization'] = 'Bearer $token';
    }
    if (body != null) request.body = jsonEncode(body);
    http.Response response;
    try {
      // Bound both connecting/waiting for headers and reading the response body.
      // Timing only fromStream leaves login spinning forever if send never ends.
      response = await _client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(requestTimeout);
    } on Exception {
      throw GuestAccountException(
        appStrings.msgCouldNotReachTheServerCheckYourConnection,
      );
    }
    _requireCurrent(revision);
    if (response.statusCode == 401 && authenticated) {
      await _expired(revision);
    }
    dynamic json;
    try {
      json = response.body.isEmpty ? null : jsonDecode(response.body);
    } on FormatException {
      json = null;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final map = json is Map ? json : <String, dynamic>{};
      final fields = <String, String>{};
      if (map['errors'] is Map) {
        for (final entry in (map['errors'] as Map).entries) {
          fields[entry.key.toString().toLowerCase()] = entry.value is List
              ? (entry.value as List).join(' ')
              : entry.value.toString();
        }
      }
      throw GuestAccountException(
        _messageForCode(map['code']?.toString()) ??
            switch (response.statusCode) {
              400 => appStrings.msgCheckTheDetailsYouEntered,
              401 =>
                authenticated
                    ? appStrings.msgYourSessionHasExpiredPleaseSignInAgain
                    : appStrings.msgIncorrectEmailOrPassword,
              404 ||
              503 => appStrings.msgRegistrationAndProfilesAreNotAvailableOnThis,
              409 => appStrings.msgThisEmailCannotBeUsedTrySigningIn,
              429 => appStrings.msgTooManyAttemptsPleaseTryAgainInMinutes,
              _ =>
                appStrings.msgTheServerIsTemporarilyUnavailablePleaseTryLater,
            },
        status: response.statusCode,
        code: map['code']?.toString() ?? '',
        fields: fields,
      );
    }
    // Gate successful payloads here so an HTML proxy response or JSON array
    // becomes a recoverable account error, not an unchecked cast in the UI.
    // Empty responses remain valid for logout/password/delete operations.
    if (response.body.isNotEmpty && json is! Map<String, dynamic>) {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
    return json;
  }

  String? _messageForCode(String? code) => switch (code) {
    'OFFER_EXPIRED' || 'WAITLIST_CLOSED' => appStrings.waitlistExpired,
    'WAITLIST_PAUSED' => appStrings.waitlistUnavailable,
    'TIMES_INVALID' ||
    'DATE_INVALID' ||
    'ZONE_CLOSED' ||
    'PARTY_SIZE' ||
    'NO_SUITABLE_TABLE' => appStrings.waitlistInvalid,
    'VERIFIED_PROFILE_REQUIRED' => appStrings.waitlistLogin,
    'EMAIL_NOT_VERIFIED' => appStrings.emailNotVerified,
    'INVALID_EMAIL_CODE' => appStrings.invalidEmailCode,
    'EMAIL_DELIVERY_FAILED' => appStrings.emailDeliveryFailed,
    'INVALID_CREDENTIALS' => appStrings.invalidCredentials,
    'CURRENT_PASSWORD_REQUIRED' => appStrings.currentPasswordRequired,
    'EMAIL_IN_USE' => appStrings.emailInUse,
    'SESSION_EXPIRED' => appStrings.msgYourSessionHasExpiredPleaseSignInAgain,
    'GUEST_ACCOUNTS_UNAVAILABLE' =>
      appStrings.msgRegistrationAndProfilesAreNotAvailableOnThis,
    'RATE_LIMITED' => appStrings.msgTooManyAttemptsPleaseTryAgainInMinutes,
    _ => null,
  };

  Map<String, dynamic> _requiredObject(dynamic value) {
    if (value is! Map<String, dynamic>) {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
    return value;
  }

  GuestProfile _profile(dynamic value) {
    try {
      return GuestProfile.fromJson(_requiredObject(value));
    } on TypeError {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
  }

  Future<Map<String, dynamic>> waitlistInbox() async =>
      _requiredObject(await _request('waitlist'));

  Future<Map<String, dynamic>> waitlist(
    String restaurantId, {
    String path = '',
    String method = 'GET',
    Map<String, dynamic>? body,
  }) async => _requiredObject(
    await _request(
      path,
      restaurantId: restaurantId,
      method: method,
      body: body,
    ),
  );

  Future<GuestProfile?> restore() async {
    final revision = _revision;
    final token = await _credential(revision);
    _requireCurrent(revision);
    if (token == null) return null;
    return fetchProfile();
  }

  Future<GuestProfile> fetchProfile() async => _profile(await _request('me'));
  Future<GuestProfile> login(String email, String password) async =>
      _authenticate('login', {'email': email.trim(), 'password': password});
  Future<Map<String, dynamic>> register(
    GuestProfile profile,
    String password,
    String confirmation, {
    required bool privacyConsent,
  }) async => _requiredObject(
    await _request(
      'register',
      method: 'POST',
      authenticated: false,
      body: {
        ...profile.toJson(),
        'password': password,
        'confirmPassword': confirmation,
        'privacyConsent': privacyConsent,
      },
    ),
  );

  Future<Map<String, dynamic>> sendEmailCode(
    String email, {
    bool reset = false,
  }) async => _requiredObject(
    await _request(
      reset ? 'password/forgot' : 'email/code',
      method: 'POST',
      authenticated: false,
      body: {'email': email.trim()},
    ),
  );

  Future<GuestProfile> verifyEmail(String challengeId, String code) =>
      _authenticate('email/verify', {'challengeId': challengeId, 'code': code});

  Future<void> resetPassword(
    String challengeId,
    String code,
    String password,
    String confirmation,
  ) async {
    final revision = _revision;
    await _request(
      'password/reset',
      method: 'POST',
      authenticated: false,
      body: {
        'challengeId': challengeId,
        'code': code,
        'newPassword': password,
        'confirmPassword': confirmation,
      },
    );
    _requireCurrent(revision);
    await forgetSession();
  }

  Future<GuestProfile> _authenticate(
    String path,
    Map<String, dynamic> body,
  ) async {
    final revision = ++_revision;
    final result = _requiredObject(
      await _request(path, method: 'POST', body: body, authenticated: false),
    );
    final token = result['token'];
    if (token is! String || token.length < 32 || result['profile'] is! Map) {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
    // Validate the profile before persisting credentials: a broken payload must
    // not leave a durable session behind when the UI reports login failed.
    final profile = _profile(result['profile']);
    if (profile.id?.trim().isNotEmpty != true) {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
    _requireCurrent(revision);
    await _storage(() async {
      _requireCurrent(revision);
      await _store.write(token);
    });
    _requireCurrent(revision);
    _token = token;
    _loaded = true;
    storageClearFailed = false;
    return profile;
  }

  Future<GuestProfile> update(
    GuestProfile profile, {
    String? currentPassword,
  }) async => _profile(
    _requiredObject(
      await _request(
        'me',
        method: 'PUT',
        body: {...profile.toJson(), 'currentPassword': ?currentPassword},
      ),
    ),
  );
  Future<void> changePassword(
    String current,
    String password,
    String confirmation,
  ) async {
    final revision = _revision;
    await _request(
      'password',
      method: 'POST',
      body: {
        'currentPassword': current,
        'newPassword': password,
        'confirmPassword': confirmation,
      },
    );
    _requireCurrent(revision);
    await forgetSession();
  }

  Future<void> deleteAccount(String password) async {
    final revision = _revision;
    await _request('me', method: 'DELETE', body: {'currentPassword': password});
    _requireCurrent(revision);
    await forgetSession();
  }

  Future<void> logout() async {
    // Capture only the outgoing token. A failed, late or unauthorized revoke
    // must never clear credentials belonging to a later account.
    final saved = _token;
    final readSaved = !_loaded;
    _invalidate();
    await _storage(() async {
      var token = saved;
      if (readSaved) {
        try {
          token = await _store.read();
        } catch (_) {
          // Local deletion still takes priority when the token is unreadable.
        }
      }
      if (token != null) unawaited(_revoke(token));
      await _clear();
    });
  }

  Future<void> _revoke(String token) async {
    try {
      final request =
          http.Request('POST', Uri.parse('$baseUrl/api/v1/guest/logout'))
            ..followRedirects = false
            ..headers['Authorization'] = 'Bearer $token';
      final response = await _client.send(request).timeout(requestTimeout);
      await response.stream.drain<void>().timeout(requestTimeout);
    } catch (_) {
      // The server may be unreachable. Never restore the local session.
    }
  }

  void _invalidate() {
    _revision++;
    _token = null;
    _loaded = true;
  }

  Future<void> _clear() async {
    try {
      await _store.clear();
      storageClearFailed = false;
    } catch (_) {
      storageClearFailed = true;
    }
  }

  Future<void> forgetSession() {
    _invalidate();
    return _storage(_clear);
  }

  void close() {
    _invalidate();
    _client.close();
  }
}
