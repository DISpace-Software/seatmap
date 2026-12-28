import 'dart:async';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:seatmap_mobile/data/preorder_cart_key.dart';
import 'package:seatmap_mobile/domain/menu.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';
import 'package:seatmap_mobile/ui/components.dart';
import 'package:seatmap_mobile/ui/screens/menu_screen.dart';
import 'package:seatmap_mobile/ui/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
// ignore: depend_on_referenced_packages
import 'package:shared_preferences_platform_interface/shared_preferences_platform_interface.dart';

import 'menu_preorder_test.dart' as fixture;
import 'orders_tab_test.dart' as orders;
import 'preorder_recovery_test.dart' as recovery;

class _SlowStore extends InMemorySharedPreferencesStore {
  _SlowStore() : super.empty();
  final started = Completer<void>();
  final release = Completer<void>();

  @override
  Future<bool> setValue(String type, String key, Object value) async {
    if (key.contains('preorder-cart-')) {
      if (!started.isCompleted) started.complete();
      await release.future;
    }
    return super.setValue(type, key, value);
  }
}

class _DelayedRepository extends fixture.MenuRepository {
  final saved = Completer<Map<String, dynamic>>();
  final fetched = Completer<List<Map<String, dynamic>>>();
  int saves = 0, requests = 0, menuLoads = 0;

  @override
  Future<Map<String, dynamic>> savePreorderDraft(
    Booking booking,
    Map<String, dynamic> body,
  ) {
    saves++;
    return saved.future;
  }

  @override
  Future<List<Map<String, dynamic>>> preorderDrafts(Booking booking) {
    requests++;
    return fetched.future;
  }

  @override
  Future<List<MenuDish>> loadMenu(Restaurant restaurant) {
    menuLoads++;
    return super.loadMenu(restaurant);
  }
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test(
    'logout removes queued and in-flight writes, including demo orders',
    () async {
      final original = SharedPreferencesStorePlatform.instance;
      addTearDown(() => SharedPreferencesStorePlatform.instance = original);
      final store = _SlowStore();
      SharedPreferencesStorePlatform.instance = store;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('language', 'bg');
      var current = true;
      final storage = PreorderStorage(
        isCurrent: () => current,
        ready: Future.value(),
      );
      final key = preorderCartKey(recovery.liveBooking, null);
      await storage.saveDemo(fixture.booking, orders.order('demo', 'Secret'));
      final inFlight = storage.save(key, {'notes': 'Private'});
      await store.started.future;
      final queued = storage.save(key, {'notes': 'More private'});
      current = false;
      final cleared = clearPreorderCarts(prefs);
      store.release.complete();
      await Future.wait([inFlight, queued, cleared]);
      await storage.save(key, {'notes': 'Late callback'});
      await prefs.reload();
      expect(prefs.getKeys(), {'language'});
      expect(prefs.getString('language'), 'bg');
    },
  );

  testWidgets(
    'a double tap saves once and a response after logout cannot restore notes',
    (tester) async {
      fixture.phone(tester);
      final repo = _DelayedRepository();
      final controller = AppController(initialLanguage: 'en', repository: repo);
      await controller.initialize();
      var callbacks = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: seatMapTheme(),
          home: PreorderCartScreen(
            controller: controller,
            restaurant: fixture.restaurant,
            booking: recovery.liveBooking,
            dishes: fixture.dishes,
            quantities: const {1: 1},
            policy: const PreorderSettings(enabled: true),
            onFormChanged: (_, _, _) => callbacks++,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final key = preorderCartKey(recovery.liveBooking, null);
      final prefs = await SharedPreferences.getInstance();
      await tester.enterText(
        find.byKey(const ValueKey('dish-note-1')),
        'Secret',
      );
      await tester.pumpAndSettle();
      final submit = find.text('Save unpaid draft');
      await tester.tap(submit);
      await tester.tap(submit);
      await tester.pump();
      expect(repo.saves, 1);
      expect(prefs.getString(key), contains('Secret'));

      await controller.logout();
      final revision = controller.preorderRevision;
      await tester.pump();
      expect(find.text('Secret'), findsNothing);
      expect(prefs.containsKey(key), isFalse);
      repo.saved.complete(orders.order('old', 'Previous account'));
      await tester.pumpAndSettle();
      await tester.pumpWidget(const SizedBox.shrink());
      expect(callbacks, 0);
      expect(controller.preorderRevision, revision);
      expect(prefs.containsKey(key), isFalse);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'logout cancels queued order lookups and ignores late order badges',
    (tester) async {
      fixture.phone(tester);
      final repo = _DelayedRepository();
      final controller = AppController(initialLanguage: 'en', repository: repo);
      await controller.initialize();
      final future = DateTime.now().add(const Duration(days: 3));
      controller.bookings = [
        for (var i = 0; i < 6; i++)
          orders.visit('b$i', future, demo: false, token: 'access$i'),
      ];
      final counts = <int>[];
      await tester.pumpWidget(
        MaterialApp(
          theme: seatMapTheme(),
          home: PreordersScreen(
            controller: controller,
            onActiveCountChanged: counts.add,
          ),
        ),
      );
      await tester.pump();
      expect(repo.requests, 3);
      await controller.logout();
      await tester.pumpAndSettle();
      repo.fetched.complete([orders.order('old', 'Previous account')]);
      await tester.pumpAndSettle();
      expect(repo.requests, 3);
      expect(counts, [0]);
      expect(find.textContaining('Previous account'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('back preserves search and portions without reloading the menu', (
    tester,
  ) async {
    fixture.phone(tester);
    final repo = _DelayedRepository();
    final controller = AppController(initialLanguage: 'en', repository: repo);
    await tester.pumpWidget(
      MaterialApp(
        theme: seatMapTheme(),
        home: MenuScreen(
          controller: controller,
          restaurant: fixture.restaurant,
          booking: fixture.booking,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Burr');
    await tester.pumpAndSettle();
    final add = find.byTooltip('Add to preorder');
    await tester.scrollUntilVisible(
      add.hitTestable(),
      160,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(add);
    await tester.pumpAndSettle();
    await tester.tap(find.byType(PrimaryButton));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add one'));
    await tester.pumpAndSettle();
    final split = find.text('Different instructions for each portion');
    await tester.ensureVisible(split);
    await tester.pumpAndSettle();
    await tester.tap(split);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('dish-note-1-0')), 'Keep');
    await tester.enterText(
      find.byKey(const ValueKey('dish-note-1-1')),
      'Remove',
    );
    await tester.pumpAndSettle();
    final remove = find.byTooltip('Remove one');
    await tester.ensureVisible(remove);
    await tester.pumpAndSettle();
    await tester.tap(remove);
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Add one'));
    await tester.pumpAndSettle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(repo.menuLoads, 1);
    expect(find.text('Burr'), findsOneWidget);
    await tester.tap(find.byType(PrimaryButton));
    await tester.pumpAndSettle();
    expect(find.text('Burrata\n× 2'), findsOneWidget);
    expect(find.text('Keep'), findsOneWidget);
    expect(find.text('Remove'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
