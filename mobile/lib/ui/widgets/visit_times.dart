import 'package:material_ui/material_ui.dart';

import '../components.dart';
import '../motion.dart';

/// Keep the guest's choice in view, even if it is many hours after opening.
/// Navigation starts at the selected time. Only subsequent choices scroll.
class VisitTimes extends StatefulWidget {
  const VisitTimes({
    super.key,
    required this.times,
    required this.selected,
    required this.onSelected,
  });

  final List<String> times;
  final String selected;
  final ValueChanged<String> onSelected;

  @override
  State<VisitTimes> createState() => _VisitTimesState();
}

class _VisitTimesState extends State<VisitTimes> {
  ScrollController? _scroll;
  double? _target;

  @override
  void dispose() {
    _scroll?.dispose();
    super.dispose();
  }

  void _focus(double target) {
    if (_target == target) return;
    _target = target;
    if (_scroll == null) {
      _scroll = ScrollController(
        initialScrollOffset: target,
        keepScrollOffset: false,
      );
      return;
    }
    // Wait for the new day's scroll extents and drop superseded taps.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _target != target || !_scroll!.hasClients) return;
      if (reduceSeatMapMotion(context)) {
        _scroll!.jumpTo(target);
      } else {
        _scroll!.animateTo(
          target,
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOutCubic,
        );
        // Programmatic scrolling normally consumes the next tap just to stop.
        // Keep the visible times tappable while centering the previous choice.
        _scroll!.position.context.setIgnorePointer(false);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final font = MediaQuery.textScalerOf(context).scale(12);
    final extent = 32 + 5 * font;
    return SizedBox(
      height: 22 + font * 1.4,
      child: LayoutBuilder(
        builder: (_, bounds) {
          final index = widget.times.indexOf(widget.selected);
          final maximum = (extent * widget.times.length - bounds.maxWidth)
              .clamp(0.0, double.infinity);
          _focus(
            ((index + .5) * extent - bounds.maxWidth / 2).clamp(0.0, maximum),
          );
          return ListView.builder(
            controller: _scroll,
            itemExtent: extent,
            scrollDirection: Axis.horizontal,
            itemCount: widget.times.length,
            itemBuilder: (_, i) {
              final time = widget.times[i];
              return Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: ChoicePill(
                  time,
                  selected: time == widget.selected,
                  onTap: () => widget.onSelected(time),
                  padding: 8,
                ),
              );
            },
          );
        },
      ),
    );
  }
}
