import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../brand/ekipo_brand.dart';
import '../core/ekipo_api.dart';
import '../core/ekipo_store.dart';

/// Tokens belong in Keychain/Keystore, never the demo SharedPreferences document.
/// Browser review keeps its token in memory only.
class ServerEntry extends StatefulWidget {
  final String url, tenant;
  final Widget Function(EkipoStore, VoidCallback) workspace;
  const ServerEntry({
    super.key,
    required this.url,
    required this.tenant,
    required this.workspace,
  });
  @override
  State<ServerEntry> createState() => _ServerEntryState();
}

class _ServerEntryState extends State<ServerEntry> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _storage = const FlutterSecureStorage();
  EkipoApi? _api;
  EkipoStore? _store;
  bool _busy = true;
  String? _error;
  String get _key => 'ekipo.session.${widget.url}.${widget.tenant}';
  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    try {
      if (widget.url.isEmpty || widget.tenant.isEmpty) {
        throw StateError('Configure EKIPO_API_URL and EKIPO_TENANT_ID');
      }
      _api = EkipoApi(widget.url, widget.tenant);
      if (!kIsWeb) _api!.token = await _storage.read(key: _key);
      if (_api!.token != null) await _open();
    } catch (e) {
      if (e is EkipoApiException && e.status == 401) {
        _api?.token = null;
        if (!kIsWeb) await _storage.delete(key: _key);
      }
      _error = e is PlatformException
          ? 'Защитеното хранилище не е достъпно. Проверете подписването на приложението.'
          : 'Връзката не е готова. Проверете конфигурацията или влезте отново.';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _open() async {
    final store = EkipoStore();
    try {
      await store.connect(_api!);
    } catch (_) {
      store.dispose();
      rethrow;
    }
    if (!mounted) {
      store.dispose();
      return;
    }
    _store = store;
    store.addListener(_sessionChanged);
  }

  void _sessionChanged() {
    if (_store?.sessionExpired == true) {
      scheduleMicrotask(() {
        if (mounted) _logout();
      });
    }
  }

  Future<void> _login() async {
    if (_busy || _api == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await _api!.request('POST', '/api/admin/login', {
        'email': _email.text.trim(),
        'password': _password.text,
      });
      _api!.token = result['token'] as String;
      await _open();
      if (!kIsWeb) await _storage.write(key: _key, value: _api!.token);
      _password.clear();
    } catch (_) {
      _store?.removeListener(_sessionChanged);
      _store?.dispose();
      _store = null;
      _api?.token = null;
      _error = 'Неуспешен вход. Проверете данните и връзката със сървъра.';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _logout() async {
    if (_busy) return;
    _busy = true;
    final oldToken = _api?.token;
    _api?.token = null;
    _store?.removeListener(_sessionChanged);
    _store?.dispose();
    _store = null;
    if (mounted) setState(() {});
    try {
      if (!kIsWeb) await _storage.delete(key: _key);
      if (oldToken != null) {
        // Revoke only the captured session, independently of any later login.
        final revoker = EkipoApi(widget.url, widget.tenant)..token = oldToken;
        try {
          await revoker.request('POST', '/api/admin/logout');
        } catch (_) {
          /* Local logout is immediate even while offline. */
        } finally {
          revoker.close();
        }
      }
    } catch (_) {
      _error = 'Локалната сесия не можа да бъде изтрита. Опитайте отново.';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _store?.removeListener(_sessionChanged);
    _store?.dispose();
    _api?.close();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_store != null) return widget.workspace(_store!, _logout);
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff7954c5)),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          contentPadding: const EdgeInsets.symmetric(
            horizontal: 18,
            vertical: 18,
          ),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(16),
            borderSide: const BorderSide(color: Color(0xffe6e1ef)),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(16),
            borderSide: const BorderSide(color: Color(0xffe6e1ef)),
          ),
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            minimumSize: const Size.fromHeight(52),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
        ),
      ),
      home: Scaffold(
        backgroundColor: const Color(0xfff5f3f9),
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.all(28),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const EkipoBrand(size: 64),
                    const SizedBox(height: 12),
                    const Text(
                      'Влезте със служебния си профил. Достъпът до ресторанта се определя от управляващия.',
                    ),
                    const SizedBox(height: 28),
                    TextField(
                      controller: _email,
                      enabled: !_busy,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autocorrect: false,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(
                        labelText: 'Служебен имейл',
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: _password,
                      enabled: !_busy,
                      obscureText: true,
                      textInputAction: TextInputAction.done,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _login(),
                      decoration: const InputDecoration(labelText: 'Парола'),
                    ),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        child: Text(
                          _error!,
                          style: const TextStyle(color: Colors.red),
                        ),
                      ),
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: _busy || _api == null ? null : _login,
                      child: Text(_busy ? 'Свързване…' : 'Вход'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
