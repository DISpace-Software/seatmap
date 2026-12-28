import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/ekipo_store.dart';
import '../ui/workspace_widgets.dart';

class GoogleCalendarScreen extends StatefulWidget {
  const GoogleCalendarScreen({super.key, required this.store});
  final EkipoStore store;
  @override
  State<GoogleCalendarScreen> createState() => _GoogleCalendarScreenState();
}

class _GoogleCalendarScreenState extends State<GoogleCalendarScreen>
    with WidgetsBindingObserver {
  Map<String, dynamic>? status;
  bool busy = false;
  String? error;
  String tr(String bg, String en) => widget.store.language == 'bg' ? bg : en;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && !busy) load();
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } catch (_) {
      if (mounted) {
        setState(
          () => error = tr(
            'Неуспешна връзка. Опитайте отново.',
            'Connection failed. Please try again.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> load() async {
    if (widget.store.api == null) return;
    await run(() async {
      final value = await widget.store.api!.request(
        'GET',
        '/api/ekipo/google/status',
      );
      if (mounted) setState(() => status = value);
    });
  }

  Future<void> connect() => run(() async {
    final value = await widget.store.api!.request(
      'POST',
      '/api/ekipo/google/connect',
    );
    final uri = Uri.parse(value['url'] as String);
    // Only open the handoff endpoint on our configured API, never an arbitrary URL.
    if (uri.origin != widget.store.api!.base.origin ||
        !uri.path.startsWith('/api/ekipo/google/authorize/')) {
      throw StateError('Invalid redirect');
    }
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      throw StateError('Browser unavailable');
    }
  });
  Future<void> disconnect() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('Прекъсване на връзката?', 'Disconnect calendar?')),
        content: Text(
          tr(
            'Обновяванията ще спрат. Съществуващият календар остава в Google; можете да го изтриете оттам.',
            'Updates will stop. The existing calendar stays in Google; you can delete it there.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('Назад', 'Back')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('Прекъсни', 'Disconnect')),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    await run(() async {
      final value = await widget.store.api!.request(
        'DELETE',
        '/api/ekipo/google/connection',
      );
      if (mounted) setState(() => status = value);
    });
  }

  @override
  Widget build(BuildContext context) {
    final demo = widget.store.api == null;
    final configured = status?['configured'] == true;
    final connected = status?['connected'] == true;
    final reconnect = status?['status'] == 'reconnect';
    final last = DateTime.tryParse(status?['lastSyncedAt']?.toString() ?? '')
        ?.toLocal();
    return Scaffold(
      appBar: AppBar(title: const Text('Google Calendar')),
      body: ListView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: detailInsets(context),
        children: [
          const Icon(Icons.calendar_month_outlined, size: 48),
          const SizedBox(height: 16),
          Text(
            tr(
              'Работният график до личния ви календар',
              'Your work schedule beside your personal calendar',
            ),
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          const SizedBox(height: 12),
          Text(
            tr(
              'EKIPO създава отделен календар за вашите смени и одобрени отсъствия. Промените идват от EKIPO, обикновено до 5 минути. Личните ви събития не се четат.',
              'EKIPO creates a separate calendar for your shifts and approved time off. Changes come from EKIPO, normally within 5 minutes. Your personal events are not read.',
            ),
          ),
          const SizedBox(height: 12),
          Text(
            tr(
              'Отсъствията са без медицински подробности. За смените има напомняне 1 час по-рано. Промени по графика се правят в EKIPO.',
              'Time off contains no medical details. Shifts have a reminder 1 hour before. Make schedule changes in EKIPO.',
            ),
          ),
          const SizedBox(height: 24),
          if (demo)
            Text(
              tr(
                'Демонстрационен режим. Влезте в служебния си профил, за да свържете календар.',
                'Demo mode. Sign in to your work account to connect a calendar.',
              ),
            )
          else if (status != null && !configured)
            Text(
              tr(
                'Интеграцията очаква настройка от администратора на EKIPO.',
                'The integration is awaiting configuration by the EKIPO administrator.',
              ),
            )
          else if (status != null) ...[
            Text(
              reconnect
                  ? tr('Нужно е повторно свързване', 'Reconnection required')
                  : connected
                  ? tr('Свързан календар', 'Calendar connected')
                  : tr('Няма свързан календар', 'No calendar connected'),
            ),
            if (last != null)
              Text(tr('Последно обновяване: $last', 'Last update: $last')),
            if (status?['status'] == 'retry')
              Text(
                tr(
                  'Обновяването е отложено. Ще опитаме отново автоматично.',
                  'Update delayed. We will retry automatically.',
                ),
              ),
            const SizedBox(height: 16),
            if (!connected || reconnect)
              FilledButton.icon(
                onPressed: busy ? null : connect,
                icon: const Icon(Icons.link),
                label: Text(
                  tr('Свържи Google Календар', 'Connect Google Calendar'),
                ),
              ),
            if (connected) ...[
              OutlinedButton(
                onPressed: busy
                    ? null
                    : () => run(() async {
                        final value = await widget.store.api!.request(
                          'POST',
                          '/api/ekipo/google/sync',
                        );
                        if (mounted) setState(() => status = value);
                      }),
                child: Text(tr('Обнови сега', 'Sync now')),
              ),
              TextButton(
                onPressed: busy ? null : disconnect,
                child: Text(tr('Прекъсни връзката', 'Disconnect')),
              ),
            ],
          ],
          if (busy)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (error != null)
            Text(
              error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          if (!demo)
            TextButton(
              onPressed: busy ? null : load,
              child: Text(tr('Провери връзката', 'Check connection')),
            ),
        ],
      ),
    );
  }
}
