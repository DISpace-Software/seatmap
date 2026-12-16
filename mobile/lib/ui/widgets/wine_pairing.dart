import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../domain/menu.dart';
import '../../domain/models.dart';
import '../../domain/sommelier.dart';
import '../../l10n/language.dart';
import '../restaurant_contact.dart';
import '../theme.dart';
import 'wine_filters.dart';
import 'wine_glass.dart';

const _muted = TextStyle(color: SeatMapColors.muted, height: 1.5);
const _accent = TextStyle(
  color: SeatMapColors.peach,
  fontWeight: FontWeight.w600,
);

class WineNotice extends StatelessWidget {
  const WineNotice({
    super.key,
    required this.restaurant,
    required this.title,
    required this.description,
    this.question,
    this.options = const [],
    this.large = false,
    this.resetFilters,
  });
  final Restaurant restaurant;
  final String title, description;
  final String? question;
  final List<WineOffer> options;
  final bool large;
  final VoidCallback? resetFilters;

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(26),
        gradient: large ? sommelierGradient : null,
        color: large ? null : SeatMapColors.surface,
        border: Border.all(
          color: large ? const Color(0xFF563747) : SeatMapColors.line,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (large) ...[
            const Center(child: WineGlass(size: 144)),
            const SizedBox(height: 18),
          ],
          Semantics(
            liveRegion: true,
            header: true,
            child: Text(
              title,
              textAlign: large ? TextAlign.center : TextAlign.start,
              style: Theme.of(context).textTheme.titleLarge,
            ),
          ),
          const SizedBox(height: 10),
          Text(
            description,
            textAlign: large ? TextAlign.center : TextAlign.start,
            style: large
                ? const TextStyle(height: 1.5, color: Color(0xFFD8CCDA))
                : _muted,
          ),
          for (final option in options) ...[
            const Divider(height: 28),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        option.name,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      if (option.volume.isNotEmpty)
                        Text(option.volume, style: _muted),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Flexible(
                  fit: FlexFit.loose,
                  child: Text(option.price, style: _accent),
                ),
              ],
            ),
          ],
          const SizedBox(height: 20),
          if (resetFilters != null)
            OutlinedButton(
              onPressed: resetFilters,
              child: Text(t.sommelierReset),
            ),
          if (question != null) _ShowWaiter(question!),
          if (restaurant.phone.isNotEmpty)
            TextButton.icon(
              onPressed: () => showRestaurantContact(
                context,
                restaurantName: restaurant.name,
                phone: restaurant.phone,
              ),
              icon: const Icon(Icons.phone_outlined, size: 18),
              label: Text(
                t.preorderContactRestaurant,
                textAlign: TextAlign.center,
              ),
            ),
        ],
      ),
    );
  }
}

class WinePairing extends StatelessWidget {
  const WinePairing({
    super.key,
    required this.dish,
    required this.wine,
    required this.canOrder,
    required this.onAdd,
  });
  final MenuDish dish;
  final WineOffer wine;
  final bool canOrder;
  final VoidCallback? onAdd;

  String _reason(AppLocalizations t, String code) => switch (code) {
    'freshness' => t.sommelierFreshness,
    'sweetness' => t.sommelierSweetness,
    'spice' => t.sommelierSpice,
    'balance' => t.sommelierBalance,
    _ => '',
  };

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    final estimated = wine.source == WineSource.estimated;
    final details = [
      wineStyleLabel(t, wine.style),
      servingLabel(t, wine.serving),
      wine.volume,
    ].where((part) => part.isNotEmpty).join(' · ');
    final reason = wine.why.isNotEmpty
        ? wine.why
        : wine.reasons
              .map((code) => _reason(t, code))
              .where((text) => text.isNotEmpty)
              .join(' ');
    return Container(
      decoration: BoxDecoration(
        color: SeatMapColors.surface,
        borderRadius: BorderRadius.circular(25),
        border: Border.all(color: const Color(0xFF553647)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(19, 18, 12, 16),
            decoration: const BoxDecoration(gradient: sommelierGradient),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        estimated ? t.sommelierEstimate : t.sommelierVerified,
                        style: _accent.copyWith(
                          fontSize: 12,
                          letterSpacing: .35,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Semantics(
                        liveRegion: true,
                        header: true,
                        child: Text(
                          wine.name,
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                      ),
                      const SizedBox(height: 9),
                      Text(wine.price, style: _accent.copyWith(fontSize: 21)),
                      if (details.isNotEmpty)
                        Text(
                          details,
                          style: const TextStyle(color: Color(0xFFDED2DF)),
                        ),
                    ],
                  ),
                ),
                if (MediaQuery.textScalerOf(context).scale(14) < 21)
                  WineGlass(style: wine.style, size: 84),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (wine.taste.isNotEmpty) ...[
                  Text(wine.taste, style: _accent),
                  const SizedBox(height: 12),
                ],
                if (reason.isNotEmpty) ...[
                  Text(
                    t.sommelierWhy,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(reason, style: const TextStyle(height: 1.5)),
                  const SizedBox(height: 16),
                ],
                if (estimated) ...[
                  Text(t.sommelierEstimateNote, style: _muted),
                  const SizedBox(height: 12),
                ],
                _ShowWaiter(
                  wine.ask.isEmpty
                      ? t.sommelierAskWine(dish.name, wine.name)
                      : wine.ask,
                  style: wine.style,
                ),
                if (canOrder && !estimated) ...[
                  const SizedBox(height: 10),
                  if (onAdd != null)
                    FilledButton(
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(50),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 12,
                        ),
                      ),
                      onPressed: onAdd,
                      child: Text(t.addToPreorder, textAlign: TextAlign.center),
                    )
                  else
                    Text(t.preorderMenuChanged, style: _muted),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ShowWaiter extends StatelessWidget {
  const _ShowWaiter(this.question, {this.style});
  final String question;
  final String? style;

  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
    style: OutlinedButton.styleFrom(
      foregroundColor: SeatMapColors.peach,
      side: const BorderSide(color: Color(0xFF986B6D)),
      minimumSize: const Size.fromHeight(50),
    ),
    onPressed: () {
      if (ModalRoute.of(context)?.isCurrent != true) return;
      showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (_) => _WaiterQuestion(question, style),
      );
    },
    icon: const Icon(Icons.chat_bubble_outline_rounded, size: 18),
    label: Text(context.l10n.sommelierShow, textAlign: TextAlign.center),
  );
}

class _WaiterQuestion extends StatefulWidget {
  const _WaiterQuestion(this.question, this.style);
  final String question;
  final String? style;

  @override
  State<_WaiterQuestion> createState() => _WaiterQuestionState();
}

class _WaiterQuestionState extends State<_WaiterQuestion> {
  bool copying = false;
  bool? copied;
  Future<void> copy() async {
    if (copying) return;
    copying = true;
    try {
      await Clipboard.setData(ClipboardData(text: widget.question));
      if (mounted) setState(() => copied = true);
    } catch (_) {
      if (mounted) setState(() => copied = false);
    } finally {
      copying = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                WineGlass(style: widget.style, size: 64),
                const Spacer(),
                CloseButton(onPressed: () => Navigator.maybePop(context)),
              ],
            ),
            const SizedBox(height: 20),
            SelectableText(
              widget.question.replaceAllMapped(
                RegExp(r'(\d) €'),
                (match) => '${match[1]}\u00a0€',
              ),
              style: const TextStyle(
                fontSize: 26,
                height: 1.34,
                fontWeight: FontWeight.w600,
                letterSpacing: -.5,
              ),
            ),
            const SizedBox(height: 28),
            Semantics(
              liveRegion: true,
              child: FilledButton.icon(
                onPressed: copy,
                style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(52),
                ),
                icon: Icon(
                  copied == true ? Icons.check_rounded : Icons.copy_rounded,
                ),
                label: Text(
                  copied == true ? t.sommelierCopied : t.sommelierCopy,
                ),
              ),
            ),
            if (copied == false) Text(t.sommelierCopyFailed, style: _muted),
          ],
        ),
      ),
    );
  }
}
