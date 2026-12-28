import 'package:material_ui/material_ui.dart';

import '../brand/ekipo_brand.dart';
import '../brand/restaurant_identity.dart';
import '../core/ekipo_store.dart';
import '../ui/ekipo_theme.dart';
import '../ui/workspace_widgets.dart';
import 'today_screen.dart';
import 'chat_screen.dart';
import 'tasks_screen.dart';
import 'schedule_screen.dart';
import 'profile_screen.dart';

class WorkspaceHome extends StatefulWidget {
  final EkipoStore store;
  final VoidCallback? onLogout;
  const WorkspaceHome({super.key, required this.store, this.onLogout});
  @override
  State<WorkspaceHome> createState() => _WorkspaceHomeState();
}

class _WorkspaceHomeState extends State<WorkspaceHome>
    with WidgetsBindingObserver {
  DateTime? _lastMessage;
  bool _clocking = false;
  final _chat = ChatDraft();
  int _tab = 0;
  bool _newMessage = false;
  DateTime _selectedDay = DateUtils.dateOnly(DateTime.now());
  String t(String bg, String en) => widget.store.language == 'bg' ? bg : en;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _lastMessage = widget.store.messages.lastOrNull?.createdAt;
    widget.store.addListener(_incoming);
  }

  void _select(int tab) {
    if (_tab == tab) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _tab = tab;
      if (_tab == 2) _newMessage = false;
    });
  }

  void _incoming() {
    final s = widget.store;
    final message = s.messages.lastOrNull;
    if (message == null ||
        (_lastMessage != null && !message.createdAt.isAfter(_lastMessage!))) {
      return;
    }
    _lastMessage = message.createdAt;
    if (s.isRemote &&
        !s.owns(message) &&
        _tab != 2 &&
        !_newMessage &&
        mounted) {
      _newMessage = true;
      if (ModalRoute.isCurrentOf(context) == true) {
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
              onPressed: () {
                if (mounted) _select(2);
              },
            ),
          ),
        );
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    widget.store.setForeground(state == AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.store.removeListener(_incoming);
    _chat.dispose();
    super.dispose();
  }

  Future<void> _toggleShift() async {
    if (_clocking) return;
    final s = widget.store;
    setState(() => _clocking = true);
    try {
      await (s.isOnShift ? s.stopShift() : s.startShift());
    } catch (_) {
      if (mounted && !s.sessionExpired) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              t(
                'Смяната не е потвърдена. Проверете статуса.',
                'Shift not confirmed. Check its status.',
              ),
            ),
          ),
        );
        if (s.isRemote) await refreshWorkspace(s.refresh);
      }
    } finally {
      if (mounted) setState(() => _clocking = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.store,
    builder: (context, _) => _shell(context),
  );

  Widget _shell(BuildContext context) {
    final s = widget.store;
    final colors = Theme.of(context).colorScheme;
    final labels = [
      t('Днес', 'Today'),
      t('Задачи', 'Tasks'),
      t('Чат', 'Chat'),
      t('График', 'Schedule'),
      t('Профил', 'Profile'),
    ];
    const icons = [
      Icons.dashboard_outlined,
      Icons.checklist_rounded,
      Icons.chat_bubble_outline,
      Icons.calendar_today_outlined,
      Icons.person_outline,
    ];
    const filled = [
      Icons.dashboard_rounded,
      Icons.checklist_rounded,
      Icons.chat_bubble_rounded,
      Icons.calendar_today_rounded,
      Icons.person_rounded,
    ];
    Widget icon(int i) => i == 2 && _newMessage
        ? Badge(
            label: Semantics(label: t('Ново съобщение', 'New message')),
            child: Icon(icons[i]),
          )
        : Icon(icons[i]);
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    final size = MediaQuery.sizeOf(context);
    final rail = size.width >= 760 && size.height >= 540;
    final screen = switch (_tab) {
      1 => TasksScreen(store: s),
      2 => ChatScreen(store: s, draft: _chat),
      3 => ScheduleScreen(
        store: s,
        selectedDay: _selectedDay,
        onSelected: (date) => setState(() => _selectedDay = date),
      ),
      4 => ProfileScreen(store: s, onLogout: widget.onLogout),
      _ => TodayScreen(
        store: s,
        clocking: _clocking,
        toggle: _toggleShift,
        onSchedule: (date) {
          _selectedDay = date;
          _select(3);
        },
        onTasks: () => _select(1),
        onChat: () => _select(2),
      ),
    };
    return Scaffold(
      appBar: typing
          ? null
          : AppBar(
              toolbarHeight: 65,
              titleSpacing: 19,
              title: const EkipoBrand(size: 34),
              actions: [
                Padding(
                  padding: const EdgeInsets.only(right: 18),
                  child: RestaurantIdentity(name: s.restaurantName),
                ),
              ],
            ),
      body: SafeArea(
        child: Row(
          children: [
            if (rail)
              NavigationRail(
                backgroundColor: colors.surface,
                labelType: NavigationRailLabelType.all,
                scrollable: true,
                minWidth: 100,
                groupAlignment: -.75,
                selectedIndex: _tab,
                onDestinationSelected: _select,
                destinations: List.generate(
                  5,
                  (i) => NavigationRailDestination(
                    icon: icon(i),
                    selectedIcon: Icon(filled[i]),
                    label: Text(labels[i]),
                  ),
                ),
              ),
            Expanded(
              child: Column(
                children: [
                  if (!typing && !s.isRemote && widget.onLogout != null)
                    TextButton.icon(
                      onPressed: widget.onLogout,
                      icon: const Icon(Icons.switch_account_outlined),
                      label: Text(t('Смени профила', 'Switch profile')),
                    ),
                  if (!typing && (!s.isRemote || s.syncFailed))
                    ColoredBox(
                      color: s.isRemote
                          ? colors.errorContainer
                          : colors.primaryContainer,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 18,
                          vertical: 6,
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Semantics(
                                liveRegion: s.syncFailed,
                                child: Text(
                                  s.isRemote
                                      ? t(
                                          'Обновяването е неуспешно. Данните може да са остарели.',
                                          'Refresh failed. Showing the last known data.',
                                        )
                                      : t(
                                          'Демо · промените се пазят до рестарт',
                                          'Demo · changes last until restart',
                                        ),
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: s.isRemote
                                        ? colors.onErrorContainer
                                        : colors.onPrimaryContainer,
                                  ),
                                ),
                              ),
                            ),
                            if (s.isRemote)
                              IconButton(
                                tooltip: t('Обнови', 'Refresh'),
                                onPressed: () => refreshWorkspace(s.refresh),
                                icon: const Icon(Icons.refresh),
                              ),
                          ],
                        ),
                      ),
                    ),
                  Expanded(
                    child: Align(
                      alignment: Alignment.topCenter,
                      child: ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: _tab == 0 ? 980 : 760,
                        ),
                        child: PageEntrance(key: ValueKey(_tab), child: screen),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: typing || rail
          ? null
          : NavigationBar(
              animationDuration: MediaQuery.disableAnimationsOf(context)
                  ? Duration.zero
                  : const Duration(milliseconds: 170),
              selectedIndex: _tab,
              onDestinationSelected: _select,
              destinations: List.generate(
                5,
                (i) => NavigationDestination(
                  icon: icon(i),
                  selectedIcon: Icon(filled[i]),
                  label: labels[i],
                ),
              ),
            ),
    );
  }
}
