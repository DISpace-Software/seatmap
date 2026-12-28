import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../core/ekipo_api.dart';
import '../core/ekipo_store.dart';
import 'staff_login.dart';

/// Each attempt owns its own HTTP client. A failed restore or a delayed command
/// from the previous employee must not accompany the next employee's login.
class ServerEntry extends StatefulWidget {
  final String url, tenant;
  final Widget Function(EkipoStore, VoidCallback) workspace;
  final EkipoApi Function()? createApi;
  const ServerEntry({
    super.key,
    required this.url,
    required this.tenant,
    required this.workspace,
    this.createApi,
  });

  @override
  State<ServerEntry> createState() => _ServerEntryState();
}

class _ServerEntryState extends State<ServerEntry> {
  final _storage = const FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  EkipoApi? _api;
  EkipoStore? _store;
  bool _busy = true;
  bool _english = false;
  LoginIssue? _issue;
  String get _key => 'ekipo.session.${widget.url}.${widget.tenant}';
  EkipoApi _newApi() =>
      widget.createApi?.call() ?? EkipoApi(widget.url, widget.tenant);

  @override
  void initState() {
    super.initState();
    unawaited(_restore());
  }

  Future<void> _restore() async {
    try {
      if (widget.url.isEmpty || widget.tenant.isEmpty) {
        _issue = LoginIssue.configuration;
        return;
      }
      final api = _newApi();
      _api = api;
      if (!kIsWeb) api.token = await _storage.read(key: _key);
      if (mounted && api.token != null) await _open(api, remember: false);
    } on ArgumentError {
      _issue = LoginIssue.configuration;
    } catch (e) {
      if (e is EkipoApiException && e.status == 401) {
        _issue = LoginIssue.expired;
        await _forget();
      } else {
        _issue = e is PlatformException
            ? LoginIssue.storage
            : LoginIssue.restore;
      }
    } finally {
      if (_store == null) _release();
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _open(EkipoApi api, {required bool remember}) async {
    final store = EkipoStore();
    try {
      await store.connect(api);
      if (!mounted) return;
      if (_english) await store.setLanguage('en');
      if (remember && !kIsWeb) {
        await _storage.write(key: _key, value: api.token);
      }
      if (!mounted) return;
      _store = store;
      store.addListener(_sessionChanged);
    } finally {
      if (_store != store) store.dispose();
    }
  }

  void _sessionChanged() {
    final source = _store;
    if (source?.sessionExpired == true) {
      scheduleMicrotask(() {
        if (mounted && source == _store) unawaited(_logout());
      });
    }
  }

  Future<void> _login(String email, String password) async {
    if (_busy || _issue == LoginIssue.configuration) return;
    setState(() {
      _busy = true;
      _issue = null;
    });
    try {
      final api = _newApi();
      _api = api;
      final result = await api.request('POST', '/api/admin/login', {
        'email': email.trim(),
        'password': password,
      });
      if (!mounted) return;
      final token = result['token'];
      if (token is! String || token.isEmpty) throw const FormatException();
      api.token = token;
      await _open(api, remember: true);
    } catch (error) {
      _issue = switch (error) {
        PlatformException() => LoginIssue.storage,
        EkipoApiException(status: 401) => LoginIssue.credentials,
        EkipoApiException(status: 403) => LoginIssue.denied,
        EkipoApiException(status: 429) => LoginIssue.limited,
        _ => LoginIssue.network,
      };
      final token = _api?.token;
      _release();
      if (token != null) unawaited(_revoke(token));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _forget() async {
    try {
      if (!kIsWeb) await _storage.delete(key: _key);
    } catch (_) {
      _issue = LoginIssue.storage;
    }
  }

  Future<void> _revoke(String token) async {
    // The EKIPO-only service exposes /api/ekipo/logout, not the admin route.
    final revoker = _newApi()..token = token;
    try {
      await revoker.request('POST', '/api/ekipo/logout');
    } catch (_) {
      // Never restore local credentials after an offline logout.
    } finally {
      revoker.close();
    }
  }

  Future<void> _logout() async {
    if (_busy || _store == null) return;
    _busy = true;
    final token = _api?.token;
    final expired = _store!.sessionExpired;
    _english = _store!.language == 'en';
    _release();
    setState(() => _issue = expired ? LoginIssue.expired : null);
    if (!expired && token != null) unawaited(_revoke(token));
    await _forget();
    if (mounted) setState(() => _busy = false);
  }

  void _release() {
    _store?.removeListener(_sessionChanged);
    _store?.dispose();
    _store = null;
    _api?.token = null;
    _api?.close();
    _api = null;
  }

  @override
  void dispose() {
    _release();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _store != null
      ? widget.workspace(_store!, _logout)
      : StaffLogin(
          tenant: widget.tenant,
          busy: _busy,
          issue: _issue,
          english: _english,
          onLanguage: () => setState(() => _english = !_english),
          onLogin: _login,
          onRetry: () {
            if (_busy) return;
            setState(() {
              _busy = true;
              _issue = null;
            });
            unawaited(_restore());
          },
        );
}
