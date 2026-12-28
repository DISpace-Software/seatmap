part of 'account_screens.dart';

final _emailPattern = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

String? _emailError(BuildContext context, String? raw) =>
    _emailPattern.hasMatch(raw?.trim() ?? '')
    ? null
    : context.l10n.msgEnterAValidEmail;

Future<bool> _validateAccountForm(GlobalKey<FormState> key) async {
  final invalid = key.currentState!.validateGranularly();
  if (invalid.isEmpty) return true;
  await _revealField(invalid.first.context);
  return false;
}

Future<void> _revealField(BuildContext context) async {
  if (context.mounted) {
    await Scrollable.ensureVisible(
      context,
      duration: reduceSeatMapMotion(context)
          ? Duration.zero
          : const Duration(milliseconds: 170),
      alignment: 0.15,
      curve: Curves.easeOutCubic,
    );
  }
}

/// Keep Back available above long forms and keep every field mounted for native
/// autofill. A submitted credential must settle before dismissing its route.
class _AccountFrame extends StatelessWidget {
  const _AccountFrame({
    required this.title,
    required this.subtitle,
    required this.children,
    required this.busy,
    this.login = false,
  });
  final String title, subtitle;
  final List<Widget> children;
  final bool busy, login;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final keyboard = MediaQuery.viewInsetsOf(context).bottom > 0;
    final narrow = MediaQuery.sizeOf(context).width < 365;
    final canGoBack = Navigator.canPop(context);
    return PopScope(
      canPop: !busy,
      child: Scaffold(
        body: SafeArea(
          minimum: EdgeInsets.only(
            top: topInset(context),
            bottom: keyboard ? 0 : bottomInset(context),
          ),
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: login ? 486 : 564),
              child: Column(
                children: [
                  SizedBox(
                    height: keyboard ? 48 : 64,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        if (canGoBack)
                          Align(
                            alignment: Alignment.centerLeft,
                            child: IconButton(
                              tooltip: context.l10n.msgBack,
                              onPressed: busy
                                  ? null
                                  : () => Navigator.maybePop(context),
                              icon: const Icon(
                                Icons.arrow_back_ios_new_rounded,
                                size: 20,
                              ),
                            ),
                          ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 50),
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const SeatMapMark(width: 43),
                                const SizedBox(width: 10),
                                Text(
                                  'SeatMap',
                                  style: theme.textTheme.titleLarge?.copyWith(
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: SingleChildScrollView(
                      keyboardDismissBehavior:
                          ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: EdgeInsets.fromLTRB(
                        narrow ? 16 : 24,
                        keyboard ? 8 : 18,
                        narrow ? 16 : 24,
                        28,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Semantics(
                            header: true,
                            child: Text(
                              title,
                              style: theme.textTheme.headlineMedium?.copyWith(
                                fontSize: narrow ? 25 : 30,
                                height: 1.15,
                              ),
                            ),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            subtitle,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(height: 22),
                          ...children,
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Failure extends StatelessWidget {
  const _Failure(this.message);
  final String? message;

  @override
  Widget build(BuildContext context) {
    if (message == null) return const SizedBox.shrink();
    final color = Theme.of(context).colorScheme.error;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(14),
        margin: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          color: color.withValues(alpha: .09),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.error_outline, size: 20, color: color),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                message!,
                style: TextStyle(color: color, height: 1.45),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Widget _section(String title) => Padding(
  padding: const EdgeInsets.only(top: 8, bottom: 14),
  child: Semantics(
    header: true,
    child: Text(
      title,
      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
    ),
  ),
);

/// Avoid accidental password-manager prompts for interrupted flows. The system
/// is invited to save a credential explicitly only after a successful operation.
class _AccountForm extends StatelessWidget {
  const _AccountForm({required this.form, required this.children});
  final GlobalKey<FormState> form;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Form(
    key: form,
    child: AutofillGroup(
      onDisposeAction: AutofillContextAction.cancel,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    ),
  );
}

class _PasswordField extends StatefulWidget {
  const _PasswordField({
    required this.controller,
    required this.label,
    required this.enabled,
    this.newPassword = false,
    this.confirmation,
    this.onSubmit,
    this.onChanged,
    this.helper,
    this.last = false,
    this.leading = false,
    this.allowAutofill = true,
  });
  final TextEditingController controller;
  final String label;
  final bool newPassword, enabled, last, leading, allowAutofill;
  final TextEditingController? confirmation;
  final VoidCallback? onSubmit, onChanged;
  final String? helper;

  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField>
    with WidgetsBindingObserver {
  bool _hidden = true;
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _focus.addListener(_hideOnBlur);
  }

  void _hideOnBlur() {
    if (!_focus.hasFocus) _hide();
  }

  void _hide() {
    if (!_hidden && mounted) setState(() => _hidden = true);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) _hide();
  }

  @override
  void didUpdateWidget(_PasswordField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!widget.enabled || oldWidget.controller != widget.controller) {
      _hidden = true;
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: TextFormField(
      focusNode: _focus,
      controller: widget.controller,
      enabled: widget.enabled,
      obscureText: _hidden,
      enableSuggestions: false,
      enableIMEPersonalizedLearning: false,
      autocorrect: false,
      smartQuotesType: SmartQuotesType.disabled,
      smartDashesType: SmartDashesType.disabled,
      keyboardType: TextInputType.visiblePassword,
      autofillHints: widget.allowAutofill
          ? [
              widget.newPassword || widget.confirmation != null
                  ? AutofillHints.newPassword
                  : AutofillHints.password,
            ]
          : null,
      maxLength: 128,
      textInputAction: widget.last
          ? TextInputAction.done
          : TextInputAction.next,
      onChanged: (_) => widget.onChanged?.call(),
      onFieldSubmitted: widget.onSubmit == null
          ? null
          : (_) => widget.onSubmit!(),
      decoration: InputDecoration(
        labelText: widget.label,
        counterText: '',
        helperText: widget.helper,
        errorMaxLines: 4,
        helperMaxLines: 4,
        prefixIcon: widget.leading
            ? const Icon(Icons.lock_outline_rounded, size: 20)
            : null,
        suffixIcon: IconButton(
          tooltip: _hidden
              ? context.l10n.msgShowPassword
              : context.l10n.msgHidePassword,
          onPressed: !widget.enabled
              ? null
              : () {
                  if (_hidden) _focus.requestFocus();
                  setState(() => _hidden = !_hidden);
                },
          icon: Icon(
            _hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined,
            size: 21,
          ),
        ),
      ),
      validator: (value) {
        if (value == null || value.isEmpty) {
          return context.l10n.msgEnterYourPassword;
        }
        if (widget.confirmation != null && value != widget.confirmation!.text) {
          return context.l10n.msgPasswordsDoNotMatch;
        }
        if (widget.newPassword && value.length < 12) {
          return context.l10n.msgUseAtLeastCharacters;
        }
        return null;
      },
    ),
  );
}
