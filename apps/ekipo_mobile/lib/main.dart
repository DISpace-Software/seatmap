import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'core/certificate_viewer.dart';
import 'core/ekipo_store.dart';
import 'features/demo_entry.dart';
import 'features/server_entry.dart';
import 'features/workspace_home.dart';
import 'ui/ekipo_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  unawaited(clearPrivatePreviews());
  const demo = bool.fromEnvironment('EKIPO_DEMO');
  Widget workspace(EkipoStore store, VoidCallback logout) =>
      EkipoApp(key: ObjectKey(store), store: store, onLogout: logout);
  runApp(
    demo
        ? DemoEntry(workspace: workspace)
        : ServerEntry(
            url: const String.fromEnvironment('EKIPO_API_URL'),
            tenant: const String.fromEnvironment('EKIPO_TENANT_ID'),
            workspace: workspace,
          ),
  );
}

/// Keep the app, routes and theme stable across workspace syncs. Only a
/// language change requires the localization tree to be rebuilt.
class EkipoApp extends StatefulWidget {
  final EkipoStore store;
  final VoidCallback? onLogout;
  const EkipoApp({super.key, required this.store, this.onLogout});

  @override
  State<EkipoApp> createState() => _EkipoAppState();
}

class _EkipoAppState extends State<EkipoApp> {
  late String _language;
  @override
  void initState() {
    super.initState();
    _language = widget.store.language;
    widget.store.addListener(_languageChanged);
  }

  void _languageChanged() {
    if (_language != widget.store.language) {
      setState(() => _language = widget.store.language);
    }
  }

  @override
  void didUpdateWidget(EkipoApp oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.store != widget.store) {
      oldWidget.store.removeListener(_languageChanged);
      _language = widget.store.language;
      widget.store.addListener(_languageChanged);
    }
  }

  @override
  void dispose() {
    widget.store.removeListener(_languageChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    key: ObjectKey(widget.store),
    title: 'EKIPO',
    debugShowCheckedModeBanner: false,
    locale: Locale(_language),
    supportedLocales: const [Locale('bg'), Locale('en')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    theme: lightTheme,
    darkTheme: darkTheme,
    home: WorkspaceHome(store: widget.store, onLogout: widget.onLogout),
  );
}
