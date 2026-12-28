import 'package:material_ui/material_ui.dart';

import '../core/ekipo_store.dart';
import '../core/demo_data.dart';
import '../brand/ekipo_brand.dart';
import '../brand/restaurant_identity.dart';

/// Owner-only monthly view. The server owns time boundaries and pay arithmetic;
/// the device never recalculates wages from locally cached shifts.
class PayrollScreen extends StatefulWidget {
  const PayrollScreen({super.key, required this.store});
  final EkipoStore store;

  @override
  State<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends State<PayrollScreen> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _failed = false;
  int _request = 0;
  String tr(String bg, String en) => widget.store.language == 'bg' ? bg : en;
  bool get _allowed =>
      ['owner', 'developer'].contains(widget.store.role.toLowerCase());
  String get _period =>
      '${_month.year}-${_month.month.toString().padLeft(2, '0')}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final request = ++_request;
    if (!widget.store.isRemote && _allowed) {
      setState(() {
        _items = demoPayroll();
        _loading = false;
      });
      return;
    }
    if (!_allowed) {
      setState(() => _loading = false);
      return;
    }
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final response = await widget.store.api!.request(
        'GET',
        '/api/ekipo/payroll?month=$_period',
      );
      final items = (response['items'] as List)
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      if (!mounted || request != _request) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (_) {
      if (!mounted || request != _request) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  void _changeMonth(int offset) {
    final month = DateTime(_month.year, _month.month + offset);
    if (month.year < 2020 || month.year > 2100) return;
    setState(() => _month = month);
    _load();
  }

  Future<void> _editRate(Map<String, dynamic> item) async {
    if (!_allowed) return;
    if (!widget.store.isRemote) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            tr(
              'Демо данни — ставките са само примерни.',
              'Demo data — these rates are examples only.',
            ),
          ),
        ),
      );
      return;
    }
    final controller = TextEditingController(
      text: item['hourlyRate'] == null
          ? ''
          : (item['hourlyRate'] as num).toStringAsFixed(2),
    );
    final form = GlobalKey<FormState>();
    bool saving = false;
    String? error;
    bool saved = false;
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => ListenableBuilder(
        listenable: widget.store,
        builder: (context, editor) => _allowed
            ? editor!
            : AlertDialog(
                title: Text(tr('Достъпът е променен', 'Access changed')),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: Text(tr('Затвори', 'Close')),
                  ),
                ],
              ),
        child: StatefulBuilder(
          builder: (context, update) => PopScope(
            canPop: !saving,
            child: AlertDialog(
              scrollable: true,
              title: Text(tr('Почасова ставка', 'Hourly rate')),
              content: Form(
                key: form,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(item['name'] as String),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: controller,
                      enabled: !saving,
                      autofocus: true,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: const InputDecoration(labelText: 'EUR / h'),
                      validator: (text) {
                        final value = double.tryParse(
                          (text ?? '').trim().replaceAll(',', '.'),
                        );
                        return value == null ||
                                !value.isFinite ||
                                value < 0 ||
                                value > 10000
                            ? tr(
                                'Въведете сума от 0 до 10 000.',
                                'Enter an amount from 0 to 10,000.',
                              )
                            : null;
                      },
                    ),
                    const SizedBox(height: 12),
                    Text(
                      tr(
                        'Новата ставка важи за смените, започнати след запазването. Миналите начисления се запазват.',
                        'The new rate applies to shifts started after saving. Previous accruals are unchanged.',
                      ),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          error!,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: saving ? null : () => Navigator.pop(dialogContext),
                  child: Text(tr('Отказ', 'Cancel')),
                ),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          if (saving ||
                              !_allowed ||
                              !form.currentState!.validate()) {
                            return;
                          }
                          update(() {
                            saving = true;
                            error = null;
                          });
                          try {
                            await widget.store.api!.request(
                              'PUT',
                              '/api/ekipo/rates/${item['id']}',
                              {
                                'hourlyRate': double.parse(
                                  controller.text.trim().replaceAll(',', '.'),
                                ),
                                'currency': 'EUR',
                              },
                            );
                            saved = true;
                            if (context.mounted) {
                              Navigator.pop(dialogContext);
                            }
                          } catch (_) {
                            if (context.mounted) {
                              update(() {
                                saving = false;
                                error = tr(
                                  'Неуспешно запазване. Проверете връзката и опитайте отново.',
                                  'Could not save. Check your connection and retry.',
                                );
                              });
                            }
                          }
                        },
                  child: Text(
                    saving ? tr('Запазване…', 'Saving…') : tr('Запази', 'Save'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    // Dispose after the dialog's dismissal animation releases the text field.
    await Future<void>.delayed(const Duration(milliseconds: 300));
    controller.dispose();
    if (saved && mounted) await _load();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const EkipoBrand(size: 30),
      actions: [
        Padding(
          padding: const EdgeInsets.only(right: 16),
          child: RestaurantIdentity(name: widget.store.restaurantName),
        ),
      ],
    ),
    body: SafeArea(
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: ListenableBuilder(
            listenable: widget.store,
            builder: (context, _) => _content(context),
          ),
        ),
      ),
    ),
  );

  Widget _content(BuildContext context) {
    if (!_allowed) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            tr(
              'Достъпът до възнаграждения е само за собственик.',
              'Payroll access is limited to the owner.',
            ),
          ),
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.all(20),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          if (!widget.store.isRemote)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                tr(
                  'ДЕМО · Примерни служители и суми',
                  'DEMO · Sample staff and amounts',
                ),
                style: Theme.of(context).textTheme.labelMedium,
              ),
            ),
          Text(
            tr('Заплати на екипа', 'Team payroll'),
            style: Theme.of(context).textTheme.headlineSmall
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Text(
            tr(
              'Ориентировъчни брутни начисления по отчетено време. Не е фиш за заплата и не включва данъци или удръжки. Периодът е по часовата зона на София.',
              'Estimated gross accruals from recorded time. Not a payslip; taxes and deductions are not included. Periods use Sofia time.',
            ),
            style: Theme.of(context).textTheme.bodySmall
                ?.copyWith(height: 1.45),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              IconButton(
                onPressed: _loading ? null : () => _changeMonth(-1),
                tooltip: tr('Предишен месец', 'Previous month'),
                icon: const Icon(Icons.chevron_left),
              ),
              Expanded(
                child: Text(
                  _period,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              IconButton(
                onPressed: _loading ? null : () => _changeMonth(1),
                tooltip: tr('Следващ месец', 'Next month'),
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ),
          if (_loading)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_failed)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Column(
                children: [
                  Text(
                    tr(
                      'Данните не могат да бъдат заредени.',
                      'Could not load payroll.',
                    ),
                  ),
                  TextButton(
                    onPressed: _load,
                    child: Text(tr('Опитай отново', 'Retry')),
                  ),
                ],
              ),
            )
          else if (_items.isEmpty)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                tr(
                  'Няма служители за този период.',
                  'No staff for this period.',
                ),
              ),
            )
          else
            ..._items.map(
              (item) => Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item['name'] as String,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 24,
                        runSpacing: 12,
                        children: [
                          _metric(
                            tr('Отчетени часове', 'Recorded hours'),
                            '${(item['hoursWorked'] as num?)?.toStringAsFixed(2) ?? '—'} h',
                          ),
                          _metric(
                            tr('Начислено', 'Accrued'),
                            '${(item['estimatedGross'] as num?)?.toStringAsFixed(2) ?? '—'} EUR',
                          ),
                        ],
                      ),
                      if (item['hasUnratedTime'] == true)
                        Padding(
                          padding: const EdgeInsets.only(top: 12),
                          child: Text(
                            tr(
                              'Има време без зададена ставка. Сумата е непълна.',
                              'Some time has no assigned rate. The amount is incomplete.',
                            ),
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.error,
                            ),
                          ),
                        ),
                      const SizedBox(height: 8),
                      TextButton.icon(
                        onPressed: () => _editRate(item),
                        icon: const Icon(Icons.edit_outlined, size: 18),
                        label: Text(
                          '${tr('Ставка', 'Rate')}: ${item['hourlyRate'] == null ? tr('не е зададена', 'not set') : '${(item['hourlyRate'] as num).toStringAsFixed(2)} EUR / h'}',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _metric(String label, String value) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: Theme.of(context).textTheme.bodySmall),
      const SizedBox(height: 4),
      Text(
        value,
        style: Theme.of(context).textTheme.titleMedium
            ?.copyWith(fontSize: 20, fontWeight: FontWeight.w700),
      ),
    ],
  );
}
