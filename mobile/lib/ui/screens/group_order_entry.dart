import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../state/app_controller.dart';

String _label(AppController controller, String bg, String en, String ru) =>
    switch (controller.appLanguageCode) {
      'bg' => bg,
      'en' => en,
      _ => ru,
    };

class GroupOrderEntry extends StatelessWidget {
  const GroupOrderEntry({super.key, required this.controller});
  final AppController controller;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: OutlinedButton.icon(
      icon: const Icon(Icons.groups_rounded),
      label: Text(
        _label(
          controller,
          'Групова поръчка ↗',
          'Group order ↗',
          'Групповой заказ ↗',
        ),
      ),
      onPressed: () async {
        try {
          if (await launchUrl(
            Uri.https('casadifratelli.bg', '/').replace(fragment: 'group/new'),
            mode: LaunchMode.externalApplication,
          )) {
            return;
          }
        } catch (_) {}
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                _label(
                  controller,
                  'Страницата не се отваря',
                  'Cannot open page',
                  'Не удалось открыть страницу',
                ),
              ),
            ),
          );
        }
      },
    ),
  );
}
