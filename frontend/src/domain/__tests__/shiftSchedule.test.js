import assert from 'node:assert/strict';
import test from 'node:test';
import { mapQuantity } from '../../i18n/adminText.js';
import { normalizeReservation } from '../../admin/api/reservationMappers.js';
import { adjacentDay, buildShiftSchedule, needsGuestMoveConfirmation, restaurantWallClock, sameTables, searchVisits } from '../adminMap/shiftSchedule.js';
import { formatLocalDate } from '../adminMap/liveReservations.js';

const date = '2026-12-16';
const make = (id, values = {}) => normalizeReservation({
  id, guestName: 'Ива', reservedTime: '16:00', reservedDate: date, status: 'Approved', area: 'terrace',
  createdByAdmin: false, tableIds: ['T1'], ...values,
});

test('each distinct booking is counted once per table including a seated party and a later group', () => {
  const group = make(2, { reservedTime: '19:30', tableIds: ['T1', 'T1', 'T2'] });
  const seats = make(1, { isArrived: true });
  const walkIn = make(3, { isWalkIn: true, isArrived: true, tableIds: ['T2'] });
  const { visits, byTable } = buildShiftSchedule([group, seats, group, walkIn], date);
  assert.deepEqual(visits, [seats, walkIn, group]);
  assert.deepEqual(byTable.get('T1'), { bookings: 2, visits: [seats, group] });
  assert.deepEqual(byTable.get('T2'), { bookings: 1, visits: [walkIn, group] });
});

test('selected day excludes holds, cancelled, missed, deleted, pending email and completed visits', () => {
  const rows = [
    { isNoShow: true }, { isDeleted: true }, { isHallBlock: true }, { status: 'Cancelled' },
    { status: 'Released' }, { status: 'AwaitingEmailConfirmation' }, { hasCompletedVisit: true },
    { reservedDate: '2026-12-17' }, { createdByAdmin: true, phone: 'admin', guestName: 'Admin block' },
  ].map((values, i) => make(i, values));
  assert.equal(buildShiftSchedule(rows, date).visits.length, 0);
  assert.equal(buildShiftSchedule(rows, '2026-12-17').byId.size, 1);
});

test('guest selection needs confirmation only for changed tables or hall, with legacy casing supported', () => {
  const row = make(1, { tableIds: ['M1', 'M2'] });
  assert.ok(sameTables(row.tableIds, ['m2', ' M1 ', 'M1']));
  assert.ok(!sameTables(['M1'], ['М1']));
  assert.equal(needsGuestMoveConfirmation(row, { ...row, guestCount: 6, tableIds: ['M2', 'M1'] }), false);
  assert.equal(needsGuestMoveConfirmation(row, { ...row, area: 'inside' }), true);
  assert.equal(needsGuestMoveConfirmation(row, { ...row, tableIds: ['M2'] }), true);
  assert.equal(normalizeReservation({ CreatedByAdmin: false }).bookingOrigin, 'guest');
  assert.equal(normalizeReservation({}).bookingOrigin, 'unknown');
  assert.equal(normalizeReservation({ BookingOrigin: 'guest' }).bookingOrigin, 'guest');
});

test('no extra confirmation for employee, walk-in, waitlist or block', () => {
  for (const fields of [{ createdByAdmin: true }, { createdByAdminUserId: 7 }, { createdByAdminName: 'Owner' },
    { bookingOrigin: 'staff' }, { bookingOrigin: 'waitlist' }, { isWalkIn: true }, { isHallBlock: true }]) {
    assert.equal(needsGuestMoveConfirmation(make(1, fields), { area: 'terrace', tableIds: ['T2'] }), false);
  }
});

test('new guest selection can be found after a move, cancellation and refresh', () => {
  const rows = [make(1), make(2, { tableIds: ['T5'], status: 'Pending', guestName: 'Мария', phone: '+359 111-234', reservedTime: '20:45' })];
  const schedule = buildShiftSchedule(rows, date);
  for (const query of ['марИ', ' t5 ', '20:45', '111 234']) assert.deepEqual(searchVisits(schedule.visits, query), [rows[1]]);
  assert.deepEqual(searchVisits(schedule.visits, ' '), rows);
  assert.deepEqual(searchVisits(schedule.visits, '18:30'), []);
  assert.equal(buildShiftSchedule([make(1, { tableIds: ['T5'] }), rows[1]], date).byTable.get('T5').bookings, 2);
  assert.equal(buildShiftSchedule([make(1, { status: 'Cancelled' }), rows[1]], date).byTable.has('T1'), false);
});

test('restaurant wall date and day buttons handle midnight, daylight saving and year boundaries', () => {
  const clock = restaurantWallClock(new Date('2026-12-31T22:30:00Z'), 'Europe/Sofia');
  assert.equal(formatLocalDate(clock), '2027-01-01');
  assert.equal(clock.getHours(), 0);
  assert.equal(adjacentDay('2027-01-01', -1), '2026-12-31');
  assert.equal(adjacentDay('2026-03-29', 1), '2026-03-30');
  assert.equal(adjacentDay('2028-02-28', 1), '2028-02-29');
});

test('shift quantities follow the staff locale and Russian teen exceptions', () => {
  assert.deepEqual([1, 3, 5, 11, 21].map(n => mapQuantity('ru', 'guests', n)),
    ['1 гость', '3 гостя', '5 гостей', '11 гостей', '21 гость']);
  assert.equal(mapQuantity('ru', 'seats', 4), '4 места');
  assert.equal(mapQuantity('ru', 'tables', 18), '18 столов');
  assert.equal(mapQuantity('bg', 'tables', 1), '1 маса');
  assert.equal(mapQuantity('en', 'guests', 1), '1 guest');
});
