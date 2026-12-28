import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// This artwork belongs only to Casa. Other restaurants retain their own name.
class RestaurantIdentity extends StatelessWidget {
  const RestaurantIdentity({
    super.key,
    required this.name,
    this.featured = false,
  });
  final String name;
  final bool featured;

  @override
  Widget build(BuildContext context) {
    final normalized = name
        .toLowerCase()
        .replaceAll(RegExp(r'[-_\s]+'), ' ')
        .trim();
    final casa =
        normalized == 'casa di fratelli' ||
        normalized == 'casa di fratelli plovdiv';
    final colors = Theme.of(context).colorScheme;
    return Tooltip(
      message: name,
      excludeFromSemantics: true,
      child: Semantics(
        label: name,
        image: casa,
        excludeSemantics: true,
        child: casa
            ? SizedBox(
                width: featured ? 192 : 114,
                height: featured ? 76 : 44,
                child: SvgPicture.asset(
                  'assets/brand/casa-wordmark.svg',
                  fit: BoxFit.contain,
                  colorFilter: ColorFilter.mode(
                    featured ? const Color(0xfffff6e5) : colors.onSurface,
                    BlendMode.srcIn,
                  ),
                ),
              )
            : SizedBox(
                width: featured ? null : 128,
                child: Text(
                  name,
                  maxLines: featured ? null : 2,
                  overflow: featured ? null : TextOverflow.ellipsis,
                  textAlign: featured ? TextAlign.center : TextAlign.end,
                  style: TextStyle(
                    fontSize: featured ? 22 : 13,
                    fontWeight: FontWeight.w700,
                    color: featured ? Colors.white : colors.onSurface,
                  ),
                ),
              ),
      ),
    );
  }
}
