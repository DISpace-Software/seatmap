import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../ui/ekipo_theme.dart';

class EkipoBrand extends StatelessWidget {
  const EkipoBrand({super.key, this.size = 38, this.animate = false});
  final double size;
  final bool animate;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'EKIPO',
    excludeSemantics: true,
    child: FittedBox(
      fit: BoxFit.scaleDown,
      alignment: Alignment.centerLeft,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (animate && !MediaQuery.disableAnimationsOf(context))
            _Assembly(size)
          else
            SvgPicture.asset(
              'assets/brand/mark.svg',
              width: size,
              height: size,
            ),
          const SizedBox(width: 10),
          Text(
            'EKIPO',
            style: TextStyle(
              fontSize: size * .62,
              fontWeight: FontWeight.w800,
              letterSpacing: 1,
              color: Theme.of(context).colorScheme.onSurface,
            ),
          ),
        ],
      ),
    ),
  );
}

/// The system launch screen flows into this in-place animation. Only the two
/// small paths move, leaving the fields interactive from the very first frame.
class _Assembly extends StatelessWidget {
  const _Assembly(this.size);
  final double size;
  @override
  Widget build(BuildContext context) => RepaintBoundary(
    child: Container(
      width: size,
      height: size,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: ink,
        borderRadius: BorderRadius.circular(size * .28),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: [
          for (final side in [0, 1])
            TweenAnimationBuilder<double>(
              tween: Tween(begin: side == 0 ? -.38 : .38, end: 0),
              curve: Curves.easeOutCubic,
              duration: const Duration(milliseconds: 380),
              child: SvgPicture.asset('assets/brand/part-$side.svg'),
              builder: (_, value, child) => FractionalTranslation(
                translation: Offset(value, value * .6),
                child: child,
              ),
            ),
        ],
      ),
    ),
  );
}
