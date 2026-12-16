import 'package:material_ui/material_ui.dart';

import '../../domain/models.dart';
import '../components.dart';
import '../motion.dart';
import '../theme.dart';

/// Carries the photo from its card into the detail header and back. The
/// controls remain in their routes so the flight never carries a tap target.
class RestaurantCover extends StatelessWidget {
  const RestaurantCover(
    this.restaurant, {
    super.key,
    this.compact = false,
    this.detail = false,
  });

  final Restaurant restaurant;
  final bool compact, detail;

  @override
  Widget build(BuildContext context) {
    final photo = RestaurantPhoto(restaurant.imageAsset);
    final cover = detail ? _shade(photo, 1) : photo;
    if (restaurant.imageAsset.isEmpty || reduceSeatMapMotion(context)) {
      return cover;
    }
    return Hero(
      tag: 'restaurant-cover-${restaurant.id}',
      // The card knows its corner shape. It provides the shuttle on both push
      // and pop. The route animation always equals one at the detail end.
      flightShuttleBuilder: detail
          ? null
          : (_, progress, _, _, _) {
              final radius = compact
                  ? BorderRadius.circular(14)
                  : const BorderRadius.vertical(top: Radius.circular(22));
              return AnimatedBuilder(
                animation: progress,
                child: photo,
                builder: (_, child) => ClipRRect(
                  borderRadius: radius * (1 - progress.value),
                  child: _shade(child!, progress.value),
                ),
              );
            },
      child: cover,
    );
  }

  Widget _shade(Widget photo, double opacity) => DecoratedBox(
    position: DecorationPosition.foreground,
    decoration: BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [
          Colors.black.withValues(alpha: .2 * opacity),
          Colors.transparent,
          SeatMapColors.background.withValues(alpha: opacity),
        ],
        stops: const [0, .65, 1],
      ),
    ),
    child: photo,
  );
}
