import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoPageTransitionsBuilder;
import 'package:flutter/gestures.dart';
import 'package:material_ui/material_ui.dart';

bool reduceSeatMapMotion(BuildContext context) =>
    MediaQuery.disableAnimationsOf(context) ||
    WidgetsBinding
        .instance
        .platformDispatcher
        .accessibilityFeatures
        .reduceMotion;

class PressFeedback extends StatefulWidget {
  const PressFeedback({super.key, required this.child, this.enabled = true});
  final Widget child;
  final bool enabled;
  @override
  State<PressFeedback> createState() => _PressFeedbackState();
}

class _PressFeedbackState extends State<PressFeedback> {
  bool pressed = false;
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: widget.enabled
        ? (_) => setState(() => pressed = true)
        : null,
    onPointerUp: (_) => setState(() => pressed = false),
    onPointerCancel: (_) => setState(() => pressed = false),
    child: AnimatedScale(
      scale: pressed && widget.enabled && !reduceSeatMapMotion(context)
          ? .975
          : 1,
      duration: Duration(milliseconds: reduceSeatMapMotion(context) ? 0 : 130),
      curve: Curves.easeOutCubic,
      child: widget.child,
    ),
  );
}

class SeatMapPageTransitions extends PageTransitionsBuilder {
  const SeatMapPageTransitions();
  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final platform = Theme.of(context).platform;
    final reduced = reduceSeatMapMotion(context);
    final native =
        !reduced &&
        (platform == TargetPlatform.iOS || platform == TargetPlatform.macOS);
    // Always retain the same wrapper during a push and its reverse.
    if (!route.isFirst && !route.fullscreenDialog) {
      child = _EdgeReturn(route: route, native: native, child: child);
    }
    if (reduced) return child;
    if (native) {
      return const CupertinoPageTransitionsBuilder().buildTransitions(
        route,
        context,
        animation,
        secondaryAnimation,
        child,
      );
    }
    // Fade through the app surface before bringing in the new text. The
    // restaurant photo travels independently above both routes.
    final content = FadeTransition(
      opacity: animation.drive(
        CurveTween(
          curve: route.opaque
              ? const Interval(.27, 1, curve: Curves.easeOutCubic)
              : Curves.easeOut,
        ),
      ),
      child: SlideTransition(
        position: animation.drive(
          Tween(
            begin: const Offset(0, .035),
            end: Offset.zero,
          ).chain(CurveTween(curve: Curves.easeOutCubic)),
        ),
        child: child,
      ),
    );
    if (!route.opaque) return content;
    return Stack(
      fit: StackFit.expand,
      children: [
        FadeTransition(
          opacity: animation.drive(
            CurveTween(curve: const Interval(0, .27, curve: Curves.easeOut)),
          ),
          child: ColoredBox(color: Theme.of(context).scaffoldBackgroundColor),
        ),
        content,
      ],
    );
  }
}

/// The native iOS leading-edge recognizer is interactive. The opposite edge,
/// reduced-motion mode and routes guarded by a PopScope use maybePop.
/// A parent recognizer (no overlay) leaves maps, inputs and carousels usable.
class _EdgeReturn extends StatefulWidget {
  const _EdgeReturn({
    required this.route,
    required this.native,
    required this.child,
  });
  final PageRoute<dynamic> route;
  final bool native;
  final Widget child;
  @override
  State<_EdgeReturn> createState() => _EdgeReturnState();
}

class _EdgeReturnState extends State<_EdgeReturn> {
  double _distance = 0;
  double _direction = 1;
  bool _tracking = false;
  final _pointers = <int>{};

  bool _allow(PointerDownEvent event) {
    final route = widget.route;
    if (!route.isCurrent ||
        route.popGestureInProgress ||
        route.animation?.isCompleted != true ||
        _pointers.length > 1) {
      return false;
    }
    final box = context.findRenderObject() as RenderBox;
    final dx = box.globalToLocal(event.position).dx;
    if (dx <= 28) return !widget.native || !route.popGestureEnabled;
    return dx >= box.size.width - 28;
  }

  void _finish(DragEndDetails end) {
    final route = widget.route;
    final velocity = (end.primaryVelocity ?? 0) * _direction;
    final inward = _distance * _direction;
    if (!_tracking || !route.isCurrent || route.popGestureInProgress) return;
    _tracking = false;
    if ((inward >= 68 && velocity > -300) || (inward > 28 && velocity > 550)) {
      FocusManager.instance.primaryFocus?.unfocus();
      route.navigator?.maybePop();
    }
  }

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (e) {
      _pointers.add(e.pointer);
      if (_pointers.length > 1) _tracking = false;
    },
    onPointerUp: (e) => _pointers.remove(e.pointer),
    onPointerCancel: (e) => _pointers.remove(e.pointer),
    child: RawGestureDetector(
      excludeFromSemantics: true,
      behavior: HitTestBehavior.translucent,
      gestures: {
        _InwardDrag: GestureRecognizerFactoryWithHandlers<_InwardDrag>(
          _InwardDrag.new,
          (gesture) => gesture
            ..allowed = _allow
            // A scale recognizer waits for pan slop (twice touch slop).
            // Let maps and horizontal lists accept their drag first.
            ..gestureSettings = DeviceGestureSettings(
              touchSlop:
                  MediaQuery.gestureSettingsOf(context).panSlop ?? kPanSlop,
            )
            ..dragStartBehavior = DragStartBehavior.down
            ..onStart = (details) {
              _distance = 0;
              _direction = details.localPosition.dx <= 28 ? 1 : -1;
              _tracking = _pointers.length < 2;
            }
            ..onUpdate = (details) {
              _distance += details.primaryDelta ?? 0;
            }
            ..onCancel = () {
              _tracking = false;
            }
            ..onEnd = _finish,
        ),
      },
      child: widget.child,
    ),
  );
}

class _InwardDrag extends HorizontalDragGestureRecognizer {
  late bool Function(PointerDownEvent) allowed;
  @override
  bool isPointerAllowed(PointerEvent event) =>
      event is PointerDownEvent &&
      allowed(event) &&
      super.isPointerAllowed(event);
}
