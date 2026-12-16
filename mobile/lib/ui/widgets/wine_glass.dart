import 'package:material_ui/material_ui.dart';

import '../../l10n/language.dart';
import '../theme.dart';

/// The illustration is ornamental. Its colour is never the only indication
/// of the style, and it has no dependency on a menu photo or the network.
class WineGlass extends StatelessWidget {
  const WineGlass({super.key, this.style, this.size = 94});

  final String? style;
  final double size;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(size: Size.square(size), painter: _WinePainter(style)),
  );
}

class _WinePainter extends CustomPainter {
  const _WinePainter(this.style);
  final String? style;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 112);
    final (light, dark) = switch (style) {
      'white' ||
      'sparkling' ||
      'dessert' => (const Color(0xFFFFE898), const Color(0xFFB36B25)),
      'rose' => (const Color(0xFFFFBA94), const Color(0xFFE55769)),
      _ => (const Color(0xFFFF6B8C), const Color(0xFF950F46)),
    };
    final rim = Paint()
      ..color = SeatMapColors.peach
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.45;
    final line = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = .9
      ..color = const Color(0x44FFDDBE);
    const center = Offset(56, 55);
    canvas.drawCircle(center, 46, line);
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: 51),
      -1.35,
      1.78,
      false,
      line,
    );
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: 51),
      1.98,
      1.1,
      false,
      line,
    );

    final bowl = Path()
      ..moveTo(37, 19)
      ..cubicTo(32, 38, 23, 58, 56, 65)
      ..cubicTo(89, 58, 80, 38, 75, 19);
    canvas.drawPath(
      bowl,
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0x45FFFFFF), Color(0x05FFFFFF), Color(0x30FFFFFF)],
        ).createShader(const Rect.fromLTWH(32, 20, 48, 46)),
    );
    canvas.save();
    canvas.clipPath(bowl);
    final liquid = Path()
      ..moveTo(28, 37)
      ..cubicTo(52, 33, 54, 51, 84, 37)
      ..lineTo(84, 66)
      ..lineTo(28, 66)
      ..close();
    canvas.drawPath(
      liquid,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [light, dark],
        ).createShader(const Rect.fromLTWH(31, 35, 50, 26)),
    );
    canvas.drawPath(liquid, line);
    if (style == 'sparkling') {
      for (final p in [
        const Offset(59, 52),
        const Offset(66, 45),
        const Offset(56, 38),
      ]) {
        canvas.drawCircle(p, 1.4, rim);
      }
    }
    canvas.restore();
    canvas.drawPath(bowl, rim);
    canvas.drawOval(const Rect.fromLTWH(37, 16, 38, 6), rim);
    canvas.drawPath(
      Path()
        ..moveTo(39, 36)
        ..quadraticBezierTo(35, 51, 46, 56),
      rim,
    );
    canvas.drawLine(const Offset(56, 65), const Offset(56, 88), rim);
    canvas.drawOval(const Rect.fromLTWH(40, 88, 32, 5), rim);
    for (final (x, y, r) in [
      (19.0, 64.0, 5.5),
      (88.0, 28.0, 6.0),
      (93.0, 69.0, 3.5),
    ]) {
      canvas.drawPath(
        Path()
          ..moveTo(x, y - r)
          ..quadraticBezierTo(x, y, x + r * .8, y)
          ..quadraticBezierTo(x, y, x, y + r)
          ..quadraticBezierTo(x, y, x - r * .8, y)
          ..quadraticBezierTo(x, y, x, y - r),
        Paint()..color = SeatMapColors.peach,
      );
    }
  }

  @override
  bool shouldRepaint(_WinePainter oldDelegate) => oldDelegate.style != style;
}

const sommelierGradient = LinearGradient(
  colors: [Color(0xFF442337), Color(0xFF291E36), Color(0xFF231E36)],
  begin: Alignment.topLeft,
  end: Alignment.bottomRight,
);

class SommelierEntry extends StatelessWidget {
  const SommelierEntry({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    child: Material(
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: Ink(
        decoration: const BoxDecoration(gradient: sommelierGradient),
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 17, 8),
            child: Row(
              children: [
                const WineGlass(size: 52),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    context.l10n.sommelierTitle,
                    style: const TextStyle(
                      color: SeatMapColors.peach,
                      fontWeight: FontWeight.w600,
                      fontSize: 16,
                    ),
                  ),
                ),
                const Icon(
                  Icons.arrow_forward_rounded,
                  size: 19,
                  color: SeatMapColors.peach,
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
