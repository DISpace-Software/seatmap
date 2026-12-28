import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';

import '../motion.dart';

/// Keep the five tab trees alive, including order badge updates and scroll
/// positions. The gesture arena gives horizontal lists and fields first choice.
/// A single accepted drag changes at most one tab.
class TabDeck extends StatefulWidget {
  const TabDeck({
    super.key,
    required this.index,
    required this.onChange,
    required this.children,
    required this.scrollControllers,
  });
  final int index;
  final ValueChanged<int> onChange;
  final List<Widget> children;
  final List<ScrollController> scrollControllers;

  @override
  State<TabDeck> createState() => _TabDeckState();
}

class _TabDeckState extends State<TabDeck> with SingleTickerProviderStateMixin {
  late final _slide = AnimationController.unbounded(vsync: this, value: 0);
  double _drag = 0;
  int? _from;
  final _pointers = <int>{};

  @override
  void didUpdateWidget(TabDeck oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.index != widget.index) {
      _from = null;
      _slide.value = reduceSeatMapMotion(context)
          ? 0
          : (oldWidget.index < widget.index ? 18 : -18);
      _settle();
    }
  }

  void _settle() {
    _from = null;
    if (_slide.value != 0) {
      _slide.animateTo(
        0,
        duration: const Duration(milliseconds: 175),
        curve: Curves.easeOutCubic,
      );
    }
  }

  void _finish(DragEndDetails details) {
    final velocity = details.primaryVelocity ?? 0;
    final limit = (MediaQuery.sizeOf(context).width * .20).clamp(54.0, 100.0);
    final commit =
        _drag.abs() >= limit || (velocity.abs() >= 550 && _drag.abs() > 25);
    final next = widget.index + (_drag > 0 ? -1 : 1);
    if (commit &&
        velocity * _drag.sign > -300 &&
        _from == widget.index &&
        next >= 0 &&
        next < widget.children.length) {
      widget.onChange(next);
    } else {
      _settle();
    }
  }

  @override
  void dispose() {
    _slide.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRect(
    child: Listener(
      onPointerDown: (e) {
        _pointers.add(e.pointer);
        if (_pointers.length > 1) _settle();
      },
      onPointerUp: (e) => _pointers.remove(e.pointer),
      onPointerCancel: (e) => _pointers.remove(e.pointer),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        dragStartBehavior: DragStartBehavior.down,
        onHorizontalDragStart: (_) {
          _from = _pointers.length == 1 ? widget.index : null;
          _drag = 0;
        },
        onHorizontalDragUpdate: (details) {
          if (_from == null) return;
          _drag += details.primaryDelta ?? 0;
          if (!reduceSeatMapMotion(context)) {
            _slide.value = (_drag * .16).clamp(-24, 24);
          }
        },
        onHorizontalDragCancel: _settle,
        onHorizontalDragEnd: _finish,
        child: AnimatedBuilder(
          animation: _slide,
          builder: (_, body) =>
              Transform.translate(offset: Offset(_slide.value, 0), child: body),
          child: IndexedStack(
            index: widget.index,
            sizing: StackFit.expand,
            children: [
              for (var i = 0; i < widget.children.length; i++)
                TickerMode(
                  enabled: i == widget.index,
                  child: ExcludeFocus(
                    excluding: i != widget.index,
                    child: PrimaryScrollController(
                      controller: widget.scrollControllers[i],
                      automaticallyInheritForPlatforms: TargetPlatform.values
                          .toSet(),
                      child: widget.children[i],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}
