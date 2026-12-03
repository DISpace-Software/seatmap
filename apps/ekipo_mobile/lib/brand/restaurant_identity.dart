import 'package:material_ui/material_ui.dart';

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
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: casa ? const Color(0xff211d18) : const Color(0xffeee8f6),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: casa ? const Color(0xff514531) : const Color(0xffe6e1ef),
            ),
          ),
          child: casa
              ? Image.asset(
                  'assets/brand/casa-wordmark.png',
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
