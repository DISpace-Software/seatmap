import 'package:material_ui/material_ui.dart';

import '../../data/seatmap_exception.dart';
import '../../domain/menu.dart';
import '../../domain/models.dart';
import '../../domain/sommelier.dart';
import '../../l10n/language.dart';
import '../../l10n/menu_categories.dart';
import '../../state/app_controller.dart';
import '../theme.dart';
import '../widgets/wine_filters.dart';
import '../widgets/wine_glass.dart';
import '../widgets/wine_pairing.dart';

class SommelierScreen extends StatefulWidget {
  const SommelierScreen({
    super.key,
    required this.controller,
    required this.restaurant,
    this.dishes,
    this.dish,
    this.canOrder = false,
  });
  final AppController controller;
  final Restaurant restaurant;

  /// Snapshot used by the existing cart. Direct entry from a restaurant
  /// doesn't need a full menu download or a booking.
  final List<MenuDish>? dishes;
  final MenuDish? dish;
  final bool canOrder;

  @override
  State<SommelierScreen> createState() => _SommelierScreenState();
}

class _SommelierScreenState extends State<SommelierScreen> {
  List<MenuDish>? menu;
  MenuDish? dish;
  WineResult? result;
  WineFilters filters = noWineFilters;
  String? preference;
  bool loading = false;
  bool failed = false;
  bool menuChanged = false;
  bool closing = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    loadMenu(widget.dish?.id, widget.dishes);
  }

  Future<void> loadMenu([
    int? initialDishId,
    List<MenuDish>? initialMenu,
  ]) async {
    final request = ++generation;
    setState(() {
      menu = null;
      dish = null;
      result = null;
      failed = menuChanged = false;
    });
    try {
      final repository = widget.controller.repository;
      final compact = await repository.sommelierMenu(widget.restaurant);
      if (!mounted || request != generation) return;
      final items =
          compact ??
          (initialMenu ?? await repository.loadMenu(widget.restaurant))
              .where(legacySommelierItem)
              .toList();
      if (!mounted || request != generation) return;
      setState(() {
        menu = items;
        dish = items
            .where((item) => item.id == initialDishId && !item.drink)
            .firstOrNull;
      });
      if (dish != null && items.any((item) => item.drink)) await findPairing();
    } catch (_) {
      if (mounted && request == generation) setState(() => failed = true);
    }
  }

  Future<void> findPairing() async {
    final current = dish;
    if (current == null || closing) return;
    final request = ++generation;
    setState(() {
      loading = true;
      failed = menuChanged = false;
      result = null;
    });
    try {
      final response = await widget.controller.repository.sommelier(
        widget.restaurant,
        current.id,
        serving: filters.serving,
        style: filters.style,
        preference: preference,
        maxPriceMinor: filters.maxPriceMinor,
      );
      if (!mounted || request != generation) return;
      final pairing = WineResult.fromJson(response, filters, menu!);
      setState(() => result = pairing);
    } catch (error) {
      if (!mounted || request != generation) return;
      setState(() {
        failed = true;
        menuChanged =
            error is WineMenuChanged ||
            error is SeatMapException && error.code == 'DISH_NOT_FOUND';
      });
    } finally {
      if (mounted && request == generation) setState(() => loading = false);
    }
  }

  void chooseDish(MenuDish? selected) {
    if (closing || dish == selected) return;
    FocusScope.of(context).unfocus();
    setState(() {
      generation++;
      dish = selected;
      result = null;
      loading = failed = menuChanged = false;
    });
    if (selected != null) findPairing();
  }

  Future<void> editFilters() async {
    if (ModalRoute.of(context)?.isCurrent != true) return;
    final next = await showModalBottomSheet<WineFilters>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (context) => WineFiltersSheet(initial: filters),
    );
    if (!mounted || next == null || next == filters) return;
    filters = next;
    findPairing();
  }

  void addWine(WineOffer offer) {
    if (closing ||
        !widget.canOrder ||
        ModalRoute.of(context)?.isCurrent != true ||
        result?.matches.contains(offer) != true) {
      return;
    }
    final item = offer.orderItem(widget.dishes ?? const []);
    if (item == null) return;
    closing = true;
    Navigator.pop(context, item.id);
  }

  Widget retry() {
    final t = context.l10n;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 22),
      child: Column(
        children: [
          Semantics(
            liveRegion: true,
            child: Text(
              menuChanged ? t.preorderMenuChanged : t.sommelierFailed,
              textAlign: TextAlign.center,
            ),
          ),
          TextButton.icon(
            onPressed: () {
              if (menu == null || menuChanged) {
                loadMenu(dish?.id ?? widget.dish?.id);
              } else if (!loading) {
                findPairing();
              }
            },
            icon: const Icon(Icons.refresh_rounded),
            label: Text(t.msgTryAgain246),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          t.sommelierTitle,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          if (menu != null)
            IconButton(
              tooltip: t.msgRefreshAvailability,
              onPressed: loading ? null : () => loadMenu(dish?.id),
              icon: const Icon(Icons.refresh_rounded),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 6, bottom: 14),
                    child: Text(
                      widget.restaurant.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: SeatMapColors.peach,
                      ),
                    ),
                  ),
                  Expanded(child: body()),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget body() {
    final t = context.l10n;
    final items = menu;
    if (items == null) {
      return failed
          ? SingleChildScrollView(child: retry())
          : const Center(child: CircularProgressIndicator());
    }
    final dishes = items.where((d) => !d.drink).toList();
    final hasWines = items.any((d) => d.drink);
    if (!hasWines || dishes.isEmpty || result?.status == WineStatus.noWines) {
      final empty = !hasWines || result?.status == WineStatus.noWines;
      return SingleChildScrollView(
        padding: const EdgeInsets.only(bottom: 22),
        child: WineNotice(
          restaurant: widget.restaurant,
          title: empty ? t.sommelierNoWinesTitle : t.sommelierTitle,
          description: empty ? t.sommelierNoWines : t.sommelierNoDishes,
          question: empty ? t.sommelierAskList : null,
          large: true,
        ),
      );
    }
    final current = dish;
    if (current == null) {
      return _DishPicker(dishes: dishes, onSelect: chooseDish);
    }

    final summary = [
      if (filters.serving != null) servingLabel(t, filters.serving!),
      if (filters.style != null) wineStyleLabel(t, filters.style!),
      if (filters.maxPriceMinor != null)
        '≤ ${winePrice(filters.maxPriceMinor!)} €',
    ].join(' · ');
    return SingleChildScrollView(
      key: ValueKey(current.id),
      padding: const EdgeInsets.only(bottom: 26),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Material(
            color: SeatMapColors.surface,
            borderRadius: BorderRadius.circular(18),
            child: InkWell(
              borderRadius: BorderRadius.circular(18),
              onTap: () => chooseDish(null),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 13, 14, 14),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            t.sommelierDish,
                            style: const TextStyle(
                              fontSize: 12,
                              color: SeatMapColors.muted,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            current.name,
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Icon(
                      Icons.edit_outlined,
                      semanticLabel: t.sommelierChangeDish,
                      color: SeatMapColors.lavender,
                      size: 20,
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Text(
                  t.sommelierTaste,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              TextButton.icon(
                onPressed: editFilters,
                icon: const Icon(Icons.tune_rounded, size: 18),
                label: Text(t.sommelierFilters),
              ),
            ],
          ),
          WineChoices(
            options: {
              null: t.sommelierAuto,
              'fresh': t.sommelierFresh,
              'soft': t.sommelierSoft,
              'bold': t.sommelierBold,
            },
            selected: preference,
            onChanged: (value) {
              if (preference == value) return;
              preference = value;
              findPairing();
            },
          ),
          if (summary.isNotEmpty)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(onPressed: editFilters, child: Text(summary)),
            ),
          const SizedBox(height: 16),
          if (loading) ...[
            const LinearProgressIndicator(),
            const SizedBox(height: 12),
            Semantics(liveRegion: true, child: Text(t.sommelierLoading)),
          ],
          if (failed) retry(),
          if (result case final data?) ...[
            for (final wine in data.matches) ...[
              WinePairing(
                dish: current,
                wine: wine,
                canOrder: widget.canOrder,
                onAdd: wine.orderItem(widget.dishes ?? const []) != null
                    ? () => addWine(wine)
                    : null,
              ),
              const SizedBox(height: 14),
            ],
            if (data.options.isNotEmpty || data.matches.isEmpty)
              WineNotice(
                restaurant: widget.restaurant,
                title: data.status == WineStatus.noMatch
                    ? t.sommelierNoMatchTitle
                    : t.sommelierConsultTitle,
                description: switch (data.status) {
                  WineStatus.noMatch => t.sommelierNoMatch,
                  WineStatus.consultation when data.options.isNotEmpty =>
                    t.sommelierConsultation,
                  _ => t.sommelierUnconfigured,
                },
                options: data.options,
                question: t.sommelierQuestion(current.name),
                resetFilters:
                    data.status == WineStatus.noMatch &&
                        filters != noWineFilters
                    ? () {
                        filters = noWineFilters;
                        findPairing();
                      }
                    : null,
              ),
          ],
        ],
      ),
    );
  }
}

class _DishPicker extends StatefulWidget {
  const _DishPicker({required this.dishes, required this.onSelect});
  final List<MenuDish> dishes;
  final ValueChanged<MenuDish> onSelect;
  @override
  State<_DishPicker> createState() => _DishPickerState();
}

class _DishPickerState extends State<_DishPicker> {
  final search = TextEditingController();
  final scroll = ScrollController();
  String query = '';

  @override
  void dispose() {
    search.dispose();
    scroll.dispose();
    super.dispose();
  }

  void update(String value) {
    if (scroll.hasClients) scroll.jumpTo(0);
    setState(() => query = value);
  }

  String normalize(String value) =>
      value.toLowerCase().replaceAll('ё', 'е').trim();

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    final terms = normalize(query).split(RegExp(r'\s+'));
    final visible = widget.dishes.where((d) {
      final text = normalize(
        '${d.name} ${d.description} ${menuCategoryLabel(d.category)}',
      );
      return terms.every(text.contains);
    }).toList();
    return CustomScrollView(
      controller: scroll,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      slivers: [
        if (query.isEmpty && MediaQuery.viewInsetsOf(context).bottom == 0)
          SliverToBoxAdapter(
            child: Container(
              margin: const EdgeInsets.only(bottom: 16),
              padding: const EdgeInsets.fromLTRB(18, 19, 12, 19),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(24),
                gradient: sommelierGradient,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          t.sommelierChooseDish,
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          t.sommelierSubtitle,
                          style: const TextStyle(
                            height: 1.45,
                            color: Color(0xFFD8CCDA),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (MediaQuery.textScalerOf(context).scale(14) < 21)
                    const WineGlass(),
                ],
              ),
            ),
          ),
        PinnedHeaderSliver(
          child: ColoredBox(
            color: SeatMapColors.background,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: TextField(
                controller: search,
                onChanged: update,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search_rounded),
                  hintText: t.sommelierSearch,
                  suffixIcon: query.isEmpty
                      ? null
                      : IconButton(
                          tooltip: t.clearMenuSearch,
                          onPressed: () {
                            search.clear();
                            update('');
                          },
                          icon: const Icon(Icons.close_rounded),
                        ),
                ),
              ),
            ),
          ),
        ),
        if (visible.isEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Text(t.menuNoResults, textAlign: TextAlign.center),
            ),
          ),
        SliverList.separated(
          itemCount: visible.length,
          separatorBuilder: (_, _) =>
              const Divider(height: 1, color: SeatMapColors.line),
          itemBuilder: (_, index) {
            final item = visible[index];
            final detail = [
              if (item.weight.isNotEmpty) item.weight,
              if (item.description.isNotEmpty)
                item.description
              else if (item.category.isNotEmpty)
                menuCategoryLabel(item.category),
            ].join(' · ');
            return ListTile(
              contentPadding: const EdgeInsets.symmetric(
                vertical: 6,
                horizontal: 3,
              ),
              title: Text(
                item.name,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
              subtitle: detail.isEmpty
                  ? null
                  : Text(
                      detail,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        height: 1.5,
                        color: SeatMapColors.muted,
                      ),
                    ),
              trailing: const Icon(
                Icons.chevron_right_rounded,
                color: SeatMapColors.peach,
              ),
              onTap: () => widget.onSelect(item),
            );
          },
        ),
      ],
    );
  }
}
