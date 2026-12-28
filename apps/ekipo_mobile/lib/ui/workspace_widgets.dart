import 'package:material_ui/material_ui.dart';

class SectionHeading extends StatelessWidget {
  const SectionHeading(this.caption, this.title, {super.key});
  final String caption, title;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 17),
    child: Semantics(
      header: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            caption.toUpperCase(),
            style: TextStyle(
              fontWeight: FontWeight.w700,
              fontSize: 11,
              letterSpacing: 1.35,
              color: Theme.of(context).colorScheme.primary,
            ),
          ),
          const SizedBox(height: 5),
          Text(
            title,
            style: const TextStyle(
              fontWeight: FontWeight.w800,
              fontSize: 27,
              letterSpacing: -.7,
              height: 1.18,
            ),
          ),
        ],
      ),
    ),
  );
}

/// A single touch target with a legible two-line label, also at larger text scales.
class WorkspaceTile extends StatelessWidget {
  const WorkspaceTile(
    this.icon,
    this.title,
    this.subtitle, {
    super.key,
    this.onTap,
    this.accent,
  });
  final IconData icon;
  final String title, subtitle;
  final VoidCallback? onTap;
  final Color? accent;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: Card(
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            child: Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color:
                        accent?.withValues(alpha: .12) ??
                        colors.primaryContainer,
                    borderRadius: BorderRadius.circular(13),
                  ),
                  child: Icon(
                    icon,
                    size: 23,
                    color: accent ?? colors.onPrimaryContainer,
                  ),
                ),
                const SizedBox(width: 13),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                          fontSize: 16,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        subtitle,
                        style: TextStyle(
                          color: colors.onSurfaceVariant,
                          height: 1.35,
                          fontSize: 13,
                        ),
                      ),
                    ],
                  ),
                ),
                if (onTap != null) ...[
                  const SizedBox(width: 6),
                  Icon(
                    Icons.chevron_right_rounded,
                    color: colors.onSurfaceVariant,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

String elapsedLabel(int minutes, bool english) {
  final hours = minutes ~/ 60;
  final remainder = (minutes % 60).toString().padLeft(2, '0');
  return english ? '$hours h $remainder min' : '$hours ч $remainder мин';
}

Future<void> refreshWorkspace(Future<void> Function() refresh) async {
  try {
    await refresh();
  } catch (_) {
    // The persistent retry banner in the shell is driven by store.syncFailed.
  }
}

/// Keep full-screen scrolling on tablets without stretching form fields and
/// reading columns from edge to edge. Respect the iPhone's landscape cutout.
EdgeInsets detailInsets(BuildContext context, {double vertical = 20}) {
  final width = MediaQuery.sizeOf(context).width;
  final safe = MediaQuery.paddingOf(context);
  final gutter = ((width - 704) / 2).clamp(20.0, double.infinity);
  return EdgeInsets.fromLTRB(
    gutter < safe.left + 12 ? safe.left + 12 : gutter,
    vertical,
    gutter < safe.right + 12 ? safe.right + 12 : gutter,
    vertical + safe.bottom,
  );
}
