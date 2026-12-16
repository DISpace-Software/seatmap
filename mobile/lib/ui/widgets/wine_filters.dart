import 'package:material_ui/material_ui.dart';

import '../../domain/sommelier.dart';
import '../../l10n/language.dart';
import '../theme.dart';

String wineStyleLabel(AppLocalizations t, String style) => switch (style) {
  'white' => t.sommelierWhite,
  'red' => t.sommelierRed,
  'rose' => t.sommelierRose,
  'sparkling' => t.sommelierSparkling,
  'dessert' => t.sommelierDessert,
  _ => '',
};

String servingLabel(AppLocalizations t, String serving) => switch (serving) {
  'glass' => t.sommelierGlass,
  'bottle' => t.sommelierBottle,
  _ => '',
};

class WineChoices extends StatelessWidget {
  const WineChoices({
    super.key,
    required this.options,
    required this.selected,
    required this.onChanged,
  });
  final Map<String?, String> options;
  final String? selected;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 6,
    children: [
      for (final option in options.entries)
        ChoiceChip(
          label: Text(option.value),
          selected: selected == option.key,
          onSelected: (value) {
            if (value) onChanged(option.key);
          },
          selectedColor: SeatMapColors.peach,
          backgroundColor: SeatMapColors.surface,
          side: BorderSide(
            color: selected == option.key
                ? SeatMapColors.peach
                : SeatMapColors.line,
          ),
          labelPadding: const EdgeInsets.symmetric(horizontal: 6),
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
          showCheckmark: false,
          materialTapTargetSize: MaterialTapTargetSize.padded,
          labelStyle: TextStyle(
            fontWeight: FontWeight.w600,
            color: selected == option.key
                ? SeatMapColors.background
                : SeatMapColors.text,
            fontSize: 13,
          ),
          shape: const StadiumBorder(),
        ),
    ],
  );
}

class WineFiltersSheet extends StatefulWidget {
  const WineFiltersSheet({super.key, required this.initial});
  final WineFilters initial;
  @override
  State<WineFiltersSheet> createState() => _WineFiltersSheetState();
}

class _WineFiltersSheetState extends State<WineFiltersSheet> {
  late String? serving = widget.initial.serving;
  late String? style = widget.initial.style;
  late final budget = TextEditingController(
    text: widget.initial.maxPriceMinor == null
        ? ''
        : winePrice(widget.initial.maxPriceMinor!),
  );
  bool invalid = false;
  bool closing = false;

  @override
  void dispose() {
    budget.dispose();
    super.dispose();
  }

  void apply() {
    if (closing || ModalRoute.of(context)?.isCurrent != true) return;
    try {
      final amount = parseWineBudget(budget.text);
      closing = true;
      Navigator.pop<WineFilters>(context, (
        serving: serving,
        style: style,
        maxPriceMinor: amount,
      ));
    } on FormatException {
      setState(() => invalid = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.l10n;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(22, 4, 22, 22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      t.sommelierFilters,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  TextButton(
                    onPressed: () => setState(() {
                      serving = null;
                      style = null;
                      invalid = false;
                      budget.clear();
                    }),
                    child: Text(t.sommelierReset),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(t.sommelierServing),
              WineChoices(
                options: {
                  null: t.sommelierAny,
                  for (final value in wineServings)
                    value: servingLabel(t, value),
                },
                selected: serving,
                onChanged: (value) => setState(() => serving = value),
              ),
              const SizedBox(height: 14),
              Text(t.sommelierStyle),
              WineChoices(
                options: {
                  null: t.sommelierAny,
                  for (final value in wineStyles)
                    value: wineStyleLabel(t, value),
                },
                selected: style,
                onChanged: (value) => setState(() => style = value),
              ),
              const SizedBox(height: 22),
              TextField(
                controller: budget,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => apply(),
                onChanged: (_) {
                  if (invalid) setState(() => invalid = false);
                },
                decoration: InputDecoration(
                  labelText: t.sommelierBudget,
                  helperText: t.sommelierBudgetHint,
                  helperMaxLines: 2,
                  errorMaxLines: 4,
                  errorText: invalid ? t.sommelierBudgetInvalid : null,
                ),
              ),
              const SizedBox(height: 20),
              FilledButton(
                style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(52),
                ),
                onPressed: apply,
                child: Text(t.sommelierFind),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
