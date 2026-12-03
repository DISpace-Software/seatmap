import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

class EkipoBrand extends StatelessWidget {
  const EkipoBrand({super.key, this.size = 38});
  final double size;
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
          SvgPicture.asset('assets/brand/mark.svg', width: size, height: size),
          const SizedBox(width: 12),
          Text(
            'EKIPO',
            style: TextStyle(
              fontSize: size * .62,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.2,
              color: const Color(0xff211b36),
            ),
          ),
        ],
      ),
    ),
  );
}

/// One launch sequence per process; session restoration starts underneath it.
/// Reduced motion skips the overlay. No delay is imposed on login or resume.
class EkipoStartup extends StatefulWidget {
  const EkipoStartup({super.key, required this.child});
  final Widget child;
  @override
  State<EkipoStartup> createState() => _EkipoStartupState();
}

class _EkipoStartupState extends State<EkipoStartup>
    with SingleTickerProviderStateMixin {
  late final AnimationController _motion;
  bool _done = false;
  @override
  void initState() {
    super.initState();
    _done = WidgetsBinding
        .instance
        .platformDispatcher
        .accessibilityFeatures
        .disableAnimations;
    _motion =
        AnimationController(
          vsync: this,
          duration: const Duration(milliseconds: 1450),
        )..addStatusListener((status) {
          if (status == AnimationStatus.completed && mounted) {
            setState(() => _done = true);
          }
        });
    if (!_done) _motion.forward();
  }

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Directionality(
    textDirection: TextDirection.ltr,
    child: Stack(
      fit: StackFit.expand,
      children: [
        ExcludeSemantics(
          excluding: !_done,
          child: IgnorePointer(ignoring: !_done, child: widget.child),
        ),
        if (!_done)
          Positioned.fill(
            child: AnimatedBuilder(
              animation: _motion,
              builder: (context, _) {
                final join = Curves.easeOutCubic.transform(
                  (_motion.value / .62).clamp(0, 1),
                );
                final fade =
                    1 -
                    Curves.easeInOut.transform(
                      ((_motion.value - .80) / .20).clamp(0, 1),
                    );
                return Opacity(
                  opacity: fade,
                  child: ColoredBox(
                    color: const Color(0xff211b36),
                    child: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SizedBox(
                            width: 128,
                            height: 128,
                            child: Stack(
                              children: [
                                for (final side in [0, 1])
                                  Transform.translate(
                                    offset: Offset(
                                      (side == 0 ? -30 : 30) * (1 - join),
                                      (side == 0 ? -18 : 18) * (1 - join),
                                    ),
                                    child: Opacity(
                                      opacity: .25 + .75 * join,
                                      child: SvgPicture.asset(
                                        'assets/brand/part-$side.svg',
                                        width: 128,
                                        height: 128,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 22),
                          Opacity(
                            opacity: join,
                            child: const Text(
                              'EKIPO',
                              style: TextStyle(
                                fontFamily: 'sans-serif',
                                fontSize: 30,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 5,
                                color: Color(0xfff5f3f9),
                                decoration: TextDecoration.none,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
      ],
    ),
  );
}
