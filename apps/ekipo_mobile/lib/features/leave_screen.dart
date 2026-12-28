import 'package:material_ui/material_ui.dart';
import 'package:file_selector/file_selector.dart';

import '../core/ekipo_store.dart';
import '../ui/workspace_widgets.dart';
import '../core/ekipo_api.dart';
import '../core/leave_service.dart';
import '../core/certificate_viewer.dart';

class LeaveScreen extends StatefulWidget {
  const LeaveScreen({
    super.key,
    required this.store,
    required this.initialDate,
  });
  final EkipoStore store;
  final DateTime initialDate;
  @override
  State<LeaveScreen> createState() => _LeaveScreenState();
}

class _LeaveScreenState extends State<LeaveScreen> {
  late final LeaveService service;
  late int year;
  Map<String, dynamic>? data;
  String? error;
  bool busy = false, team = false;
  int _loadVersion = 0;
  String tr(String bg, String en) => widget.store.language == 'bg' ? bg : en;
  String kind(String k) =>
      {
        'paid': tr('Платен отпуск', 'Paid leave'),
        'unpaid': tr('Неплатен отпуск', 'Unpaid leave'),
        'sick': tr('Болничен', 'Sick leave'),
      }[k] ??
      k;
  String status(String k) =>
      {
        'pending': tr('Очаква решение', 'Pending'),
        'approved': tr('Одобрен', 'Approved'),
        'rejected': tr('Отказан', 'Rejected'),
        'cancelled': tr('Отменен', 'Cancelled'),
      }[k] ??
      k;
  @override
  void initState() {
    super.initState();
    service = LeaveService.forStore(widget.store);
    year = widget.initialDate.year;
    load();
  }

  Future<void> load() async {
    final version = ++_loadVersion;
    try {
      final d = await service.load(year);
      if (mounted && version == _loadVersion) {
        setState(() {
          data = d;
          error = null;
        });
      }
    } catch (_) {
      if (mounted && version == _loadVersion) {
        setState(() {
          data = null;
          error = tr(
            'Неуспешно зареждане. Проверете връзката и опитайте отново.',
            'Could not load. Check your connection and retry.',
          );
        });
      }
    }
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
      await load();
    } catch (e) {
      final code = e is StateError
          ? e.message
          : e is EkipoApiException
          ? e.message
          : '';
      final messages = {
        'no-days': tr(
          'Няма работни дни в периода.',
          'No working days in this range.',
        ),
        'overlap': tr(
          'Датите се пресичат с друга заявка.',
          'These dates overlap another request.',
        ),
        'certificate': tr(
          'Първо прикачете медицински документ.',
          'Attach the medical certificate first.',
        ),
        'balance': tr(
          'Недостатъчен остатък от отпуск.',
          'Insufficient leave balance.',
        ),
        'shifts': tr(
          'Има публикувани смени в периода. Собственикът трябва първо да промени графика.',
          'Published shifts conflict. The owner must update the schedule first.',
        ),
        'file': tr(
          'Изберете PDF, PNG или JPEG до 5 MiB.',
          'Choose a PDF, PNG or JPEG up to 5 MiB.',
        ),
        'date-range': tr(
          'Изберете период в една календарна година.',
          'Choose dates within one calendar year.',
        ),
        'storage': tr(
          'Хранилището за документи е запълнено. Свържете се с администратора.',
          'Certificate storage is full. Contact the administrator.',
        ),
      };
      if (mounted) {
        setState(
          () => error =
              messages[code] ??
              tr(
                'Неуспешно действие. Обновете заявките и опитайте отново.',
                'Action failed. Refresh requests and retry.',
              ),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> create() async {
    String type = 'paid';
    DateTimeRange? range;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => AlertDialog(
          title: Text(tr('Нова заявка', 'Request time off')),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: type,
                  isExpanded: true,
                  items: ['paid', 'unpaid', 'sick']
                      .map(
                        (k) => DropdownMenuItem(value: k, child: Text(kind(k))),
                      )
                      .toList(),
                  onChanged: (v) => update(() => type = v!),
                ),
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  icon: const Icon(Icons.date_range),
                  label: Text(
                    range == null
                        ? tr('Изберете дати', 'Choose dates')
                        : '${leaveDate(range!.start)} — ${leaveDate(range!.end)}',
                  ),
                  onPressed: () async {
                    final r = await showDateRangePicker(
                      context: ctx,
                      firstDate: DateTime(year),
                      lastDate: DateTime(year, 12, 31),
                      initialDateRange: range,
                      helpText: tr(
                        'Първи и последен ден',
                        'First and last day',
                      ),
                    );
                    if (r != null) update(() => range = r);
                  },
                ),
                if (range != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Text(
                      '${chargeableDates(leaveDate(range!.start), leaveDate(range!.end), type, data!['mine']['policy']).length} ${tr('дни', 'days')}',
                    ),
                  ),
                const SizedBox(height: 12),
                Text(
                  type == 'sick'
                      ? tr(
                          'Прикачете медицинския документ след изпращане.',
                          'Attach the medical certificate after submitting.',
                        )
                      : tr(
                          'Дните се приспадат само след одобрение.',
                          'Days are deducted only after approval.',
                        ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(tr('Назад', 'Back')),
            ),
            FilledButton(
              onPressed: range == null ? null : () => Navigator.pop(ctx, true),
              child: Text(tr('Изпрати', 'Submit')),
            ),
          ],
        ),
      ),
    );
    if (ok == true && range != null) {
      await run(
        () => service.request(
          type,
          leaveDate(range!.start),
          leaveDate(range!.end),
        ),
      );
    }
  }

  Future<void> decide(Map r, String action) async {
    final controller = TextEditingController();
    final needsReason = ['reject', 'cancel'].contains(action);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          action == 'approve'
              ? tr('Одобряване на заявка', 'Approve request')
              : action == 'withdraw'
              ? tr('Оттегляне на заявка', 'Withdraw request')
              : tr('Промяна на заявка', 'Change request'),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '${r['name']} · ${kind(r['kind'])}\n${r['from']} — ${r['until']}\n${(r['dates'] as List).length} ${tr('дни', 'days')}',
            ),
            if (needsReason)
              TextField(
                controller: controller,
                maxLength: 500,
                decoration: InputDecoration(
                  labelText: tr('Причина (задължително)', 'Reason (required)'),
                ),
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(tr('Назад', 'Back')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(tr('Потвърди', 'Confirm')),
          ),
        ],
      ),
    );
    final note = controller.text.trim();
    controller.dispose();
    if (ok == true) {
      if (needsReason && note.isEmpty) {
        setState(() => error = tr('Посочете причина.', 'Enter a reason.'));
        return;
      }
      await run(() => service.decide(r, action, note));
    }
  }

  Future<void> removeConflict(Map shift) async {
    final reason = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('Премахване на смяна', 'Remove shift')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '${shift['date'].toString().substring(0, 10)} · ${shift['start']}–${shift['end']}',
            ),
            Text(
              tr(
                'Осигурете заместник преди премахването.',
                'Arrange cover before removing this shift.',
              ),
            ),
            TextField(
              controller: reason,
              maxLength: 500,
              decoration: InputDecoration(labelText: tr('Причина', 'Reason')),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(tr('Назад', 'Back')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(tr('Премахни', 'Remove')),
          ),
        ],
      ),
    );
    final note = reason.text.trim();
    reason.dispose();
    if (ok == true && note.isNotEmpty) {
      await run(() async {
        await widget.store.api!.request(
          'POST',
          '/api/ekipo/shifts/${shift['id']}/remove',
          {'reason': note},
        );
        await widget.store.refresh();
      });
    }
  }

  Future<void> attach(Map r) => run(() async {
    final file = await openFile(
      acceptedTypeGroups: [
        const XTypeGroup(
          label: 'PDF / PNG / JPEG',
          extensions: ['pdf', 'png', 'jpg', 'jpeg'],
          uniformTypeIdentifiers: [
            'com.adobe.pdf',
            'public.png',
            'public.jpeg',
          ],
        ),
      ],
    );
    if (file == null) return;
    if (await file.length() > 5 * 1024 * 1024) throw StateError('file');
    await service.attach(r, await file.readAsBytes());
  });

  Future<void> editPolicy(Map employee) async {
    final p = employee['balance']['policy'] as Map;
    final paid = TextEditingController(text: '${p['paid']}'),
        unpaid = TextEditingController(text: '${p['unpaid']}'),
        holidays = TextEditingController(
          text: (p['holidays'] as List? ?? []).join(', '),
        );
    final days = List<int>.from(p['workdays'] ?? [1, 2, 3, 4, 5]);
    String? validation;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => AlertDialog(
          title: Text('${employee['name']} · $year'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: paid,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: kind('paid')),
                ),
                TextField(
                  controller: unpaid,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: kind('unpaid')),
                ),
                const SizedBox(height: 16),
                Text(tr('Работни дни', 'Working days')),
                Wrap(
                  spacing: 4,
                  children: [1, 2, 3, 4, 5, 6, 0]
                      .map(
                        (n) => FilterChip(
                          label: Text(
                            (widget.store.language == 'bg'
                                ? ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
                                : [
                                    'Su',
                                    'Mo',
                                    'Tu',
                                    'We',
                                    'Th',
                                    'Fr',
                                    'Sa',
                                  ])[n],
                          ),
                          selected: days.contains(n),
                          onSelected: (v) =>
                              update(() => v ? days.add(n) : days.remove(n)),
                        ),
                      )
                      .toList(),
                ),
                TextField(
                  controller: holidays,
                  decoration: InputDecoration(
                    labelText: tr(
                      'Празници (YYYY-MM-DD, …)',
                      'Holidays (YYYY-MM-DD, …)',
                    ),
                  ),
                ),
                if (validation != null)
                  Text(validation!, style: const TextStyle(color: Colors.red)),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(tr('Назад', 'Back')),
            ),
            FilledButton(
              onPressed: () {
                final a = int.tryParse(paid.text),
                    b = int.tryParse(unpaid.text);
                final dates = holidays.text
                    .split(',')
                    .map((x) => x.trim())
                    .where((x) => x.isNotEmpty);
                if (a == null ||
                    b == null ||
                    a < 0 ||
                    b < 0 ||
                    a > 366 ||
                    b > 366 ||
                    days.isEmpty ||
                    dates.any(
                      (x) =>
                          DateTime.tryParse(x)?.year != year ||
                          leaveDate(DateTime.parse(x)) != x,
                    )) {
                  update(
                    () => validation = tr(
                      'Проверете стойностите.',
                      'Check values.',
                    ),
                  );
                  return;
                }
                Navigator.pop(ctx, true);
              },
              child: Text(tr('Запази', 'Save')),
            ),
          ],
        ),
      ),
    );
    final value = {
      'paid': int.tryParse(paid.text),
      'unpaid': int.tryParse(unpaid.text),
      'workdays': days,
      'holidays': holidays.text
          .split(',')
          .map((x) => x.trim())
          .where((x) => x.isNotEmpty)
          .toList(),
    };
    paid.dispose();
    unpaid.dispose();
    holidays.dispose();
    if (ok == true) {
      await run(() => service.setPolicy(employee['id'], year, value));
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.store,
    builder: (context, _) => _content(context),
  );

  Widget _content(BuildContext context) {
    final mine = data?['mine'] as Map?;
    final owner = service.owner && data?['canApprove'] == true;
    final requests =
        (team && owner ? (data?['team']) : (mine?['requests'])) as List? ?? [];
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('Отпуски и болнични', 'Time off')),
        actions: [
          IconButton(
            tooltip: tr('Обнови', 'Refresh'),
            onPressed: busy ? null : () => run(() async {}),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: AbsorbPointer(
          absorbing: busy,
          child: ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: detailInsets(context),
            children: [
              if (busy) const LinearProgressIndicator(),
              Row(
                children: [
                  IconButton(
                    tooltip: tr('Предишна година', 'Previous year'),
                    onPressed: year <= 2020
                        ? null
                        : () {
                            setState(() {
                              year--;
                              data = null;
                            });
                            run(() async {});
                          },
                    icon: const Icon(Icons.chevron_left),
                  ),
                  Expanded(
                    child: Center(
                      child: Text(
                        '$year',
                        style: const TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: tr('Следваща година', 'Next year'),
                    onPressed: year >= 2100
                        ? null
                        : () {
                            setState(() {
                              year++;
                              data = null;
                            });
                            run(() async {});
                          },
                    icon: const Icon(Icons.chevron_right),
                  ),
                ],
              ),
              if (error != null)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(error!, semanticsLabel: error),
                  ),
                ),
              if (mine == null && error == null)
                const Center(child: CircularProgressIndicator()),
              if (mine != null) ...[
                ...['paid', 'unpaid'].map((k) {
                  final limit = mine['policy'][k] as int,
                      used = mine['${k}Used'] as int;
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(kind(k)),
                          const SizedBox(height: 8),
                          Text(
                            '${limit - used} / $limit ${tr('дни остават', 'days remaining')}',
                            style: const TextStyle(
                              fontSize: 23,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 12),
                          LinearProgressIndicator(
                            value: limit == 0 ? 0 : (used / limit).clamp(0, 1),
                          ),
                          const SizedBox(height: 8),
                          Text('$used ${tr('одобрени дни', 'approved days')}'),
                        ],
                      ),
                    ),
                  );
                }),
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.health_and_safety_outlined),
                    title: Text(kind('sick')),
                    subtitle: Text(
                      tr('Одобрени календарни дни', 'Approved calendar days'),
                    ),
                    trailing: Text(
                      '${(mine['requests'] as List).where((r) => r['kind'] == 'sick' && r['status'] == 'approved').fold<int>(0, (n, r) => n + (r['dates'] as List).length)}',
                      style: const TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Text(
                    tr(
                      'Само одобрените заявки намаляват остатъка. Болничните се отчитат отделно по календарни дни.',
                      'Only approved requests reduce balances. Sickness is counted separately in calendar days.',
                    ),
                  ),
                ),
                FilledButton.icon(
                  onPressed: create,
                  icon: const Icon(Icons.add),
                  label: Text(tr('Заяви отсъствие', 'Request time off')),
                ),
                if (!widget.store.isRemote)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Text(
                      tr(
                        'Демонстрация · използвайте само примерни документи. Данните се изчистват при рестарт.',
                        'Preview · use sample documents only. Data resets on restart.',
                      ),
                    ),
                  ),
                const SizedBox(height: 20),
                if (owner)
                  Wrap(
                    spacing: 8,
                    children: [
                      ChoiceChip(
                        label: Text(tr('Моите заявки', 'My requests')),
                        selected: !team,
                        onSelected: (_) => setState(() => team = false),
                      ),
                      ChoiceChip(
                        label: Text(
                          '${tr('Екип', 'Team')} · ${(data?['team'] as List? ?? []).where((r) => r['status'] == 'pending').length}',
                        ),
                        selected: team,
                        onSelected: (_) => setState(() => team = true),
                      ),
                    ],
                  ),
                if (requests.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(
                      tr(
                        'Няма заявки за тази година.',
                        'No requests for this year.',
                      ),
                    ),
                  ),
                ...requests.reversed.map(
                  (r) => Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${r['name']} · ${kind(r['kind'])}',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 8),
                          Chip(label: Text(status(r['status']))),
                          Text('${r['from']} — ${r['until']}'),
                          Text(
                            '${(r['dates'] as List).length} ${tr('дни', 'days')}',
                          ),
                          if (r['decisionNote'] != null)
                            Text(r['decisionNote']),
                          if (owner && r['status'] == 'pending')
                            ...(data?['conflicts'] as List? ?? [])
                                .where(
                                  (v) =>
                                      v['userId'] == r['userId'] &&
                                      v['date']
                                              .toString()
                                              .substring(0, 10)
                                              .compareTo(r['from']) >=
                                          0 &&
                                      v['date']
                                              .toString()
                                              .substring(0, 10)
                                              .compareTo(r['until']) <=
                                          0,
                                )
                                .map(
                                  (v) => ListTile(
                                    contentPadding: EdgeInsets.zero,
                                    title: Text(
                                      tr(
                                        'Конфликт със смяна',
                                        'Shift conflict',
                                      ),
                                    ),
                                    subtitle: Text(
                                      '${v['date'].toString().substring(0, 10)} · ${v['start']}–${v['end']}',
                                    ),
                                    trailing: IconButton(
                                      tooltip: tr(
                                        'Промени графика',
                                        'Update schedule',
                                      ),
                                      onPressed: () => removeConflict(v),
                                      icon: const Icon(Icons.event_busy),
                                    ),
                                  ),
                                ),
                          if (r['kind'] == 'sick' && r['documentId'] == null)
                            Text(
                              tr(
                                'Необходим е медицински документ.',
                                'A medical certificate is required.',
                              ),
                            ),
                          Wrap(
                            spacing: 8,
                            children: [
                              if (r['userId'] == service.user &&
                                  r['status'] == 'pending' &&
                                  r['kind'] == 'sick')
                                TextButton.icon(
                                  onPressed: () => attach(r),
                                  icon: const Icon(Icons.attach_file),
                                  label: Text(
                                    tr(
                                      'Документ · до 5 MiB',
                                      'Certificate · up to 5 MiB',
                                    ),
                                  ),
                                ),
                              if (r['documentId'] != null)
                                TextButton.icon(
                                  onPressed: () => run(
                                    () async => openCertificate(
                                      await service.document(r),
                                      r['documentMime'],
                                    ),
                                  ),
                                  icon: const Icon(Icons.description_outlined),
                                  label: Text(tr('Преглед', 'View')),
                                ),
                              if (r['userId'] == service.user &&
                                  r['status'] == 'pending')
                                TextButton(
                                  onPressed: () => decide(r, 'withdraw'),
                                  child: Text(tr('Оттегли', 'Withdraw')),
                                ),
                              if (owner && r['status'] == 'pending') ...[
                                FilledButton(
                                  onPressed: () => decide(r, 'approve'),
                                  child: Text(tr('Одобри', 'Approve')),
                                ),
                                TextButton(
                                  onPressed: () => decide(r, 'reject'),
                                  child: Text(tr('Откажи', 'Reject')),
                                ),
                              ],
                              if (owner && r['status'] == 'approved')
                                TextButton(
                                  onPressed: () => decide(r, 'cancel'),
                                  child: Text(
                                    tr(
                                      'Отмени и върни дните',
                                      'Cancel and restore days',
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                if (owner) ...[
                  const Divider(),
                  Text(
                    tr('Индивидуални лимити', 'Individual allowances'),
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    tr(
                      'Фирмени настройки за годината. Не променят автоматично заплатите.',
                      'Company policy for this year. Does not automatically change payroll.',
                    ),
                  ),
                  ...(data!['staff'] as List).map(
                    (u) => ListTile(
                      title: Text(u['name']),
                      subtitle: Text(
                        '${u['balance']['policy']['paid']} / ${u['balance']['policy']['unpaid']} ${tr('платени / неплатени', 'paid / unpaid')}',
                      ),
                      trailing: const Icon(Icons.tune),
                      onTap: () => editPolicy(u),
                    ),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
