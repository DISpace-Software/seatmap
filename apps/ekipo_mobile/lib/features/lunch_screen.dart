import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/ekipo_store.dart';
import 'task_editor.dart';

// Read only the same public publication as guests. Never forward a staff session.
Future<Map<String, dynamic>> readLunch(
  String tenant,
  http.Client client,
) async {
  if (!RegExp(r'^[a-z0-9-]+$').hasMatch(tenant)) throw const FormatException();
  const origin = String.fromEnvironment(
    'SEATMAP_PUBLIC_URL',
    defaultValue: 'https://casa-di-fratelli-api.onrender.com',
  );
  final base = Uri.parse(origin);
  if (base.scheme != 'https' &&
      !['localhost', '127.0.0.1'].contains(base.host)) {
    throw const FormatException();
  }
  final response = await client
      .get(base.resolve('/api/v1/restaurants/$tenant/pickup'))
      .timeout(const Duration(seconds: 12));
  if (response.statusCode != 200) throw const FormatException();
  final data =
      jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
  final menu = data['lunch'];
  if (menu != null &&
      (menu['published'] != true ||
          menu['date'] != data['date'] ||
          (data['now'] as String).compareTo(data['lunchStart']) < 0 ||
          (data['now'] as String).compareTo(data['lunchEnd']) >= 0)) {
    data['lunch'] = null;
  }
  return data;
}

class TeamLunch extends StatefulWidget {
  const TeamLunch({super.key, required this.store, required this.tenant});
  final EkipoStore store;
  final String tenant;
  @override
  State<TeamLunch> createState() => _TeamLunchState();
}

class _TeamLunchState extends State<TeamLunch> with WidgetsBindingObserver {
  final client = http.Client();
  late Future<Map<String, dynamic>> load;
  Timer? timer;
  String t(String bg, String en) => widget.store.language == 'bg' ? bg : en;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load = readLunch(widget.tenant, client);
    schedule();
  }

  void schedule() {
    timer?.cancel();
    timer = Timer(const Duration(minutes: 1), reload);
  }

  void reload() {
    setState(() => load = readLunch(widget.tenant, client));
    schedule();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      reload();
    } else {
      timer?.cancel();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    client.close();
    super.dispose();
  }

  Future<void> manage() async {
    final uri = Uri.https('admin.seatmap.bg', '/r/${widget.tenant}/admin', {
      'tab': 'pickup',
      'section': 'lunch',
    });
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(t('Връзката не се отвори', 'Could not open admin')),
        ),
      );
    }
  }

  Widget photo(String value) {
    try {
      return Image.memory(
        base64Decode(value.split(',').last),
        height: 210,
        fit: BoxFit.contain,
        errorBuilder: (_, _, _) => const SizedBox.shrink(),
      );
    } on FormatException {
      return const SizedBox.shrink();
    }
  }

  void prepare(String? dish) {
    final title = dish == null
        ? t('Подготовка на обедното меню', 'Prepare lunch menu')
        : t('Проверка на наличност', 'Check availability');
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) =>
            TaskEditor(store: widget.store, lunchTask: title, lunchDish: dish),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(t('Обедно меню', 'Lunch menu')),
      actions: [IconButton(onPressed: reload, icon: const Icon(Icons.refresh))],
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Text(
            widget.store.restaurantName,
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 12),
          if (widget.store.canManageLunch)
            OutlinedButton.icon(
              onPressed: manage,
              icon: const Icon(Icons.open_in_new),
              label: Text(
                t('Редакция в админ панела', 'Edit in restaurant admin'),
              ),
            ),
          FilledButton.icon(
            onPressed: () => prepare(null),
            icon: const Icon(Icons.add_task),
            label: Text(t('Задача за обедното меню', 'Create lunch task')),
          ),
          const SizedBox(height: 20),
          Text(
            t('Какво виждат гостите', 'Guest view'),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          FutureBuilder(
            future: load,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const LinearProgressIndicator();
              }
              if (!snapshot.hasData) {
                return TextButton(
                  onPressed: reload,
                  child: Text(
                    t('Грешка · опитайте пак', 'Could not load · retry'),
                  ),
                );
              }
              final data = snapshot.data!, menu = data['lunch'];
              final dishes = menu?['reviewed'] == true && menu['dishes'] is List
                  ? (menu['dishes'] as List).whereType<Map>()
                  : const <Map>[];
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    "${data['date']}   ·   ${data['lunchStart']} – ${data['lunchEnd']}",
                  ),
                  const SizedBox(height: 12),
                  if (menu == null)
                    Text(
                      t(
                        'В момента няма видимо меню за гостите. Проверете публикацията и работното време в админ панела.',
                        'No guest menu visible now. Check publication and serving hours in admin.',
                      ),
                    )
                  else ...[
                    if (menu['photo'] is String &&
                        (menu['photo'] as String).startsWith(
                          'data:image/jpeg;base64,',
                        ))
                      photo(menu['photo']),
                    for (final row in dishes)
                      if (row['name'] is String && row['priceMinor'] is int)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(row['name']),
                          subtitle: Text(
                            '${(row['priceMinor'] / 100).toStringAsFixed(2)} €',
                          ),
                          trailing: IconButton(
                            tooltip: t(
                              'Задача за проверка',
                              'Check availability task',
                            ),
                            icon: const Icon(Icons.add_task),
                            onPressed: () => prepare(row['name']),
                          ),
                        ),
                  ],
                ],
              );
            },
          ),
        ],
      ),
    ),
  );
}
