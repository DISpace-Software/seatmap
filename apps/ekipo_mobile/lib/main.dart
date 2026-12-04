import 'features/training_screen.dart';
import 'features/google_calendar_screen.dart';

import 'package:material_ui/material_ui.dart';

import 'brand/ekipo_brand.dart';
import 'brand/restaurant_identity.dart';

import 'core/ekipo_store.dart';
import 'features/demo_entry.dart';
import 'features/tasks_screen.dart';
import 'features/chat_screen.dart';
import 'features/server_entry.dart';
import 'features/payroll_screen.dart';
import 'features/leave_screen.dart';
import 'core/leave_service.dart';

const ink = Color(0xff211b36);
const violet = Color(0xff7954c5);
const lime = Color(0xffdbf59a);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const demo = bool.fromEnvironment('EKIPO_DEMO', defaultValue: false);
  if (!demo) {
    runApp(
      EkipoStartup(
        child: ServerEntry(
          url: const String.fromEnvironment('EKIPO_API_URL'),
          tenant: const String.fromEnvironment('EKIPO_TENANT_ID'),
          workspace: (store, logout) =>
              EkipoApp(store: store, onLogout: logout),
        ),
      ),
    );
    return;
  }
  runApp(
    EkipoStartup(
      child: DemoEntry(
        workspace: (store, logout) => EkipoApp(
          key: ValueKey(store.actorId),
          store: store,
          onLogout: logout,
        ),
      ),
    ),
  );
}

class EkipoApp extends StatelessWidget {
  final EkipoStore store;
  final VoidCallback? onLogout;
  const EkipoApp({super.key, required this.store, this.onLogout});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: store,
    builder: (_, _) => MaterialApp(
      title: 'EKIPO',
      debugShowCheckedModeBanner: false,
      locale: Locale(store.language),
      supportedLocales: const [Locale('bg'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: violet,
          surface: const Color(0xfffbfaff),
        ),
        scaffoldBackgroundColor: const Color(0xfff5f3f9),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xfff5f3f9),
          foregroundColor: ink,
          centerTitle: false,
          elevation: 0,
          scrolledUnderElevation: 0,
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(16),
            borderSide: const BorderSide(color: Color(0xffe6e1ef)),
          ),
        ),
        cardTheme: CardThemeData(
          elevation: 0,
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(22),
          ),
        ),
        navigationBarTheme: NavigationBarThemeData(
          height: 70,
          backgroundColor: Colors.white,
          indicatorColor: const Color(0xffe9dfff),
          labelTextStyle: WidgetStateProperty.all(
            const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
          ),
        ),
      ),
      home: WorkspaceHome(store: store, onLogout: onLogout),
    ),
  );
}

class WorkspaceHome extends StatefulWidget {
  final EkipoStore store;
  final VoidCallback? onLogout;
  const WorkspaceHome({super.key, required this.store, this.onLogout});
  @override
  State<WorkspaceHome> createState() => _WorkspaceHomeState();
}

class _WorkspaceHomeState extends State<WorkspaceHome>
    with WidgetsBindingObserver {
  String? _lastMessage;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _lastMessage = widget.store.messages.lastOrNull?.id;
    widget.store.addListener(_incoming);
  }

  void _incoming() {
    final message = widget.store.messages.lastOrNull;
    if (widget.store.isRemote &&
        message != null &&
        message.id != _lastMessage &&
        message.authorId != widget.store.actorId &&
        tab != 2 &&
        mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            t(
              'Ново съобщение от ${message.author}',
              'New message from ${message.author}',
            ),
          ),
          action: SnackBarAction(
            label: t('Отвори', 'Open'),
            onPressed: () => setState(() => tab = 2),
          ),
        ),
      );
    }
    _lastMessage = message?.id;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    widget.store.setForeground(state == AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.store.removeListener(_incoming);
    super.dispose();
  }

  int tab = 0;
  DateTime selectedDay = DateTime.now();
  String t(String bg, String en) => widget.store.language == 'bg' ? bg : en;
  Future<void> action(Future<void> Function() work) async {
    try {
      await work();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              t(
                'Промяната не е запазена. Опитайте отново.',
                'Could not save. Please try again.',
              ),
            ),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.store;
    final titles = [
      t('Днес', 'Today'),
      t('Задачи', 'Tasks'),
      t('Чат', 'Chat'),
      t('График', 'Schedule'),
      t('Профил', 'Profile'),
    ];
    final screens = [
      today(),
      TasksScreen(store: s),
      ChatScreen(store: s),
      schedule(),
      profile(),
    ];
    return Scaffold(
      appBar: AppBar(
        centerTitle: false,
        toolbarHeight: 66,
        titleSpacing: 20,
        title: const EkipoBrand(size: 34),
        bottom: !s.isRemote && widget.onLogout != null
            ? PreferredSize(
                preferredSize: const Size.fromHeight(44),
                child: SizedBox(
                  width: double.infinity,
                  height: 44,
                  child: TextButton.icon(
                    onPressed: widget.onLogout,
                    icon: const Icon(Icons.switch_account_outlined),
                    label: Text(t('Смени профила', 'Switch profile')),
                  ),
                ),
              )
            : null,
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16),
            child: RestaurantIdentity(name: s.restaurantName),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (!s.isRemote || s.syncFailed)
              Container(
                width: double.infinity,
                color: const Color(0xffeee8f6),
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 7,
                ),
                child: Text(
                  s.isRemote
                      ? (s.syncFailed
                            ? t(
                                'Няма връзка · промените не са изпратени',
                                'Offline · changes have not been sent',
                              )
                            : t(
                                'Свързано · обновяване на всеки 8 сек.',
                                'Connected · updates every 8 sec.',
                              ))
                      : t(
                          'Локална демоверсия · данните са само на това устройство',
                          'Local demo · data stays on this device',
                        ),
                  style: const TextStyle(
                    fontSize: 11,
                    color: Color(0xff65547d),
                  ),
                ),
              ),
            Expanded(
              child: Align(
                alignment: Alignment.topCenter,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 760),
                  child: AnimatedSwitcher(
                    duration: const Duration(milliseconds: 180),
                    child: KeyedSubtree(
                      key: ValueKey(tab),
                      child: screens[tab],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: MediaQuery.viewInsetsOf(context).bottom > 0
          ? null
          : NavigationBar(
              selectedIndex: tab,
              onDestinationSelected: (i) => setState(() => tab = i),
              destinations: List.generate(
                5,
                (i) => NavigationDestination(
                  icon: Icon(
                    [
                      Icons.space_dashboard_outlined,
                      Icons.checklist_rounded,
                      Icons.chat_bubble_outline,
                      Icons.calendar_month_outlined,
                      Icons.person_outline,
                    ][i],
                  ),
                  label: titles[i],
                ),
              ),
            ),
    );
  }

  Widget heading(String over, String title) => Padding(
    padding: const EdgeInsets.only(top: 4, bottom: 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          over.toUpperCase(),
          style: const TextStyle(
            fontSize: 11,
            letterSpacing: 2,
            color: violet,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          title,
          style: const TextStyle(
            fontSize: 28,
            fontWeight: FontWeight.w800,
            color: ink,
          ),
        ),
      ],
    ),
  );
  Widget tile(
    IconData icon,
    String title,
    String subtitle, {
    VoidCallback? onTap,
  }) => Card(
    child: ListTile(
      contentPadding: const EdgeInsets.all(14),
      leading: CircleAvatar(
        backgroundColor: const Color(0xffeee6fa),
        child: Icon(icon, color: violet),
      ),
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
      subtitle: Text(subtitle),
      trailing: onTap == null ? null : const Icon(Icons.arrow_forward_rounded),
      onTap: onTap,
    ),
  );
  Widget today() {
    final s = widget.store;
    final active = s.activeShiftStartedAt != null;
    return ListView(
      key: const PageStorageKey('today'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.all(20),
      children: [
        heading(
          t('Твоят работен ден', 'Your working day'),
          t('Здравей, ${s.actorName}', 'Hello, ${s.actorName}'),
        ),
        tile(
          Icons.school_outlined,
          t('Обучение', 'Training'),
          t(
            'Програми, материали и напредък',
            'Programmes, materials and progress',
          ),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TrainingScreen(store: widget.store),
            ),
          ),
        ),
        Container(
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: ink,
            borderRadius: BorderRadius.circular(26),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(
                    active
                        ? Icons.radio_button_checked
                        : Icons.wb_sunny_outlined,
                    color: lime,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      t(
                        active ? 'СМЯНАТА Е АКТИВНА' : 'ГОТОВИ ЗА СМЯНАТА',
                        active ? 'SHIFT IN PROGRESS' : 'READY FOR YOUR SHIFT',
                      ),
                      style: const TextStyle(
                        color: lime,
                        fontSize: 11,
                        letterSpacing: 1.3,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 22),
              Text(
                t(
                  active ? 'Смяната започна.' : 'Начало на смяната',
                  active ? 'Your shift has started.' : 'Start your shift',
                ),
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 27,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 14),
              Text(
                t(
                  'Отчетено време: ${s.workedMinutes.toStringAsFixed(0)} мин',
                  'Recorded time: ${s.workedMinutes.toStringAsFixed(0)} min',
                ),
                style: const TextStyle(color: Color(0xffc7bddb)),
              ),
              const SizedBox(height: 22),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: lime,
                  foregroundColor: ink,
                  minimumSize: const Size(double.infinity, 50),
                ),
                onPressed: () => action(active ? s.stopShift : s.startShift),
                icon: Icon(
                  active ? Icons.stop_rounded : Icons.play_arrow_rounded,
                ),
                label: Text(
                  t(
                    active ? 'Приключи смяната' : 'Започни смяна',
                    active ? 'Finish shift' : 'Start shift',
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 22),
        tile(
          Icons.task_alt,
          t('Задачи за екипа', 'Team tasks'),
          t(
            '${s.tasks.where((x) => x.status != 'done').length} активни задачи',
            '${s.tasks.where((x) => x.status != 'done').length} active tasks',
          ),
          onTap: () => setState(() => tab = 1),
        ),
        tile(
          Icons.forum_outlined,
          t('Чат на екипа', 'Team chat'),
          t('Обсъдете задача с екипа', 'Discuss a task with your team'),
          onTap: () => setState(() => tab = 2),
        ),
        tile(
          Icons.calendar_month,
          t('Следващите смени', 'Upcoming shifts'),
          t('Виж седмичния график', 'View the weekly schedule'),
          onTap: () => setState(() => tab = 3),
        ),
      ],
    );
  }

  Widget schedule() => ListView(
    key: const PageStorageKey('schedule'),
    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
    padding: const EdgeInsets.all(20),
    children: [
      heading(
        t('Смени и почивни дни', 'Shifts and days off'),
        t('Моят график', 'My schedule'),
      ),
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: OutlinedButton.icon(
          icon: const Icon(Icons.beach_access_outlined),
          label: Text(t('Отпуски и болнични', 'Time off and sickness')),
          onPressed: () async {
            await Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) =>
                    LeaveScreen(store: widget.store, initialDate: selectedDay),
              ),
            );
            if (mounted) setState(() {});
          },
        ),
      ),
      OutlinedButton.icon(
        icon: const Icon(Icons.event_available_outlined),
        label: const Text('Google Calendar'),
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => GoogleCalendarScreen(store: widget.store),
          ),
        ),
      ),
      Card(
        child: CalendarDatePicker(
          initialDate: selectedDay,
          firstDate: DateTime(2020),
          lastDate: DateTime(2100),
          onDateChanged: (day) => setState(() => selectedDay = day),
        ),
      ),
      FutureBuilder<Map<String, dynamic>>(
        future: LeaveService.forStore(widget.store).load(selectedDay.year),
        builder: (context, snapshot) {
          final requests = (snapshot.data?['mine']['requests'] as List? ?? [])
              .where(
                (r) =>
                    r['status'] == 'approved' &&
                    r['from'].compareTo(leaveDate(selectedDay)) <= 0 &&
                    r['until'].compareTo(leaveDate(selectedDay)) >= 0,
              );
          if (requests.isEmpty) return const SizedBox.shrink();
          return Card(
            child: ListTile(
              leading: const Icon(Icons.event_available, color: Colors.green),
              title: Text(t('Одобрено отсъствие', 'Approved time off')),
              subtitle: Text(
                requests.map((r) => '${r['from']} — ${r['until']}').join('\n'),
              ),
            ),
          );
        },
      ),
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 14),
        child: Text(
          '${selectedDay.day}.${selectedDay.month}.${selectedDay.year}',
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
        ),
      ),
      if (!widget.store.shifts.any(
        (s) => DateUtils.isSameDay(s.date, selectedDay),
      ))
        tile(
          Icons.event_available,
          t('Няма планирана смяна', 'No scheduled shift'),
          t(
            'За избрания ден няма смяна.',
            'There is no shift for the selected day.',
          ),
        ),
      ...widget.store.shifts
          .where((s) => DateUtils.isSameDay(s.date, selectedDay))
          .map(
            (s) => Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Row(
                  children: [
                    Container(
                      width: 56,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xffeee6fa),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Column(
                        children: [
                          Text(
                            '${s.date.day}',
                            style: const TextStyle(
                              fontSize: 25,
                              fontWeight: FontWeight.w800,
                              color: violet,
                            ),
                          ),
                          Text('${s.date.month}'.padLeft(2, '0')),
                        ],
                      ),
                    ),
                    const SizedBox(width: 18),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${s.start} — ${s.end}',
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            t(
                              '${s.department} · ${widget.store.restaurantName}',
                              '${s.department} · ${widget.store.restaurantName}',
                            ),
                            style: const TextStyle(color: Colors.grey),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.schedule, color: violet),
                  ],
                ),
              ),
            ),
          ),
    ],
  );
  Widget profile() => ListView(
    key: const PageStorageKey('profile'),
    keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
    padding: const EdgeInsets.all(20),
    children: [
      if (widget.onLogout != null)
        Align(
          alignment: Alignment.centerRight,
          child: TextButton.icon(
            onPressed: widget.onLogout,
            icon: const Icon(Icons.logout),
            label: Text(t('Изход', 'Sign out')),
          ),
        ),
      heading(t('Моят профил', 'My profile'), widget.store.actorName),
      tile(
        Icons.school_outlined,
        t('Обучение', 'Training'),
        t(
          'Програми, материали и напредък',
          'Programmes, materials and progress',
        ),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TrainingScreen(store: widget.store),
          ),
        ),
      ),
      if (['owner', 'developer'].contains(widget.store.role.toLowerCase()))
        tile(
          Icons.payments_outlined,
          t('Заплати на екипа', 'Team payroll'),
          t('Часове, ставки и начисления', 'Hours, rates and accruals'),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => PayrollScreen(store: widget.store),
            ),
          ),
        ),
      tile(
        Icons.verified_user_outlined,
        widget.store.isRemote
            ? widget.store.role
            : '${widget.store.role} · DEMO',
        widget.store.restaurantName,
      ),
      tile(
        Icons.timer_outlined,
        t('Отчетено работно време', 'Recorded work time'),
        '${widget.store.workedMinutes.toStringAsFixed(0)} min',
      ),
      if (widget.store.payroll != null) ...[
        tile(
          Icons.account_balance_wallet_outlined,
          t(
            'Начислено за ${widget.store.payroll!['month']}',
            'Accrued for ${widget.store.payroll!['month']}',
          ),
          '${widget.store.payroll!['estimatedGross']} ${widget.store.payroll!['currency']}',
        ),
        tile(
          Icons.price_change_outlined,
          t('Часова ставка', 'Hourly rate'),
          widget.store.payroll!['hourlyRate'] == null
              ? t('Не е зададена', 'Not configured')
              : '${widget.store.payroll!['hourlyRate']} ${widget.store.payroll!['currency']} / h',
        ),
        if (widget.store.payroll!['hasUnratedTime'] == true)
          Text(
            t(
              'Има смени без зададена ставка. Управляващият трябва да ги провери.',
              'Some sessions have no hourly rate. Ask your manager to review.',
            ),
          ),
      ],
      const SizedBox(height: 20),
      Text(
        t('Език на приложението', 'App language'),
        style: const TextStyle(fontWeight: FontWeight.bold),
      ),
      const SizedBox(height: 12),
      SegmentedButton<String>(
        segments: const [
          ButtonSegment(value: 'bg', label: Text('Български')),
          ButtonSegment(value: 'en', label: Text('English')),
        ],
        selected: {widget.store.language},
        onSelectionChanged: (v) =>
            action(() => widget.store.setLanguage(v.first)),
      ),
      const SizedBox(height: 24),
      Text(
        widget.store.isRemote
            ? t(
                'Начислението е оценка по завършени смени, преди данъци и допълнителни корекции. Push известията още не са активирани.',
                'Accrual is an estimate from completed sessions, before taxes and adjustments. Push notifications are not activated yet.',
              )
            : t(
                'Това е работещ локален прототип. Вход с покана, синхронизация, известия и заплати ще се свържат със сървъра. Данните тук не са официален отчет за заплащане.',
                'This is a working local prototype. Invitation login, sync, notifications and payroll need server integration. These records are not official payroll.',
              ),
        style: const TextStyle(color: Colors.grey, height: 1.6),
      ),
    ],
  );
}
