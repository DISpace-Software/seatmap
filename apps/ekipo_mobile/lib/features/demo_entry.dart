import '../ui/ekipo_theme.dart';

import 'package:material_ui/material_ui.dart';

import '../core/demo_data.dart';
import '../core/ekipo_store.dart';

class DemoProfile {
  final int id;
  final String bg, en, role, department;
  final double rate;
  const DemoProfile(
    this.id,
    this.bg,
    this.en,
    this.role,
    this.department,
    this.rate,
  );
}

const demoProfiles = [
  DemoProfile(101, 'Барман', 'Bartender', 'Bar', 'bar', 14),
  DemoProfile(102, 'Готвач', 'Cook', 'Kitchen', 'kitchen', 16),
  DemoProfile(103, 'Сервитьор', 'Waiter', 'Waiter', 'dining', 12),
  DemoProfile(
    104,
    'Администратор',
    'Administrator',
    'Administrator',
    'dining',
    17,
  ),
  DemoProfile(105, 'Управител', 'Manager', 'Administrator', 'dining', 18),
  DemoProfile(106, 'Собственик', 'Owner', 'Owner', 'dining', 20),
  DemoProfile(107, 'Шеф-готвач', 'Head chef', 'Kitchen', 'kitchen', 22),
];

Future<EkipoStore> createDemoProfile(DemoProfile profile) async {
  final store = EkipoStore(
    repository: ShowcaseRepository(department: profile.department),
  );
  await store.load();
  store.actorId = profile.id;
  store.actorName = '${profile.bg} · DEMO';
  store.role = profile.role;
  store.restaurantName = 'EKIPO · Demo restaurant';
  store.payroll = {
    'month':
        '${DateTime.now().year}-${DateTime.now().month.toString().padLeft(2, '0')}',
    'estimatedGross': double.parse(
      (store.workedMinutes / 60 * profile.rate).toStringAsFixed(2),
    ),
    'hourlyRate': profile.rate,
    'currency': 'EUR',
  };
  return store;
}

/// No API or credentials: each profile owns an isolated in-memory workspace.
class DemoEntry extends StatefulWidget {
  final Widget Function(EkipoStore, VoidCallback) workspace;
  const DemoEntry({super.key, required this.workspace});
  @override
  State<DemoEntry> createState() => _DemoEntryState();
}

class _DemoEntryState extends State<DemoEntry> {
  final Map<int, EkipoStore> _stores = {};
  EkipoStore? _active;
  bool _busy = false, _english = false;
  String? _error;
  Future<void> _open(DemoProfile p) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final store = _stores[p.id] ?? await createDemoProfile(p);
      final language = _english ? 'en' : 'bg';
      if (store.language != language) await store.setLanguage(language);
      if (!mounted) {
        store.dispose();
        return;
      }
      _stores[p.id] = store;
      setState(() => _active = store);
    } catch (_) {
      if (mounted) {
        setState(
          () => _error = _english
              ? 'Unable to open profile. Try again.'
              : 'Профилът не се зареди. Опитайте отново.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    for (final s in _stores.values) {
      s.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_active != null) {
      return widget.workspace(
        _active!,
        () => setState(() {
          _english = _active!.language == 'en';
          _active = null;
        }),
      );
    }
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: lightTheme,
      darkTheme: darkTheme,
      home: Scaffold(
        appBar: AppBar(
          title: const Text('EKIPO · DEMO'),
          actions: [
            TextButton(
              onPressed: _busy
                  ? null
                  : () => setState(() => _english = !_english),
              child: Text(_english ? 'BG' : 'EN'),
            ),
          ],
        ),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  Text(
                    _english
                        ? 'Choose a test profile'
                        : 'Изберете тестов профил',
                    style: const TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    _english
                        ? 'Local examples only. No connection to Casa or real employee data. Each profile keeps its own changes until restart.'
                        : 'Само локални примери. Без връзка с Casa или реални данни. Всеки профил запазва своите промени до рестартиране.',
                  ),
                  const SizedBox(height: 12),
                  Text(
                    _english
                        ? 'Current permissions: manager = administrator; head chef = cook. Only the owner sees team payroll and approves leave.'
                        : 'Текущи права: управител = администратор; шеф-готвач = готвач. Само собственикът вижда заплатите на екипа и одобрява отпуски.',
                  ),
                  const SizedBox(height: 16),
                  if (_error != null) Text(_error!),
                  for (final p in demoProfiles)
                    Card(
                      child: ListTile(
                        minVerticalPadding: 16,
                        leading: Icon(
                          p.role == 'Owner'
                              ? Icons.admin_panel_settings_outlined
                              : p.department == 'kitchen'
                              ? Icons.restaurant
                              : p.department == 'bar'
                              ? Icons.local_bar
                              : Icons.person_outline,
                        ),
                        title: Text(_english ? p.en : p.bg),
                        subtitle: Text('DEMO · ${p.role}'),
                        trailing: const Icon(Icons.arrow_forward_ios, size: 18),
                        onTap: _busy ? null : () => _open(p),
                      ),
                    ),
                  if (_busy) const LinearProgressIndicator(),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
