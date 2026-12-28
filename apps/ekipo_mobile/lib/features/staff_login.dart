import 'package:material_ui/material_ui.dart';

import '../brand/ekipo_brand.dart';
import '../brand/restaurant_identity.dart';
import '../ui/brand_panel.dart';
import '../ui/ekipo_theme.dart';

enum LoginIssue {
  credentials(
    'Проверете служебния имейл и паролата.',
    'Check your work email and password.',
  ),
  denied(
    'Нямате достъп до този ресторант. Свържете се с управителя.',
    'Ask your manager for access to this restaurant.',
  ),
  expired(
    'Сесията изтече. Влезте отново.',
    'Your session expired. Sign in again.',
  ),
  limited(
    'Твърде много опити. Опитайте след малко.',
    'Too many attempts. Try again in a moment.',
  ),
  restore(
    'Не успяхме да възстановим сесията. Проверете връзката.',
    'Could not restore your session. Check your connection.',
  ),
  network(
    'Не успяхме да се свържем. Проверете интернет връзката и опитайте отново.',
    'Could not connect. Check your connection and try again.',
  ),
  storage(
    'Защитеното хранилище не е достъпно. Проверете устройството.',
    'Secure storage is unavailable. Check your device.',
  ),
  configuration(
    'Няма настроен ресторант. Свържете се с управителя.',
    'Restaurant not configured. Contact your manager.',
  );

  final String bg, en;
  const LoginIssue(this.bg, this.en);
}

class StaffLogin extends StatefulWidget {
  const StaffLogin({
    super.key,
    required this.tenant,
    required this.busy,
    required this.issue,
    required this.english,
    required this.onLanguage,
    required this.onLogin,
    required this.onRetry,
  });
  final String tenant;
  final bool busy, english;
  final LoginIssue? issue;
  final VoidCallback onLanguage, onRetry;
  final Future<void> Function(String, String) onLogin;

  @override
  State<StaffLogin> createState() => _StaffLoginState();
}

class _StaffLoginState extends State<StaffLogin> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed && !_hidden) {
      setState(() => _hidden = true);
    }
  }

  @override
  void didUpdateWidget(StaffLogin oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.busy &&
        !widget.busy &&
        widget.issue == LoginIssue.credentials) {
      _password.clear();
    }
  }

  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _hidden = true;
  String t(String bg, String en) => widget.english ? en : bg;
  bool get _enabled => !widget.busy && widget.issue != LoginIssue.configuration;

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _password.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_enabled || !_form.currentState!.validate()) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _hidden = true);
    await widget.onLogin(_email.text, _password.text);
  }

  @override
  Widget build(BuildContext context) {
    final restaurant = widget.tenant == 'casa-di-fratelli'
        ? 'Casa di Fratelli'
        : widget.tenant;
    return MaterialApp(
      title: 'EKIPO',
      debugShowCheckedModeBanner: false,
      locale: Locale(widget.english ? 'en' : 'bg'),
      supportedLocales: const [Locale('bg'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: lightTheme,
      darkTheme: darkTheme,
      home: Scaffold(
        body: SafeArea(
          child: LayoutBuilder(
            builder: (context, box) {
              final colors = Theme.of(context).colorScheme;
              final wide =
                  box.maxWidth >= 820 &&
                  box.maxHeight >= 480 &&
                  restaurant.isNotEmpty;
              final header = Row(
                children: [
                  const Expanded(child: EkipoBrand(size: 40, animate: true)),
                  const SizedBox(width: 8),
                  TextButton.icon(
                    onPressed: widget.busy ? null : widget.onLanguage,
                    icon: const Icon(Icons.language_rounded, size: 19),
                    label: Text(
                      t('EN', 'BG'),
                      semanticsLabel: t('English', 'Български'),
                    ),
                    style: TextButton.styleFrom(
                      backgroundColor: colors.primaryContainer,
                      foregroundColor: colors.onPrimaryContainer,
                      minimumSize: const Size(72, 46),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                    ),
                  ),
                ],
              );
              final identity = BrandPanel(
                child: SizedBox(
                  width: double.infinity,
                  height: wide ? 445 : 138,
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 18),
                      child: RestaurantIdentity(
                        name: restaurant,
                        featured: true,
                      ),
                    ),
                  ),
                ),
              );
              final form = AutofillGroup(
                onDisposeAction: AutofillContextAction.cancel,
                child: Form(
                  key: _form,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      header,
                      const SizedBox(height: 26),
                      if (!wide && restaurant.isNotEmpty) ...[
                        identity,
                        const SizedBox(height: 26),
                      ],
                      Semantics(
                        header: true,
                        child: Text(
                          t('Вход за екипа', 'Team sign-in'),
                          style: const TextStyle(
                            fontSize: 27,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -.6,
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                      TextFormField(
                        controller: _email,
                        enabled: _enabled,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autocorrect: false,
                        enableSuggestions: false,
                        autofillHints: const [AutofillHints.username],
                        decoration: InputDecoration(
                          labelText: t('Служебен имейл', 'Work email'),
                          prefixIcon: const Icon(Icons.mail_outline_rounded),
                        ),
                        validator: (raw) {
                          final value = raw?.trim() ?? '';
                          if (!RegExp(r'^[^\s@]+@[^\s@]+$').hasMatch(value)) {
                            return t(
                              'Въведете валиден имейл.',
                              'Enter a valid email address.',
                            );
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _password,
                        enabled: _enabled,
                        obscureText: _hidden,
                        enableIMEPersonalizedLearning: false,
                        textInputAction: TextInputAction.done,
                        autofillHints: const [AutofillHints.password],
                        autocorrect: false,
                        enableSuggestions: false,
                        onFieldSubmitted: (_) => _submit(),
                        validator: (value) => value == null || value.isEmpty
                            ? t('Въведете парола.', 'Enter your password.')
                            : null,
                        decoration: InputDecoration(
                          labelText: t('Парола', 'Password'),
                          prefixIcon: const Icon(Icons.lock_outline_rounded),
                          suffixIcon: IconButton(
                            onPressed: _enabled
                                ? () => setState(() => _hidden = !_hidden)
                                : null,
                            tooltip: _hidden
                                ? t('Покажи паролата', 'Show password')
                                : t('Скрий паролата', 'Hide password'),
                            icon: Icon(
                              _hidden
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                          ),
                        ),
                      ),
                      if (widget.issue case final issue?) ...[
                        const SizedBox(height: 16),
                        Semantics(
                          liveRegion: true,
                          child: Text(
                            t(issue.bg, issue.en),
                            style: TextStyle(
                              color: colors.error,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        if (issue == LoginIssue.restore)
                          TextButton(
                            onPressed: widget.busy ? null : widget.onRetry,
                            child: Text(
                              t('Възстанови сесията', 'Retry saved session'),
                            ),
                          ),
                      ],
                      const SizedBox(height: 22),
                      FilledButton.icon(
                        onPressed: _enabled ? _submit : null,
                        style: FilledButton.styleFrom(
                          minimumSize: const Size.fromHeight(55),
                        ),
                        iconAlignment: IconAlignment.end,
                        icon: widget.busy
                            ? const SizedBox.square(
                                dimension: 18,
                                child: CircularProgressIndicator.adaptive(
                                  strokeWidth: 2,
                                ),
                              )
                            : const Icon(Icons.arrow_forward_rounded, size: 20),
                        label: Text(
                          widget.busy
                              ? t('Свързване…', 'Connecting…')
                              : t('Вход', 'Sign in'),
                          style: const TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(height: 18),
                      Text(
                        t(
                          'Нямате профил? Обърнете се към управителя на ресторанта.',
                          'Need an account? Ask your restaurant manager.',
                        ),
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: colors.onSurfaceVariant,
                          fontSize: 14,
                          height: 1.45,
                        ),
                      ),
                    ],
                  ),
                ),
              );
              return Center(
                child: SingleChildScrollView(
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.onDrag,
                  padding: const EdgeInsets.all(22),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: wide ? 908 : 410),
                    child: wide
                        ? Row(
                            children: [
                              Expanded(child: identity),
                              const SizedBox(width: 48),
                              Expanded(child: form),
                            ],
                          )
                        : form,
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}
