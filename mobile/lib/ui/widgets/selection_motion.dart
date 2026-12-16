import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../motion.dart';
import '../theme.dart';

/// A single, bounded response. Unselected tables allocate no animation or
/// ticker. The parent gesture target and semantics retain their original size.
class SelectionPulse extends StatelessWidget {
  const SelectionPulse({super.key, required this.active, required this.child});

  final bool active;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (!active || reduceSeatMapMotion(context)) return child;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 350),
      child: child,
      builder: (_, t, child) {
        if (t == 1) return child!;
        final progress = Curves.easeOutQuad.transform(t);
        return Transform.scale(
          scale: 1 + .11 * math.sin(progress * math.pi),
          transformHitTests: false,
          child: DecoratedBox(
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              boxShadow: [
                BoxShadow(
                  color: SeatMapColors.lavender.withValues(
                    alpha: .42 * (1 - t),
                  ),
                  blurRadius: 9,
                  spreadRadius: 2 + 9 * progress,
                ),
              ],
            ),
            child: child,
          ),
        );
      },
    );
  }
}

/// Replace the text synchronously, including in accessibility services. The
/// previous table's capacity must never linger after a selection change.
class SelectionSummary extends StatelessWidget {
  const SelectionSummary({
    super.key,
    required this.selection,
    required this.child,
  });

  final Set<String> selection;
  final Widget child;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: selection.isEmpty || reduceSeatMapMotion(context)
        ? child
        : TweenAnimationBuilder<double>(
            // Copy the identity now; the screen mutates its selection in place.
            key: ValueKey(Object.hashAllUnordered(selection)),
            tween: Tween(begin: 0, end: 1),
            curve: Curves.easeOutCubic,
            duration: const Duration(milliseconds: 240),
            child: child,
            builder: (_, t, child) => Transform.translate(
              offset: Offset(0, 7 * (1 - t)),
              child: Opacity(opacity: .58 + .42 * t, child: child),
            ),
          ),
  );
}
