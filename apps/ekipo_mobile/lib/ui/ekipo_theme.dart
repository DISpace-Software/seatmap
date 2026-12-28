import 'package:material_ui/material_ui.dart';

const ink = Color(0xff211b36);
const lime = Color(0xffdbf59a);
const lavender = Color(0xffc6b0ff);

/// Build the two palettes once, outside the eight-second workspace update loop.
final lightTheme = _theme(false);
final darkTheme = _theme(true);

ThemeData _theme(bool dark) {
  final background = dark ? const Color(0xff14121f) : const Color(0xfff6f5fa);
  final card = dark ? const Color(0xff211e30) : Colors.white;
  final line = dark ? const Color(0xff40394f) : const Color(0xffe6e2ef);
  final palette = ColorScheme.fromSeed(
    seedColor: const Color(0xff724bc0),
    brightness: dark ? Brightness.dark : Brightness.light,
    primary: dark ? lavender : const Color(0xff6441ac),
    onPrimary: dark ? ink : Colors.white,
    primaryContainer: dark ? const Color(0xff423360) : const Color(0xffede6ff),
    onPrimaryContainer: dark
        ? const Color(0xffefe8ff)
        : const Color(0xff43277a),
    surface: card,
    onSurface: dark ? const Color(0xfff6f3ff) : ink,
    onSurfaceVariant: dark ? const Color(0xffc3bdd5) : const Color(0xff625d73),
    outlineVariant: line,
  );
  final border = OutlineInputBorder(
    borderRadius: BorderRadius.circular(15),
    borderSide: BorderSide(
      color: dark ? const Color(0xff554b69) : const Color(0xffd9d4e5),
    ),
  );
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(15));
  return ThemeData(
    useMaterial3: true,
    colorScheme: palette,
    scaffoldBackgroundColor: background,
    dividerColor: line,
    appBarTheme: AppBarTheme(
      backgroundColor: background,
      foregroundColor: palette.onSurface,
      centerTitle: false,
      elevation: 0,
      scrolledUnderElevation: 0,
    ),
    cardTheme: CardThemeData(
      color: card,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: line),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: card,
      border: border,
      enabledBorder: border,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
      focusedBorder: border.copyWith(
        borderSide: BorderSide(color: palette.primary, width: 1.8),
      ),
      errorMaxLines: 3,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: shape,
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: shape,
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      shape: shape,
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 68,
      elevation: 0,
      backgroundColor: card,
      indicatorColor: palette.primaryContainer,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: states.contains(WidgetState.selected)
              ? palette.primary
              : palette.onSurfaceVariant,
        ),
      ),
    ),
  );
}

/// Only the incoming page animates. An outgoing protected view must leave
/// the tree immediately. The transition never interferes with hit testing.
class PageEntrance extends StatelessWidget {
  const PageEntrance({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return child;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 155),
      curve: Curves.easeOutCubic,
      child: child,
      builder: (_, value, body) =>
          Transform.translate(offset: Offset(0, 7 * (1 - value)), child: body),
    );
  }
}
