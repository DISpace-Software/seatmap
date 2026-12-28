import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../data/guest_account_repository.dart';
import '../../domain/models.dart';
import '../../l10n/language.dart';
import '../../state/app_controller.dart';
import '../components.dart';
import '../motion.dart';

part 'account_form_widgets.dart';
part 'email_code_screen.dart';
part 'login_screen.dart';

String accountError(Object error) => error is GuestAccountException
    ? error.message
    : appStrings.msgTheServerIsTemporarilyUnavailablePleaseTryLater;

class _ProfileInputs {
  _ProfileInputs(GuestProfile value)
    : first = TextEditingController(
        text: value.firstName.isEmpty
            ? value.name.split(' ').first
            : value.firstName,
      ),
      last = TextEditingController(text: value.lastName),
      email = TextEditingController(text: value.email),
      phone = TextEditingController(text: value.phone),
      city = TextEditingController(text: value.city),
      country = TextEditingController(text: value.country),
      birth = value.dateOfBirth,
      language = ['ru', 'bg', 'en'].contains(value.preferredLanguage)
          ? value.preferredLanguage
          : 'bg',
      marketing = value.marketingConsent;
  final TextEditingController first, last, email, phone, city, country;
  DateTime? birth;
  String language;
  bool marketing;
  // Capture before the form is first displayed, excluding credentials.
  (String, String, String, String, String, String, DateTime?, String, bool)
  get snapshot => (
    first.text,
    last.text,
    email.text,
    phone.text,
    city.text,
    country.text,
    birth,
    language,
    marketing,
  );

  final _fieldKeys = <String, GlobalKey>{};
  final serverFields = <String>{};

  void markInvalid(GuestAccountException exception) {
    serverFields.addAll(exception.fields.keys);
    if (serverFields.isEmpty) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      for (final entry in _fieldKeys.entries) {
        final field = entry.value.currentContext;
        if (field != null &&
            field.mounted &&
            serverFields.contains(entry.key)) {
          _revealField(field);
          return;
        }
      }
    });
  }

  void dispose() {
    for (final item in [first, last, email, phone, city, country]) {
      item.dispose();
    }
  }

  GuestProfile value() => GuestProfile(
    firstName: first.text.trim(),
    lastName: last.text.trim(),
    email: email.text.trim(),
    phone: phone.text.trim().replaceAll(RegExp(r'[\s()\-]'), ''),
    city: city.text.trim(),
    country: country.text.trim(),
    dateOfBirth: birth,
    preferredLanguage: language,
    marketingConsent: marketing,
  );

  List<Widget> fields(
    BuildContext context,
    VoidCallback changed, {
    bool busy = false,
    bool optionalCollapsed = false,
  }) {
    Widget input(
      TextEditingController controller,
      String label,
      String key, {
      TextInputType? type,
      List<String>? autofill,
      int max = 100,
      String? Function(String?)? validate,
      String? hint,
    }) => Padding(
      padding: EdgeInsets.only(bottom: 14),
      child: TextFormField(
        key: _fieldKeys.putIfAbsent(key, () => GlobalKey()),
        controller: controller,
        enabled: !busy,
        keyboardType: type,
        autocorrect: false,
        enableSuggestions: false,
        autofillHints: autofill,
        textInputAction: TextInputAction.next,
        maxLength: max,
        textCapitalization: type == null
            ? TextCapitalization.words
            : TextCapitalization.none,
        onChanged: (_) {
          serverFields.remove(key);
          changed();
        },
        decoration: InputDecoration(
          labelText: label,
          hintText: hint,
          counterText: '',
          errorMaxLines: 5,
          errorText: serverFields.contains(key)
              ? context.l10n.msgCheckTheDetailsYouEntered
              : null,
        ),
        validator: validate,
      ),
    );
    final personal = <Widget>[
      _section(context.l10n.msgPersonalDetails),
      input(
        first,
        context.l10n.msgFirstName,
        'firstname',
        max: 60,
        autofill: [AutofillHints.givenName],
        validate: (v) =>
            (v?.trim().isEmpty ?? true) ? context.l10n.msgEnterYourName : null,
      ),
      input(
        last,
        context.l10n.msgLastName,
        'lastname',
        max: 60,
        autofill: [AutofillHints.familyName],
        validate: (v) => (v?.trim().isEmpty ?? true)
            ? context.l10n.msgEnterYourLastName
            : null,
      ),
      input(
        email,
        'Email *',
        'email',
        max: 254,
        type: TextInputType.emailAddress,
        autofill: [AutofillHints.email],
        validate: (v) => _emailError(context, v),
      ),
      input(
        phone,
        context.l10n.msgPhoneNumber192,
        'phone',
        max: 30,
        type: TextInputType.phone,
        autofill: [AutofillHints.telephoneNumber],
        hint: '+359 888 123 456',
        validate: (v) =>
            RegExp(r'^\+[1-9]\d{6,14}$')
                .hasMatch((v ?? '').replaceAll(RegExp(r'[\s()\-]'), ''))
            ? null
            : context.l10n.msgIncludeTheCountryCodeForExample,
      ),
    ];
    final additional = <Widget>[
      _section(context.l10n.msgAboutYouOptional),
      input(
        city,
        context.l10n.msgCity,
        'city',
        max: 100,
        autofill: [AutofillHints.addressCity],
      ),
      input(
        country,
        context.l10n.msgCountry,
        'country',
        max: 80,
        autofill: [AutofillHints.countryName],
      ),
      Row(
        children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      FocusScope.of(context).unfocus();
                      final today = DateTime.now();
                      final selected = await showDatePicker(
                        context: context,
                        initialDate:
                            birth ??
                            DateTime(today.year - 25, today.month, today.day),
                        firstDate: DateTime(
                          today.year - 120,
                          today.month,
                          today.day,
                        ),
                        lastDate: today,
                        helpText: context.l10n.msgDateOfBirth,
                        cancelText: context.l10n.msgCancel198,
                        confirmText: context.l10n.msgSelect,
                      );
                      if (selected != null && context.mounted) {
                        birth = selected;
                        changed();
                      }
                    },
              icon: Icon(Icons.cake_outlined),
              label: Text(
                birth == null
                    ? context.l10n.msgDateOfBirth
                    : '${birth!.day.toString().padLeft(2, '0')}.${birth!.month.toString().padLeft(2, '0')}.${birth!.year}',
              ),
            ),
          ),
          if (birth != null)
            IconButton(
              tooltip: context.l10n.msgRemoveDateOfBirth,
              onPressed: busy
                  ? null
                  : () {
                      birth = null;
                      changed();
                    },
              icon: Icon(Icons.close),
            ),
        ],
      ),
      SizedBox(height: 16),
      DropdownButtonFormField<String>(
        initialValue: language,
        isExpanded: true,
        decoration: InputDecoration(
          labelText: context.l10n.msgCommunicationLanguage,
        ),
        items: [
          DropdownMenuItem(value: 'ru', child: Text(context.l10n.msg)),
          DropdownMenuItem(value: 'bg', child: Text(context.l10n.msg202)),
          DropdownMenuItem(value: 'en', child: Text('English')),
        ],
        onChanged: busy
            ? null
            : (v) {
                language = v ?? 'ru';
                changed();
              },
      ),
      SizedBox(height: 12),
      Text(
        context.l10n.msgYourCommunicationLanguageIsSavedInYourProfile,
        style: TextStyle(
          color: Theme.of(context).colorScheme.onSurfaceVariant,
          fontSize: 12,
          height: 1.5,
        ),
      ),
      SizedBox(height: 12),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        value: marketing,
        onChanged: busy
            ? null
            : (v) {
                marketing = v;
                changed();
              },
        title: Text(
          context.l10n.msgOffersAndNews,
          style: TextStyle(fontSize: 14),
        ),
        subtitle: Text(
          context.l10n.msgOptionalYouCanTurnThisOffAtAny,
          style: TextStyle(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
            fontSize: 12,
          ),
        ),
      ),
    ];
    return [
      ...personal,
      if (optionalCollapsed)
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: Text(
            context.l10n.msgCompleteYourProfile,
            style: TextStyle(fontSize: 15),
          ),
          subtitle: Text(
            context.l10n.msgCityBirthdayAndPreferencesOptional,
            style: TextStyle(
              color: Theme.of(context).colorScheme.onSurfaceVariant,
              fontSize: 12,
            ),
          ),
          children: additional,
        )
      else
        ...additional,
    ];
  }
}

void showGuestPrivacy(BuildContext context) => showDialog<void>(
  context: context,
  builder: (context) => AlertDialog(
    title: Text(context.l10n.msgDataProcessing),
    content: SingleChildScrollView(
      child: Text(context.l10n.msgYourNameEmailAndPhoneAreUsedFor),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: Text(context.l10n.msgGotIt),
      ),
    ],
  ),
);

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key, required this.controller});
  final AppController controller;
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final form = GlobalKey<FormState>();
  late final inputs = _ProfileInputs(
    GuestProfile(preferredLanguage: widget.controller.appLanguageCode),
  );
  final password = TextEditingController(),
      confirmation = TextEditingController();
  bool busy = false, consent = false;
  String? error;
  late final _original = inputs.snapshot;

  @override
  void dispose() {
    inputs.dispose();
    password.dispose();
    confirmation.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (busy) return;
    setState(() {
      inputs.serverFields.clear();
      error = null;
    });
    if (!await _validateAccountForm(form) || !consent) return;
    if (!mounted || busy) return;
    FocusScope.of(context).unfocus();
    setState(() => busy = true);
    try {
      final challenge = await widget.controller.register(
        inputs.value(),
        password.text,
        confirmation.text,
        privacyConsent: consent,
      );
      if (!mounted) return;
      final verified = await Navigator.push<bool>(
        context,
        MaterialPageRoute(
          builder: (_) => EmailCodeScreen(
            controller: widget.controller,
            email: inputs.email.text.trim(),
            challenge: challenge,
          ),
        ),
      );
      if (mounted && verified == true) {
        TextInput.finishAutofillContext();
        Navigator.pop(context, true);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          error = accountError(e);
          if (e is GuestAccountException) {
            inputs.markInvalid(e);
          }
        });
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ConfirmFormExit(
    busy: busy,
    dirty: _original != inputs.snapshot || consent,
    child: _AccountFrame(
      busy: busy,
      title: context.l10n.msgCreateAccount,
      subtitle: context.l10n.msgYourDetailsMakeBookingEasierFieldsMarkedWith,
      children: [
        _AccountForm(
          form: form,
          children: [
            ...inputs.fields(
              context,
              () => setState(() {}),
              busy: busy,
              optionalCollapsed: true,
            ),
            _section(context.l10n.msgSecurity),
            _PasswordField(
              controller: password,
              label: context.l10n.msgPassword216,
              newPassword: true,
              enabled: !busy,
            ),
            Padding(
              padding: EdgeInsets.only(bottom: 14),
              child: Text(
                context.l10n.msgAtLeastCharactersUseALongUniquePassphrase,
                style: TextStyle(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                  fontSize: 12,
                ),
              ),
            ),
            _PasswordField(
              controller: confirmation,
              label: context.l10n.msgConfirmPassword,
              confirmation: password,
              enabled: !busy,
              last: true,
              onSubmit: submit,
            ),
            FormField<bool>(
              initialValue: consent,
              autovalidateMode: AutovalidateMode.onUserInteraction,
              validator: (value) => value == true
                  ? null
                  : context.l10n.msgPleaseConsentToProcessingYourData,
              builder: (state) => CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: state.value,
                onChanged: busy
                    ? null
                    : (value) {
                        setState(() => consent = value ?? false);
                        state.didChange(consent);
                      },
                title: Text(
                  context.l10n.msgIConsentToProcessingMyAccountData,
                  style: TextStyle(fontSize: 13),
                ),
                subtitle: state.hasError
                    ? Semantics(
                        liveRegion: true,
                        child: Text(
                          state.errorText!,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      )
                    : null,
              ),
            ),
            TextButton(
              onPressed: busy ? null : () => showGuestPrivacy(context),
              child: Text(context.l10n.msgHowMyDataIsUsed),
            ),
            _Failure(error),
            SizedBox(height: 12),
            PrimaryButton(
              label: context.l10n.msgCreateAccount,
              loading: busy,
              onPressed: submit,
            ),
          ],
        ),
      ],
    ),
  );
}

class EditGuestProfileScreen extends StatefulWidget {
  const EditGuestProfileScreen({super.key, required this.controller});
  final AppController controller;
  @override
  State<EditGuestProfileScreen> createState() => _EditGuestProfileScreenState();
}

class _EditGuestProfileScreenState extends State<EditGuestProfileScreen> {
  final form = GlobalKey<FormState>();
  late final inputs = _ProfileInputs(widget.controller.profile);
  final password = TextEditingController();
  bool busy = false;
  String? error;
  bool get changingEmail =>
      inputs.email.text.trim().toLowerCase() !=
      widget.controller.profile.email.trim().toLowerCase();
  late final _original = inputs.snapshot;

  @override
  void dispose() {
    inputs.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy) return;
    setState(() {
      inputs.serverFields.clear();
      error = null;
    });
    if (!await _validateAccountForm(form)) return;
    if (!mounted || busy) return;
    FocusScope.of(context).unfocus();
    setState(() => busy = true);
    try {
      final emailChanged = changingEmail && !widget.controller.demoMode;
      await widget.controller.updateProfile(
        inputs.value(),
        currentPassword: changingEmail ? password.text : null,
      );
      // A changed address starts verification on a fresh anonymous navigator.
      if (mounted && !emailChanged) {
        final messenger = ScaffoldMessenger.of(context);
        final notice = context.l10n.msgProfileSaved;
        Navigator.pop(context);
        messenger.showSnackBar(SnackBar(content: Text(notice)));
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          error = accountError(e);
          if (e is GuestAccountException) {
            inputs.markInvalid(e);
          }
        });
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ConfirmFormExit(
    busy: busy,
    dirty: _original != inputs.snapshot,
    child: _AccountFrame(
      busy: busy,
      title: context.l10n.msgMyDetails,
      subtitle: widget.controller.demoMode
          ? context.l10n.msgDemoProfileOnThisDevice
          : context.l10n.msgYourProfileIsSavedOnTheServerYour224,
      children: [
        _AccountForm(
          form: form,
          children: [
            ...inputs.fields(context, () {
              if (!changingEmail && password.text.isNotEmpty) password.clear();
              setState(() => error = null);
            }, busy: busy),
            if (changingEmail && !widget.controller.demoMode) ...[
              _section(context.l10n.msgConfirmEmailChange),
              Padding(
                padding: EdgeInsets.only(bottom: 14),
                child: Text(
                  context.l10n.msgAfterSavingUseYourNewEmailToSign,
                  style: TextStyle(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
              _PasswordField(
                controller: password,
                label: context.l10n.msgCurrentPassword,
                enabled: !busy,
                last: true,
                onSubmit: save,
              ),
            ],
            _Failure(error),
            SizedBox(height: 20),
            PrimaryButton(
              label: context.l10n.msgSaveChanges,
              loading: busy,
              onPressed: save,
            ),
          ],
        ),
      ],
    ),
  );
}

class GuestSecurityScreen extends StatefulWidget {
  const GuestSecurityScreen({super.key, required this.controller});
  final AppController controller;
  @override
  State<GuestSecurityScreen> createState() => _GuestSecurityScreenState();
}

class _GuestSecurityScreenState extends State<GuestSecurityScreen> {
  final form = GlobalKey<FormState>(), deletionForm = GlobalKey<FormState>();
  final current = TextEditingController(),
      password = TextEditingController(),
      confirmation = TextEditingController(),
      deletionPassword = TextEditingController();
  String? error, deletionError;
  bool busy = false, deleting = false;
  @override
  void dispose() {
    for (final c in [current, password, confirmation, deletionPassword]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> change() async {
    if (busy || !await _validateAccountForm(form) || !mounted || busy) return;
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.controller.changePassword(
        current.text,
        password.text,
        confirmation.text,
      );
      if (!mounted) return;
      TextInput.finishAutofillContext();
      // The session boundary replaces the entire authenticated navigator.
    } catch (e) {
      if (mounted) setState(() => error = accountError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> delete() async {
    if (busy || !await _validateAccountForm(deletionForm) || !mounted || busy) {
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      deleting = true;
      deletionError = null;
    });
    try {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          scrollable: true,
          title: Text(context.l10n.msgDeleteYourAccountPermanently),
          content: Text(
            context.l10n.msgYourProfileAndSessionsWillBeDeletedRestaurant,
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(context.l10n.msgKeepAccount),
            ),
            TextButton(
              style: TextButton.styleFrom(
                foregroundColor: Theme.of(context).colorScheme.error,
              ),
              onPressed: () => Navigator.pop(context, true),
              child: Text(context.l10n.msgDeletePermanently),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
      await widget.controller.deleteAccount(deletionPassword.text);
    } catch (e) {
      if (mounted) setState(() => deletionError = accountError(e));
    } finally {
      if (mounted) {
        deletionPassword.clear();
        setState(() {
          busy = false;
          deleting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final strings = context.l10n;
    return _AccountFrame(
      title: strings.msgSecurity,
      subtitle: strings.msgPasswordsAreNotStoredInTheAppChanging,
      busy: busy,
      children: [
        _section(strings.msgChangePassword),
        _AccountForm(
          form: form,
          children: [
            _PasswordField(
              controller: current,
              label: strings.msgCurrentPassword,
              enabled: !busy,
            ),
            _PasswordField(
              controller: password,
              label: strings.msgNewPassword,
              newPassword: true,
              enabled: !busy,
              helper: strings.passwordLengthHint,
            ),
            _PasswordField(
              controller: confirmation,
              label: strings.msgConfirmNewPassword,
              confirmation: password,
              enabled: !busy,
              last: true,
              onSubmit: change,
            ),
          ],
        ),
        _Failure(error),
        PrimaryButton(
          label: strings.msgChangePassword,
          loading: busy && !deleting,
          onPressed: busy ? null : change,
        ),
        const SizedBox(height: 32),
        Material(
          color: colors.error.withValues(alpha: .055),
          clipBehavior: Clip.antiAlias,
          borderRadius: BorderRadius.circular(18),
          child: ExpansionTile(
            enabled: !busy,
            shape: const Border(),
            leading: Icon(Icons.delete_outline_rounded, color: colors.error),
            title: Text(
              strings.msgDeleteAccount,
              style: TextStyle(
                color: colors.error,
                fontWeight: FontWeight.w600,
              ),
            ),
            onExpansionChanged: (expanded) {
              FocusScope.of(context).unfocus();
              if (!expanded) {
                deletionPassword.clear();
                setState(() => deletionError = null);
              }
            },
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            children: [
              Text(
                strings.msgThisDeletesYourGlobalSeatMapProfileContactEach,
                style: TextStyle(color: colors.onSurfaceVariant, height: 1.5),
              ),
              const SizedBox(height: 16),
              _AccountForm(
                form: deletionForm,
                children: [
                  _PasswordField(
                    controller: deletionPassword,
                    label: strings.msgPasswordToDeleteAccount,
                    enabled: !busy,
                    allowAutofill: false,
                    last: true,
                  ),
                ],
              ),
              _Failure(deletionError),
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  foregroundColor: colors.error,
                ),
                onPressed: busy ? null : delete,
                child: Text(
                  strings.msgDeleteMyAccount,
                  textAlign: TextAlign.center,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
