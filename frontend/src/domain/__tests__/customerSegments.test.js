import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerSegments, customerSegmentCounts, filterCustomerSegment } from '../customers/customerSegments.js';

const customers = [
  { profileId: 1, isVip: true, isRegularCustomer: false, count: 15, noShows: 3, guestCancellations: 1, deletedCount: 1,
    periodReservations: [{ outcome: 'visit' }, { outcome: 'deleted' }] },
  { profileId: 2, isRegularCustomer: true, noShows: 3, frequentNoShow: true,
    periodReservations: [{ outcome: 'noShow' }, { outcome: 'noShow' }] },
  { profileId: 3, adminCancellations: 2, deletedCount: 1,
    periodReservations: [{ outcome: 'adminCancelled' }, { outcome: 'adminCancelled' }] },
  { profileId: 4, isVip: true, isRegularCustomer: true, guestCancellations: 1, periodReservations: [{ outcome: 'guestCancelled' }] },
  { profileId: 5, isManualProfile: true },
];
const ids = (segment, period) => filterCustomerSegment(customers, segment, period).map((customer) => customer.profileId);

test('profile flags follow server decisions without promoting guests by reservation count', () => {
  assert.deepEqual(ids('regular'), [2, 4]);
  assert.deepEqual(ids('vip'), [1, 4]);
  assert.deepEqual(ids('frequentNoShow'), [2]);
  assert.deepEqual(ids('noShows'), [1, 2]);
  assert.deepEqual(ids('cancellations'), [1, 3, 4]);
  assert.deepEqual(ids('deleted'), [1, 3]);
});

test('event filters use period outcomes and count people once, keeping a deleted booking distinct', () => {
  assert.deepEqual(ids('noShows', 'week'), [2]);
  assert.deepEqual(ids('cancellations', 'month'), [3, 4]);
  assert.deepEqual(ids('deleted', 'week'), [1]);
  assert.deepEqual(ids('vip', 'week'), [1, 4]);
  assert.deepEqual(ids('all', 'week'), [1, 2, 3, 4, 5]);
  assert.equal(filterCustomerSegment(customers, 'constructor'), customers);
});

test('every badge equals its actual filtered result for both period scopes', () => {
  const initial = structuredClone(customers);
  for (const period of ['all', 'week']) {
    const counts = customerSegmentCounts(customers, period);
    for (const segment of customerSegments) assert.equal(counts[segment], ids(segment, period).length);
  }
  assert.deepEqual(customers, initial);
});

test('cancelled bookings without a known source remain discoverable without labelling unmarked dates as cancellations', () => {
  const unknown = { outcome: 'unknown', status: 'Cancelled' };
  const unmarked = { outcome: 'unknown', status: 'Released' };
  const group = [unknown, unmarked].map((row) => ({ reservations: [row], periodReservations: [row] }));
  for (const period of ['all', 'today']) {
    assert.deepEqual(filterCustomerSegment(group, 'cancellations', period), [group[0]]);
  }
});
