part of 'account_screens.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.controller});
  final AppController controller;
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final form = GlobalKey<FormState>();
  final email = TextEditingController(), password = TextEditingController();
  bool busy = false;
  String? error;

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  void _clearError() {
    if (error != null) setState(() => error = null);
  }

  Future<void> _open(Widget page) async {
    if (busy) return;
    FocusScope.of(context).unfocus();
    password.clear();
    _clearError();
    TextInput.finishAutofillContext(shouldSave: false);
    setState(() => busy = true);
    try {
      final result = await Navigator.push<bool>(
        context,
        MaterialPageRoute(builder: (_) => page),
      );
      if (mounted && result == true && widget.controller.isLoggedIn) {
        Navigator.pop(context, true);
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _login({bool demo = false}) async {
    if (busy) return;
    if (demo && widget.controller.demoMode) {
      email.text = 'demo@seatmap.app';
      password.text = 'SeatMap2026!';
    }
    if (!await _validateAccountForm(form) || !mounted || busy) return;
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final success = await widget.controller.login(
        email.text.trim(),
        password.text,
      );
      if (!mounted) return;
      if (success) {
        TextInput.finishAutofillContext(
          shouldSave: !widget.controller.demoMode,
        );
        Navigator.pop(context, true);
      } else {
        password.clear();
        setState(() => error = context.l10n.msgIncorrectEmailOrPassword);
      }
    } catch (e) {
      if (!mounted) return;
      if (e is GuestAccountException && e.code == 'EMAIL_NOT_VERIFIED') {
        password.clear();
        TextInput.finishAutofillContext(shouldSave: false);
        final verified = await Navigator.push<bool>(
          context,
          MaterialPageRoute(
            builder: (_) => EmailCodeScreen(
              controller: widget.controller,
              email: email.text.trim(),
            ),
          ),
        );
        if (mounted && verified == true) Navigator.pop(context, true);
      } else {
        if (e is GuestAccountException &&
            (e.status == 401 || e.code == 'INVALID_CREDENTIALS')) {
          password.clear();
        }
        setState(() => error = accountError(e));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final demo = widget.controller.demoMode;
    final strings = context.l10n;
    final colors = Theme.of(context).colorScheme;
    return _AccountFrame(
      title: strings.msgYourTableIsWaiting.replaceAll('\n', ' '),
      subtitle: strings.msgEnterTheEmailAndPasswordForYourSeatMap,
      login: true,
      busy: busy,
      children: [
        _AccountForm(
          form: form,
          children: [
            TextFormField(
              controller: email,
              enabled: !busy,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              enableSuggestions: false,
              autofillHints: demo ? null : const [AutofillHints.username],
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Email',
                errorMaxLines: 3,
                prefixIcon: Icon(Icons.alternate_email_rounded, size: 20),
              ),
              onChanged: (_) => _clearError(),
              validator: (raw) => _emailError(context, raw),
            ),
            const SizedBox(height: 16),
            _PasswordField(
              controller: password,
              label: strings.msgPassword,
              enabled: !busy,
              last: true,
              leading: true,
              onSubmit: _login,
              onChanged: _clearError,
              allowAutofill: !demo,
            ),
          ],
        ),
        if (!demo)
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: busy
                  ? null
                  : () => _open(
                      EmailCodeScreen(
                        controller: widget.controller,
                        email: email.text.trim(),
                        reset: true,
                        onRecovered: (address) {
                          if (mounted) email.text = address;
                        },
                      ),
                    ),
              child: Text(strings.forgotPassword),
            ),
          ),
        _Failure(error),
        const SizedBox(height: 10),
        PrimaryButton(
          label: strings.msgSignIn,
          loading: busy,
          onPressed: _login,
        ),
        const SizedBox(height: 20),
        if (demo)
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: colors.outlineVariant),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  strings.msgTESTACCOUNT,
                  style: TextStyle(
                    color: colors.primary,
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  strings.msgDemoSignInWorksOnlyOnThisDevice,
                  style: TextStyle(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 8),
                TextButton(
                  onPressed: busy ? null : () => _login(demo: true),
                  child: Text(strings.msgSignInToTheTestAccount),
                ),
              ],
            ),
          )
        else
          OutlinedButton(
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(50),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
            onPressed: busy
                ? null
                : () => _open(RegisterScreen(controller: widget.controller)),
            child: Text(
              strings.msgNoAccountSignUp,
              textAlign: TextAlign.center,
            ),
          ),
        const SizedBox(height: 18),
        Text(
          strings.msgYouCanBrowseRestaurantsAndTablesWithoutSigning,
          textAlign: TextAlign.center,
          style: TextStyle(
            color: colors.onSurfaceVariant,
            height: 1.5,
            fontSize: 13,
          ),
        ),
      ],
    );
  }
}
