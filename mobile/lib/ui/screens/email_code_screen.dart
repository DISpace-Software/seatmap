part of 'account_screens.dart';

class EmailCodeScreen extends StatefulWidget {
  const EmailCodeScreen({
    super.key,
    required this.controller,
    required this.email,
    this.challenge,
    this.reset = false,
    this.onRecovered,
  });
  final AppController controller;
  final String email;
  final Map<String, dynamic>? challenge;
  final bool reset;
  final ValueChanged<String>? onRecovered;
  @override
  State<EmailCodeScreen> createState() => _EmailCodeScreenState();
}

class _EmailCodeScreenState extends State<EmailCodeScreen> {
  final form = GlobalKey<FormState>();
  late final email = TextEditingController(text: widget.email);
  final code = TextEditingController(),
      password = TextEditingController(),
      confirmation = TextEditingController();
  final _codeFocus = FocusNode();
  final _emailFocus = FocusNode();
  final _remaining = ValueNotifier<int>(0);
  String? challengeId, error;
  bool busy = false, complete = false;
  Timer? timer;

  @override
  void initState() {
    super.initState();
    if (widget.challenge != null) _accept(widget.challenge!);
  }

  void _accept(Map<String, dynamic> result) {
    final id = result['challengeId'];
    if (id is! String || id.trim().isEmpty) {
      error = appStrings.msgTheServerReturnedIncompleteAccountDetails;
      return;
    }
    challengeId = id;
    code.clear();
    timer?.cancel();
    final delay = result['resendAfterSeconds'];
    final seconds = delay is num && delay.isFinite && delay >= 0
        ? delay.ceil()
        : 60;
    _remaining.value = seconds;
    if (seconds > 0) {
      // Timer.tick accounts for skipped callbacks when returning from Mail.
      // Rebuild only the resend control, never the active password fields.
      timer = Timer.periodic(const Duration(seconds: 1), (tick) {
        final left = seconds - tick.tick;
        if (left <= 0) tick.cancel();
        _remaining.value = left < 0 ? 0 : left;
      });
    }
    _codeFocus.requestFocus();
  }

  @override
  void dispose() {
    timer?.cancel();
    _remaining.dispose();
    _codeFocus.dispose();
    _emailFocus.dispose();
    for (final controller in [email, code, password, confirmation]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _editAddress() {
    if (busy) return;
    timer?.cancel();
    _remaining.value = 0;
    TextInput.finishAutofillContext(shouldSave: false);
    code.clear();
    password.clear();
    confirmation.clear();
    setState(() {
      challengeId = null;
      error = null;
    });
    _emailFocus.requestFocus();
  }

  Future<void> _send() async {
    if (busy || _remaining.value > 0) return;
    if (challengeId == null && !form.currentState!.validate()) return;
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.controller.accounts.sendEmailCode(
        email.text.trim(),
        reset: widget.reset,
      );
      if (mounted) setState(() => _accept(result));
    } catch (e) {
      if (mounted) setState(() => error = accountError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _verify() async {
    if (busy ||
        challengeId == null ||
        !await _validateAccountForm(form) ||
        !mounted ||
        busy ||
        challengeId == null) {
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (widget.reset) {
        await widget.controller.resetPassword(
          challengeId!,
          code.text,
          password.text,
          confirmation.text,
        );
        if (!mounted) return;
        TextInput.finishAutofillContext();
        timer?.cancel();
        password.clear();
        confirmation.clear();
        code.clear();
        widget.onRecovered?.call(email.text.trim());
        setState(() => complete = true);
      } else {
        await widget.controller.verifyEmail(challengeId!, code.text);
        if (mounted) Navigator.pop(context, true);
      }
    } catch (e) {
      if (mounted) {
        if (e is GuestAccountException && e.code == 'INVALID_EMAIL_CODE') {
          code.clear();
          _codeFocus.requestFocus();
        }
        setState(() => error = accountError(e));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.l10n;
    final sent = challengeId != null;
    return _AccountFrame(
      busy: busy,
      title: widget.reset
          ? strings.resetPasswordTitle
          : strings.verifyEmailTitle,
      subtitle: complete
          ? strings.passwordResetComplete
          : sent
          ? strings.emailCodeSent(email.text.trim())
          : widget.reset
          ? strings.resetEmailIntro
          : strings.verifyEmailIntro,
      children: complete
          ? [
              Icon(
                Icons.check_circle_outline_rounded,
                color: Theme.of(context).colorScheme.primary,
                size: 60,
              ),
              const SizedBox(height: 24),
              PrimaryButton(
                label: strings.msgSignIn,
                onPressed: () => Navigator.maybePop(context),
              ),
            ]
          : [
              _AccountForm(
                form: form,
                children: [
                  if (!sent)
                    TextFormField(
                      key: const ValueKey('recovery-address'),
                      controller: email,
                      focusNode: _emailFocus,
                      enabled: !busy,
                      enableSuggestions: false,
                      autocorrect: false,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.done,
                      onFieldSubmitted: (_) => _send(),
                      autofillHints: const [AutofillHints.email],
                      decoration: const InputDecoration(
                        labelText: 'Email',
                        errorMaxLines: 3,
                        prefixIcon: Icon(Icons.mail_outline, size: 21),
                      ),
                      validator: (raw) => _emailError(context, raw),
                    )
                  else ...[
                    LayoutBuilder(
                      builder: (context, box) {
                        final scaled = MediaQuery.textScalerOf(context)
                            .scale(23);
                        final spacing = ((box.maxWidth - 44 - scaled * 4.5) / 6)
                            .clamp(0.0, 12.0);
                        return TextFormField(
                          key: const ValueKey('verification-code'),
                          controller: code,
                          focusNode: _codeFocus,
                          enabled: !busy,
                          keyboardType: TextInputType.number,
                          textInputAction: widget.reset
                              ? TextInputAction.next
                              : TextInputAction.done,
                          onFieldSubmitted: widget.reset
                              ? null
                              : (_) => _verify(),
                          autofillHints: const [AutofillHints.oneTimeCode],
                          autocorrect: false,
                          enableIMEPersonalizedLearning: false,
                          enableSuggestions: false,
                          inputFormatters: [
                            FilteringTextInputFormatter.digitsOnly,
                            LengthLimitingTextInputFormatter(6),
                          ],
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 23,
                            letterSpacing: spacing,
                            fontWeight: FontWeight.w700,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                          decoration: InputDecoration(
                            labelText: strings.emailCodeLabel,
                            floatingLabelBehavior: FloatingLabelBehavior.always,
                            labelStyle: Theme.of(context).textTheme.bodyLarge,
                            helperText: strings.emailCodeExpiry,
                            helperMaxLines: 4,
                            errorMaxLines: 4,
                          ),
                          validator: (value) =>
                              RegExp(r'^\d{6}$').hasMatch(value ?? '')
                              ? null
                              : strings.invalidEmailCode,
                        );
                      },
                    ),
                    if (widget.reset) ...[
                      const SizedBox(height: 22),
                      _PasswordField(
                        controller: password,
                        label: strings.msgNewPassword,
                        enabled: !busy,
                        newPassword: true,
                        helper: strings.passwordLengthHint,
                      ),
                      _PasswordField(
                        controller: confirmation,
                        label: strings.confirmNewPassword,
                        enabled: !busy,
                        confirmation: password,
                        last: true,
                        onSubmit: _verify,
                      ),
                    ],
                  ],
                ],
              ),
              _Failure(error),
              const SizedBox(height: 18),
              PrimaryButton(
                label: !sent
                    ? strings.sendEmailCode
                    : widget.reset
                    ? strings.resetPasswordTitle
                    : strings.verifyEmailTitle,
                loading: busy,
                onPressed: sent ? _verify : _send,
              ),
              if (sent) ...[
                const SizedBox(height: 12),
                ValueListenableBuilder<int>(
                  valueListenable: _remaining,
                  builder: (_, seconds, _) => TextButton(
                    onPressed: busy || seconds > 0 ? null : _send,
                    child: Text(
                      seconds > 0
                          ? strings.resendIn(seconds.toString())
                          : strings.resendEmailCode,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: busy ? null : _editAddress,
                  child: Text(strings.changeEmailAddress),
                ),
              ],
            ],
    );
  }
}
