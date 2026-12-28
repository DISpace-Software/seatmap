import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'ekipo_theme.dart';

/// The contours echo the stepped join of the two parts of the EKIPO mark.
/// Static artwork stays outside both the button animation and the shift timer.
class BrandPanel extends StatelessWidget {
  const BrandPanel({super.key, required this.child, this.active = false});
  final Widget child;
  final bool active;
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(24),
    child: Stack(
      children: [
        Positioned.fill(
          child: RepaintBoundary(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.bottomLeft,
                  end: Alignment.topRight,
                  colors: [
                    ink,
                    const Color(0xff30234e),
                    active ? const Color(0xff30514b) : const Color(0xff584287),
                  ],
                ),
              ),
              child: CustomPaint(painter: _Contours(active)),
            ),
          ),
        ),
        child,
      ],
    ),
  );
}

class _Contours extends CustomPainter {
  const _Contours(this.active);
  final bool active;
  @override
  void paint(Canvas canvas, Size size) {
    final unit = math.min(size.width, size.height * 2.2);
    canvas.translate(size.width, 0);
    canvas.rotate(.25);
    final pen = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (var i = 0; i < 16; i++) {
      final r = unit * (.12 + .023 * i);
      pen.color = (active ? lime : lavender).withValues(alpha: .44 - i * .026);
      final rect = Rect.fromCenter(
        center: Offset.zero,
        width: r * 2,
        height: r * 2,
      );
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, Radius.circular(r * .55)),
        pen,
      );
    }
  }

  @override
  bool shouldRepaint(_Contours oldDelegate) => active != oldDelegate.active;
}
