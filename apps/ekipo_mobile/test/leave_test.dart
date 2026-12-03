import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';
import 'package:ekipo_mobile/core/leave_service.dart';
import 'package:ekipo_mobile/features/leave_screen.dart';

void main() {
  test('policy calendar: holidays, weekends and sickness', () {
    final policy = {
      'workdays': [1, 2, 3, 4, 5],
      'holidays': ['2027-01-04'],
    };
    expect(
      chargeableDates('2027-01-01', '2027-01-10', 'paid', policy).length,
      5,
    );
    expect(
      chargeableDates('2027-01-01', '2027-01-10', 'sick', policy).length,
      10,
    );
    expect(
      () => chargeableDates('2027-12-31', '2028-01-02', 'paid', policy),
      throwsStateError,
    );
  });
  test('preview approval, privacy, quota and reversal', () async {
    final store = EkipoStore()
      ..actorId = 2
      ..role = 'Waiter';
    final service = LeaveService(store);
    await service.request('paid', '2027-01-04', '2027-01-08');
    var data = await service.load(2027);
    final r = (data['mine']['requests'] as List).single as Map;
    expect(data['mine']['paidUsed'], 0);
    await expectLater(service.decide(r, 'approve', ''), throwsStateError);
    store.role = 'Owner';
    await service.decide(r, 'approve', '');
    expect((await service.load(2027))['mine']['paidUsed'], 5);
    await expectLater(service.decide(r, 'approve', ''), throwsStateError);
    await expectLater(
      service.setPolicy(2, 2027, {
        'paid': 4,
        'unpaid': 60,
        'workdays': [1, 2, 3, 4, 5],
      }),
      throwsStateError,
    );
    await service.decide(r, 'cancel', 'Changed plans');
    expect((await service.load(2027))['mine']['paidUsed'], 0);
    store.dispose();
  });
  test(
    'sickness requires certificate; binary validation and size limit',
    () async {
      final store = EkipoStore()
        ..actorId = 2
        ..role = 'Owner';
      final service = LeaveService(store);
      await service.request('sick', '2027-01-04', '2027-01-08');
      final r =
          ((await service.load(2027))['mine']['requests'] as List).single
              as Map;
      await expectLater(service.decide(r, 'approve', ''), throwsStateError);
      expect(
        () => LeaveService.mime(Uint8List(5 * 1024 * 1024 + 1)),
        throwsStateError,
      );
      expect(
        () => LeaveService.mime(Uint8List.fromList([60, 104, 116, 109, 108])),
        throwsStateError,
      );
      await service.attach(r, Uint8List.fromList('%PDF-1.7'.codeUnits));
      await service.decide(r, 'approve', '');
      expect((await service.load(2027))['mine']['paidUsed'], 0);
      store.dispose();
    },
  );
  for (final width in [320.0, 430.0, 768.0]) {
    testWidgets('leave screen fits $width with large text', (tester) async {
      tester.view.physicalSize = Size(width, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final store = EkipoStore()..role = 'Owner';
      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context)
                .copyWith(textScaler: const TextScaler.linear(1.4)),
            child: child!,
          ),
          home: LeaveScreen(store: store, initialDate: DateTime(2027, 1, 1)),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.textContaining('20 / 20'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Заяви отсъствие'), 200);
      await Scrollable.ensureVisible(
        tester.element(find.text('Заяви отсъствие')),
        alignment: 0.5,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Заяви отсъствие'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Нова заявка'), findsOneWidget);
      store.dispose();
    });
  }
}
