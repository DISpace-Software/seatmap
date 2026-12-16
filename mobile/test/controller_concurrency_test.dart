import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:seatmap_mobile/data/booking_access_store.dart';
import 'package:seatmap_mobile/data/guest_account_repository.dart';
import 'package:seatmap_mobile/data/seatmap_repository.dart';
import 'package:seatmap_mobile/domain/models.dart';
import 'package:seatmap_mobile/state/app_controller.dart';

Booking booking(String id) => Booking(
  id: id,
  restaurantId: 'cofein',
  restaurantName: 'Cofein',
  restaurantImage: '',
  date: DateTime(2026, 12, 1),
  time: '19:00',
  guests: 2,
  tableIds: const ['1'],
  tableLabel: '1',
  guestName: 'Guest',
  phone: '123',
);

class DelayedCancellation extends SeatMapRepository {
  DelayedCancellation() : super(baseUrl: 'https://example.test');
  final result = Completer<Booking>();
  Booking? received, refreshed;
  @override
  Future<Booking> cancelBooking(Booking value) {
    received = value;
    return result.future;
  }

  @override
  Future<Booking> refreshBooking(Booking value) async => refreshed ?? value;
}

class AcceptedOffer extends GuestAccountRepository {
  AcceptedOffer() : super(baseUrl: 'https://example.test');
  @override
  Future<Map<String, dynamic>> waitlist(
    String restaurantId, {
    String path = '',
    String method = 'GET',
    Map<String, dynamic>? body,
  }) async => {
    'id': 'accepted',
    'reservedDate': '2026-12-01',
    'reservedTime': '19:00',
    'guestCount': 2,
    'tableIds': ['1'],
    'guestName': 'Guest',
    'status': 'Approved',
    'managementToken': 'test-capability',
  };
  @override
  Future<Map<String, dynamic>> waitlistInbox() async => {'entries': []};
}

class UnavailableKeychain implements BookingAccessStore {
  @override
  Future<String?> read(String bookingId) async => null;
  @override
  Future<void> write(String bookingId, String token) async {
    throw StateError('Keychain unavailable');
  }
}

void main() {
  for (final recoverFromError in [false, true]) {
    test(
      'cancellation targets ID after list insertion (recovery=$recoverFromError)',
      () async {
        final repository = DelayedCancellation();
        final controller = AppController(
          repository: repository,
          initialLanguage: 'en',
        );
        addTearDown(controller.dispose);
        addTearDown(repository.close);
        final original = booking('cofein:old');
        controller.bookings = [original];
        final pending = controller.cancelBooking(original.id);
        controller.bookings.insert(0, booking('cofein:new'));
        final cancelled = original.copyWith(status: 'cancelled');
        if (recoverFromError) {
          // The server can commit before a response timeout; reconcile its status.
          repository.refreshed = cancelled;
          repository.result.completeError(TimeoutException('Response lost'));
        } else {
          repository.result.complete(cancelled);
        }
        await pending;
        expect(controller.bookings.map((b) => b.id), [
          'cofein:new',
          'cofein:old',
        ]);
        expect(controller.bookings.first.status, 'confirmed');
        expect(controller.bookings.last.status, 'cancelled');
        expect(repository.received?.id, original.id);
      },
    );
  }
  test('cancellation does not resurrect removed history', () async {
    final repository = DelayedCancellation();
    final controller = AppController(repository: repository);
    addTearDown(controller.dispose);
    addTearDown(repository.close);
    final original = booking('cofein:old');
    controller.bookings = [original];
    final pending = controller.cancelBooking(original.id);
    controller.bookings.clear();
    repository.result.complete(original.copyWith(status: 'cancelled'));
    await pending;
    expect(controller.bookings, isEmpty);
  });
  test('accepted waitlist reservation survives Keychain failure', () async {
    final accounts = AcceptedOffer();
    final repository = SeatMapRepository(baseUrl: 'https://example.test');
    final controller = AppController(
      repository: repository,
      accounts: accounts,
      bookingAccess: UnavailableKeychain(),
      initialLanguage: 'en',
    );
    addTearDown(controller.dispose);
    addTearDown(accounts.close);
    addTearDown(repository.close);
    controller.isLoggedIn = true;
    controller.profile = const GuestProfile(id: 'guest', phone: '123');
    await controller.confirmWaitlist(
      const Restaurant(id: 'cofein', name: 'Cofein'),
      'entry',
      'offer',
    );
    expect(controller.bookings.single.id, 'cofein:accepted');
    expect(controller.bookings.single.status, 'confirmed');
    expect(controller.bookings.single.managementToken, 'test-capability');
    expect(controller.bookingsError, isNotNull);
    expect(
      controller.bookings.single.toJson().containsKey('managementToken'),
      isFalse,
    );
  });
}
