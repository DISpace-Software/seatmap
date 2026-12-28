import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../domain/models.dart';
import '../../domain/lunch.dart';
import '../../state/app_controller.dart';
import '../theme.dart';
import '../components.dart';
import 'seat_map_screen.dart';

String _label(AppController controller, String bg, String en, String ru) =>
    switch (controller.appLanguageCode) {
      'bg' => bg,
      'en' => en,
      _ => ru,
    };
String _money(int cents) => '${(cents / 100).toStringAsFixed(2)} €';

class LunchEntry extends StatelessWidget {
  const LunchEntry({
    super.key,
    required this.controller,
    required this.restaurants,
    this.onViewBookings,
  });
  final AppController controller;
  final List<Restaurant> restaurants;
  final VoidCallback? onViewBookings;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 12, bottom: 10),
    child: Material(
      color: SeatMapColors.lavenderSoft,
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        leading: const Icon(
          Icons.lunch_dining_outlined,
          color: SeatMapColors.peach,
        ),
        title: Text(
          _label(controller, 'Обедно меню', 'Lunch menu', 'Обеденное меню'),
          style: const TextStyle(fontWeight: FontWeight.bold),
        ),
        subtitle: Text(
          _label(
            controller,
            'Днес · ястия и цени',
            'Today · dishes and prices',
            'Сегодня · блюда и цены',
          ),
        ),
        trailing: const Icon(
          Icons.arrow_forward_rounded,
          color: SeatMapColors.lavender,
        ),
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute<void>(
            builder: (_) => LunchScreen(
              controller: controller,
              restaurants: restaurants,
              onViewBookings: onViewBookings,
            ),
          ),
        ),
      ),
    ),
  );
}

class LunchScreen extends StatefulWidget {
  const LunchScreen({
    super.key,
    required this.controller,
    required this.restaurants,
    this.onViewBookings,
  });
  final AppController controller;
  final List<Restaurant> restaurants;
  final VoidCallback? onViewBookings;
  @override
  State<LunchScreen> createState() => _LunchState();
}

class _LunchState extends State<LunchScreen> with WidgetsBindingObserver {
  final menus = <String, LunchMenu>{};
  final failures = <String>{};
  final carts = <String, Map<int, int>>{};
  final search = TextEditingController();
  Timer? timer;
  int generation = 0;
  bool loading = true, busy = false;
  int? limit;
  AppController get c => widget.controller;
  String t(String bg, String en, String ru) => _label(c, bg, en, ru);
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    search.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      refresh();
    } else if (state == AppLifecycleState.paused) {
      timer?.cancel();
    }
  }

  void message(String text) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> refresh() async {
    timer?.cancel();
    final run = ++generation;
    final next = <String, LunchMenu>{}, failed = <String>{};
    if (!loading) setState(() => loading = true);
    final restaurants = widget.restaurants;
    for (var i = 0; i < restaurants.length; i += 4) {
      await Future.wait(
        restaurants.skip(i).take(4).map((r) async {
          try {
            final m = await c.repository.lunch(r);
            if (m != null) next[r.id] = m;
          } catch (_) {
            failed.add(r.id);
          }
        }),
      );
      if (!mounted || run != generation) return;
    }
    var changed = false;
    carts.removeWhere((id, items) {
      if (failed.contains(id)) return false;
      final old = menus[id], current = next[id];
      if (old == null ||
          current == null ||
          old.date != current.date ||
          old.revision != current.revision ||
          old.subtotal(items) != current.subtotal(items)) {
        changed = changed || items.isNotEmpty;
        return true;
      }
      return false;
    });
    setState(() {
      menus.removeWhere((id, _) => !failed.contains(id));
      menus.addAll(next);
      failures
        ..clear()
        ..addAll(failed);
      loading = false;
    });
    if (changed) {
      message(
        t(
          'Менюто е променено. Изберете отново.',
          'Menu changed. Please select again.',
          'Меню изменилось. Выберите блюда заново.',
        ),
      );
    }
    timer = Timer(const Duration(minutes: 1), refresh);
  }

  Future<void> book(Restaurant r, LunchMenu m, Map<int, int> cart) async {
    if (busy) return;
    final note = cart.isEmpty
        ? ''
        : 'Обедно меню (запитване, не е поръчка) · ${m.date} · ${m.dishes.where((d) => cart.containsKey(d.id)).map((d) => '${cart[d.id]} × ${d.name}').join(', ')}';
    if (note.length > 500) {
      message(
        t(
          'Изберете по-малко ястия.',
          'Select fewer dishes.',
          'Сократите список блюд для пожелания.',
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      final detail = await c.loadRestaurantDetail(r);
      if (!mounted) return;
      final date = DateTime.parse(m.date);
      final times = c.repository
          .timesFor(detail, date)
          .where(
            (time) => time.compareTo(m.start) >= 0 && time.compareTo(m.end) < 0,
          )
          .toList();
      if (times.isEmpty) {
        message(
          t(
            'Няма час за обяд.',
            'No lunch times available.',
            'Нет времени для брони на обед.',
          ),
        );
        return;
      }
      final max = detail.floorPlan.publicMaxGuests.clamp(1, 20);
      var guests = c.guestCount.clamp(1, max);
      String time = times.first;
      final accepted = await showModalBottomSheet<bool>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => SingleChildScrollView(
            padding: const EdgeInsets.all(22),
            child: SafeArea(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r.name, style: Theme.of(ctx).textTheme.titleLarge),
                  Text(m.date),
                  Row(
                    children: [
                      IconButton(
                        onPressed: guests > 1
                            ? () => update(() => guests--)
                            : null,
                        icon: const Icon(Icons.remove_circle_outline),
                      ),
                      Text('${t("Гости", "Guests", "Гостей")} · $guests'),
                      IconButton(
                        onPressed: guests < max
                            ? () => update(() => guests++)
                            : null,
                        icon: const Icon(Icons.add_circle_outline),
                      ),
                    ],
                  ),
                  Wrap(
                    spacing: 8,
                    children: times
                        .map(
                          (x) => ChoiceChip(
                            label: Text(x),
                            selected: time == x,
                            onSelected: (_) => update(() => time = x),
                          ),
                        )
                        .toList(),
                  ),
                  if (note.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      child: Text(
                        t(
                          'Ястията са пожелание към резервацията. Потвърдете ги с ресторанта.',
                          'Dishes will be a request on the booking. Confirm with the restaurant.',
                          'Блюда будут пожеланием к брони. Их нужно подтвердить с рестораном.',
                        ),
                      ),
                    ),
                  PrimaryButton(
                    label: t('Избери маса', 'Choose a table', 'Выбрать стол'),
                    onPressed: () => Navigator.pop(ctx, true),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      if (!mounted || accepted != true) return;
      final latest = await c.repository.lunch(r);
      if (!mounted) return;
      if (latest == null ||
          latest.date != m.date ||
          latest.revision != m.revision ||
          latest.start != m.start ||
          latest.end != m.end ||
          !c.repository.timesFor(detail, date).contains(time)) {
        message(
          t(
            'Проверете часа и менюто.',
            'Review the time and menu.',
            'Проверьте время и меню ещё раз.',
          ),
        );
        unawaited(refresh());
        return;
      }
      c.setSearch(date: date, time: time, guests: guests);
      if (!mounted) return;
      await Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => SeatMapScreen(
            controller: c,
            restaurant: detail,
            lunchNote: note,
            onViewBookings: widget.onViewBookings,
          ),
        ),
      );
    } catch (_) {
      if (mounted) {
        message(t('Опитайте отново.', 'Please retry.', 'Повторите попытку.'));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> pickup(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    if (mounted) {
      message(
        t(
          'Сайтът не се отвори.',
          'Could not open website.',
          'Не удалось открыть сайт.',
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final query = search.text.trim().toLowerCase();
    return Scaffold(
      appBar: AppBar(
        title: Text(t('Обедно меню', 'Lunch menu', 'Обеденное меню')),
        actions: [
          IconButton(
            onPressed: loading ? null : refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: refresh,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 30),
            children: [
              TextField(
                controller: search,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  hintText: t(
                    'Ястие или ресторант',
                    'Dish or restaurant',
                    'Блюдо или ресторан',
                  ),
                  suffixIcon: query.isEmpty
                      ? null
                      : IconButton(
                          icon: const Icon(Icons.close),
                          onPressed: () => setState(search.clear),
                        ),
                ),
              ),
              Wrap(
                spacing: 8,
                children: [
                  for (final n in [null, 500, 1000, 1500])
                    ChoiceChip(
                      label: Text(
                        n == null
                            ? t('Всички', 'All', 'Все')
                            : '≤ ${n ~/ 100} €',
                      ),
                      selected: limit == n,
                      onSelected: (_) => setState(() => limit = n),
                    ),
                ],
              ),
              if (loading) const LinearProgressIndicator(),
              for (final r in widget.restaurants)
                Padding(
                  padding: const EdgeInsets.only(top: 14),
                  child: card(r, query),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget card(Restaurant r, String query) {
    final m = menus[r.id], cart = carts.putIfAbsent(r.id, () => {});
    final failed = failures.contains(r.id);
    if (failed || m == null) {
      if (loading) return const SizedBox.shrink();
      return ListTile(
        title: Text(r.name),
        subtitle: Text(
          failed
              ? t(
                  'Грешка при зареждане',
                  'Could not load lunch',
                  'Не удалось получить меню',
                )
              : t(
                  'В момента няма публикувано обедно меню.',
                  'No lunch menu is available right now.',
                  'Сейчас нет опубликованного обеда.',
                ),
        ),
        trailing: failed
            ? IconButton(onPressed: refresh, icon: const Icon(Icons.refresh))
            : null,
      );
    }
    final link = m.pickupLink(r.id, cart);
    final matches = m.dishes
        .where(
          (d) =>
              (limit == null || d.cents <= limit!) &&
              '${r.name} ${d.name} ${d.description} ${d.category}'
                  .toLowerCase()
                  .contains(query),
        )
        .toList();
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: SeatMapColors.surface,
        borderRadius: BorderRadius.circular(22),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            r.name,
            style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
          ),
          Text(
            '${m.date}   ·   ${m.start} – ${m.end}',
            style: const TextStyle(color: SeatMapColors.peach),
          ),
          const SizedBox(height: 12),
          InkWell(
            onTap: () => showDialog<void>(
              context: context,
              builder: (ctx) => Dialog.fullscreen(
                child: SafeArea(
                  child: Column(
                    children: [
                      const Align(
                        alignment: Alignment.centerRight,
                        child: CloseButton(),
                      ),
                      Expanded(
                        child: InteractiveViewer(
                          maxScale: 6,
                          child: Center(
                            child: Image.memory(
                              m.photo,
                              errorBuilder: (_, _, _) =>
                                  const Icon(Icons.broken_image_outlined),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Stack(
                alignment: Alignment.bottomRight,
                children: [
                  Image.memory(
                    m.photo,
                    width: double.infinity,
                    height: m.dishes.isEmpty
                        ? 320
                        : (MediaQuery.sizeOf(context).width * 0.30)
                              .clamp(108.0, 256.0)
                              .toDouble(),
                    fit: m.dishes.isEmpty ? BoxFit.contain : BoxFit.cover,
                    cacheWidth: 900,
                    errorBuilder: (_, _, _) =>
                        const Icon(Icons.broken_image_outlined),
                  ),
                  Container(
                    color: Colors.black87,
                    padding: const EdgeInsets.all(7),
                    child: Text(t('Увеличи ↗', 'Enlarge ↗', 'Увеличить ↗')),
                  ),
                ],
              ),
            ),
          ),
          if (matches.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(
                m.dishes.isEmpty
                    ? t(
                        'Само снимка · без търсене по ястия',
                        'Photo only · no dish search',
                        'Только фото · без поиска по блюдам',
                      )
                    : t('Няма съвпадения', 'No matches', 'Нет совпадений'),
              ),
            ),
          for (final d in matches) ...[
            const Divider(height: 24),
            if (d.category.isNotEmpty)
              Text(
                d.category,
                style: const TextStyle(
                  fontSize: 12,
                  color: SeatMapColors.lavender,
                ),
              ),
            Text(
              d.name,
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
            ),
            if (d.description.isNotEmpty)
              Text(
                d.description,
                style: const TextStyle(color: SeatMapColors.muted),
              ),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  [
                    _money(d.cents),
                    if (d.grams != null) '${d.grams} g',
                  ].join(' · '),
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (cart.containsKey(d.id)) ...[
                      IconButton(
                        tooltip: '− ${d.name}',
                        icon: const Icon(Icons.remove_circle_outline),
                        onPressed: () => setState(() {
                          if (cart[d.id] == 1) {
                            cart.remove(d.id);
                          } else {
                            cart[d.id] = cart[d.id]! - 1;
                          }
                        }),
                      ),
                      Text('${cart[d.id]}'),
                    ],
                    IconButton(
                      tooltip: '+ ${d.name}',
                      icon: const Icon(
                        Icons.add_circle,
                        color: SeatMapColors.lavender,
                      ),
                      onPressed:
                          (cart[d.id] ?? 0) >= 20 ||
                              (!cart.containsKey(d.id) && cart.length >= 40)
                          ? null
                          : () => setState(
                              () => cart[d.id] = (cart[d.id] ?? 0) + 1,
                            ),
                    ),
                  ],
                ),
              ],
            ),
          ],
          if (cart.isNotEmpty) ...[
            const Divider(),
            for (final d in m.dishes.where((d) => cart.containsKey(d.id)))
              Text('${cart[d.id]} × ${d.name}'),
            Text(
              _money(m.subtotal(cart)),
              style: const TextStyle(fontSize: 21, fontWeight: FontWeight.bold),
            ),
          ],
          const SizedBox(height: 10),
          if (link != null) ...[
            PrimaryButton(
              label: [
                t('За вкъщи', 'Pickup', 'Самовывоз'),
                if (cart.isNotEmpty) _money(m.pickupTotal(cart)),
              ].join(' · '),
              onPressed: loading || busy ? null : () => pickup(link),
            ),
            Text(
              t(
                    'Изберете час и потвърдете на сайта.',
                    'Choose time and confirm on the website.',
                    'Выбор времени и подтверждение на сайте.',
                  ) +
                  (m.discount > 0 ? '   −${m.discount}%' : ''),
              style: const TextStyle(color: SeatMapColors.muted, fontSize: 13),
            ),
          ],
          OutlinedButton(
            onPressed: loading || busy ? null : () => book(r, m, cart),
            child: Text(
              t('Резервирай маса', 'Book a table', 'Забронировать стол'),
            ),
          ),
        ],
      ),
    );
  }
}
