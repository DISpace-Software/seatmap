import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
import '../ui/workspace_widgets.dart';
import 'payroll_screen.dart';
import 'training_screen.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.store, this.onLogout});
  final EkipoStore store;
  final VoidCallback? onLogout;
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen>
    with WidgetsBindingObserver {
  bool _showPay = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed && _showPay) {
      setState(() => _showPay = false);
    }
  }

  void _open(Widget screen) {
    if (_showPay) setState(() => _showPay = false);
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.store;
    final en = s.language == 'en';
    String t(String bg, String english) => en ? english : bg;
    final pay = s.payroll;
    final colors = Theme.of(context).colorScheme;
    String money(dynamic value) => value is num
        ? '${value.toStringAsFixed(2)} ${pay?['currency'] ?? ''}'
        : '—';
    return ListView(
      key: const PageStorageKey('profile'),
      padding: const EdgeInsets.fromLTRB(19, 14, 19, 26),
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: SectionHeading(
                t('Моят профил', 'My profile'),
                s.actorName,
              ),
            ),
            if (widget.onLogout != null)
              TextButton.icon(
                onPressed: widget.onLogout,
                icon: const Icon(Icons.logout, size: 19),
                label: Text(t('Изход', 'Sign out')),
              ),
          ],
        ),
        WorkspaceTile(
          Icons.verified_user_outlined,
          s.isRemote ? s.role : '${s.role} · DEMO',
          s.restaurantName,
        ),
        if (['owner', 'developer'].contains(s.role.toLowerCase()))
          WorkspaceTile(
            Icons.payments_outlined,
            t('Заплати на екипа', 'Team payroll'),
            t('Часове, ставки и начисления', 'Hours, rates and accruals'),
            onTap: () => _open(PayrollScreen(store: s)),
          ),
        WorkspaceTile(
          Icons.school_outlined,
          t('Обучение', 'Training'),
          t(
            'Програми, материали и напредък',
            'Programmes, materials and progress',
          ),
          onTap: () => _open(TrainingScreen(store: s)),
        ),
        WorkspaceTile(
          Icons.timer_outlined,
          t('Отчетено работно време', 'Recorded work time'),
          elapsedLabel(s.workedMinutes.floor(), en),
        ),
        if (pay != null) ...[
          OutlinedButton.icon(
            onPressed: () => setState(() => _showPay = !_showPay),
            icon: Icon(
              _showPay
                  ? Icons.visibility_off_outlined
                  : Icons.visibility_outlined,
            ),
            label: Text(
              _showPay
                  ? t('Скрий сумите', 'Hide my pay')
                  : t('Покажи моето възнаграждение', 'Show my pay'),
            ),
          ),
          if (_showPay) ...[
            const SizedBox(height: 10),
            WorkspaceTile(
              Icons.account_balance_wallet_outlined,
              t('Начислено за ${pay['month']}', 'Accrued for ${pay['month']}'),
              money(pay['estimatedGross']),
            ),
            WorkspaceTile(
              Icons.price_change_outlined,
              t('Часова ставка', 'Hourly rate'),
              pay['hourlyRate'] == null
                  ? t('Не е зададена', 'Not configured')
                  : money(pay['hourlyRate']),
            ),
            if (pay['hasUnratedTime'] == true)
              Text(
                t(
                  'Има смени без зададена ставка. Управляващият трябва да ги провери.',
                  'Some sessions have no hourly rate. Ask your manager to review.',
                ),
              ),
            Text(
              t(
                'Сумата е ориентировъчна, преди данъци и корекции, само за приключени смени.',
                'Estimate for completed shifts before taxes and adjustments.',
              ),
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
          ],
        ],
        const SizedBox(height: 22),
        Text(
          t('Език на приложението', 'App language'),
          style: const TextStyle(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 12),
        SegmentedButton<String>(
          showSelectedIcon: false,
          segments: const [
            ButtonSegment(value: 'bg', label: Text('Български')),
            ButtonSegment(value: 'en', label: Text('English')),
          ],
          selected: {s.language},
          onSelectionChanged: (v) async {
            try {
              await s.setLanguage(v.first);
            } catch (_) {
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      t('Промяната не е запазена.', 'Could not save.'),
                    ),
                  ),
                );
              }
            }
          },
        ),
        const SizedBox(height: 18),
        Text(
          s.isRemote
              ? t(
                  'Push известията още не са активирани.',
                  'Push notifications are not activated yet.',
                )
              : t(
                  'Локална демонстрация. Сумите и данните са примерни.',
                  'Local demo. The amounts and data are examples.',
                ),
          style: TextStyle(color: colors.onSurfaceVariant, height: 1.45),
        ),
      ],
    );
  }
}
