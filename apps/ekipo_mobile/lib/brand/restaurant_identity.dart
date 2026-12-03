import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// Restaurant identity only, never a tenant switcher. Unknown brands retain
/// their actual name instead of incorrectly showing Casa's artwork.
class RestaurantIdentity extends StatelessWidget {
  const RestaurantIdentity({super.key, required this.name});
  final String name;
  @override
  Widget build(BuildContext context) {
    final casa =
        name.toLowerCase().contains('casa') &&
        name.toLowerCase().contains('fratelli');
    return Tooltip(
      message: name,
      child: Semantics(
        label: name,
        image: casa,
        child: Container(
          width: 112,
          height: 46,
          padding: EdgeInsets.symmetric(horizontal: casa ? 0 : 10, vertical: 4),
          decoration: casa
              ? null
              : BoxDecoration(
                  color: const Color(0xffeee8f6),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xffe6e1ef)),
                ),
          child: casa
              ? SvgPicture.asset(
                  'assets/brand/casa-wordmark.svg',
                  fit: BoxFit.contain,
                  excludeFromSemantics: true,
                )
              : Center(
                  child: Text(
                    name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
        ),
      ),
    );
  }
}
