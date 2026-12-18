import assert from 'node:assert/strict';
import test from 'node:test';
import {
  affectedVisits,
  indexSchedule,
  localDay,
  monthGrid,
  overlappingBlocks,
  periodsOf,
  shiftDay,
  validatePeriod,
} from '../reservations/closureSchedule.js';

test('calendar arithmetic crosses leap days, DST and year boundaries without rolling invalid input', () => {
  assert.equal(shiftDay('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftDay('2026-03-29', 1), '2026-03-30');
  assert.equal(shiftDay('2026-10-26', -1), '2026-10-25');
  assert.equal(shiftDay('2027-01-01', -1), '2026-12-31');
  for (const date of ['', '2026-2-2', '2026-02-29', '2027-13-01', '9999-12-31']) {
    assert.equal(shiftDay(date, 1), '');
  }
});

test('the restaurant day uses the requested zone and its seasonal offset', () => {
  const midnight = new Date('2026-12-31T22:00:00Z');
  assert.equal(localDay('Europe/Sofia', midnight), '2027-01-01');
  assert.equal(localDay('America/New_York', midnight), '2026-12-31');
  assert.equal(localDay('Europe/Sofia', new Date('2026-03-29T21:00:00Z')), '2026-03-30');
  assert.equal(localDay('Europe/Sofia', new Date('2026-10-25T21:00:00Z')), '2026-10-25');
});

test('five or six Monday to Sunday weeks cover the month even for a four-week February', () => {
  for (const [month, length, first, last] of [
    ['2021-02-15', 35, '2021-02-01', '2021-03-07'],
    ['2028-02-29', 35, '2028-01-31', '2028-03-05'],
    ['2026-03-29', 42, '2026-02-23', '2026-04-05'],
    ['2026-12-01', 35, '2026-11-30', '2027-01-03'],
  ]) {
    const grid = monthGrid(month);
    assert.equal(grid.length, length);
    assert.equal(grid.at(-1), last);
    assert.ok(grid.every((day, i) => day === shiftDay(first, i)));
  }
  assert.deepEqual(monthGrid(''), []);
});

const holiday = { startDate: '2026-12-31', endDate: '2027-01-01', message: 'Нова година' };
const single = (date) => ({ startDate: date, endDate: date, message: 'Почивен ден' });

test('disabled settings retain the API order for editing and omit server-only fields and empty defaults', () => {
  const extra = single('2026-12-25');
  const closure = { ...holiday, enabled: false, reopenDate: '2027-01-02', additionalPeriods: [extra] };
  assert.deepEqual(periodsOf(closure), [holiday, extra]);
  assert.notEqual(periodsOf(closure)[1], extra);
  assert.deepEqual(periodsOf(holiday), [holiday]);
  assert.deepEqual(periodsOf(single('0001-01-01')), []);
  assert.deepEqual(periodsOf(null), []);
});

test('duration, message and separation match server rules, including a full open day between periods', () => {
  for (const day of ['0001-01-01', '9999-12-31', '2026-02-29', '']) {
    assert.equal(validatePeriod(single(day)), 'date');
  }
  assert.equal(validatePeriod({ ...holiday, endDate: '2026-12-30' }), 'order');
  assert.equal(validatePeriod({ ...holiday, message: ' \n ' }), 'message');
  assert.equal(validatePeriod(holiday, [single('2026-12-30'), single('2027-01-01')]), 'overlap');
  for (const date of [holiday.startDate, holiday.endDate]) assert.equal(validatePeriod(single(date), [holiday]), 'overlap');
  for (const date of ['2026-12-30', '2027-01-02']) assert.equal(validatePeriod(single(date), [holiday]), 'adjacent');
  for (const date of ['2026-12-29', '2027-01-03']) assert.equal(validatePeriod(single(date), [holiday]), '');
});

const day = holiday.startDate;
const visit = (id, fields = {}) => ({
  id,
  reservedDate: day,
  status: 'Approved',
  area: 'garden',
  tableIds: ['T1'],
  reservedTime: '17:00',
  ...fields,
});
const block = (id, reservedTime, fields) => visit(id, { isHallBlock: true, reservedTime, ...fields });

test('the index distinguishes active visits from approved current and legacy hall blocks', () => {
  const active = [visit(1, { isArrived: true }), visit(2, { status: 'Pending' }), visit(3, { isWalkIn: true })];
  const blocks = [block(4, '17:00'), visit(5, { createdByAdmin: true, phone: 'admin', guestName: 'Admin block' })];
  const inactive = [
    { isNoShow: true },
    { isDeleted: true },
    { hasCompletedVisit: true },
    { isReleased: true },
    { isPublicHold: true },
    { status: 'Cancelled' },
    { status: 'Released' },
    { status: 'AwaitingEmailConfirmation' },
    { isHallBlock: true, status: 'Released' },
    { isHallBlock: true, status: 'Pending' },
  ].map((fields, i) => visit(i + 10, fields));
  const { visits, blocks: indexed } = indexSchedule([...active, ...blocks, ...inactive, active[0], blocks[1]]);
  assert.deepEqual(visits, new Map([[day, active]]));
  assert.deepEqual(indexed, new Map([[day, blocks]]));
});

test('date bounds are inclusive, seasonal closures are open-ended and explicit tables follow moved guests', () => {
  const garden = visit(1, { reservedDate: day + 'T00:00:00', tableIds: ['T2', 'T3'] });
  const indoor = visit(2, { reservedDate: holiday.endDate, area: 'indoor' });
  const later = visit(3, { reservedDate: '2027-01-02' });
  const index = indexSchedule([visit(0, { reservedDate: '2026-12-30' }), garden, indoor, later]);
  for (const area of ['', 'all']) assert.deepEqual(affectedVisits(index, { ...holiday, area }), [garden, indoor]);
  assert.deepEqual(affectedVisits(index, { startDate: day, area: 'garden' }), [garden, later]);
  const selected = affectedVisits(index, { ...holiday, area: 'indoor', tableIds: [' t2 ', 'T3'] });
  assert.deepEqual(selected, [garden]);
  assert.equal(selected[0], garden);
});

test('affected bookings use the exact start minute, including overnight hours on the service date', () => {
  const times = ['16:59', '17:00', '18:30', '19:01', '23:15', '00:30', '00:31'];
  const rows = times.map((reservedTime, i) => visit(i, { reservedTime }));
  const index = indexSchedule(rows);
  const affected = (startTime, endTime) => affectedVisits(index, { ...single(day), startTime, endTime });
  assert.deepEqual(affected('17:00', '18:30'), [rows[1], rows[2]]);
  assert.deepEqual(affected('23:00', '00:30'), [rows[4], rows[5]]);
});

test('block overlap requires shared tables and date, handles containment, endpoints and overnight ranges', () => {
  const rows = [block(1, '17:15 - 19:45'), block(2, '21:00, 22:30 - 01:00'), block(3, '18:00')];
  const index = indexSchedule([
    ...rows,
    block(4, '18:00', { tableIds: ['T2'] }),
    block(5, '18:00', { reservedDate: holiday.endDate }),
  ]);
  const overlaps = (startTime, endTime) =>
    overlappingBlocks(index, { reservedDate: day, tableIds: ['t1'], startTime, endTime });
  assert.deepEqual(overlaps('17:30', '18:00'), [rows[0], rows[2]]);
  assert.deepEqual(overlaps('16:00', '20:00'), [rows[0], rows[2]]);
  assert.deepEqual(overlaps('19:45', '20:00'), [rows[0]]);
  assert.deepEqual(overlaps('19:46', '20:59'), []);
  assert.deepEqual(overlaps('22:00', '22:30'), [rows[1]]);
  assert.deepEqual(overlaps('00:45', '02:00'), [rows[1]]);
  assert.deepEqual(overlaps('20:30', '02:00'), [rows[1]]);
});
