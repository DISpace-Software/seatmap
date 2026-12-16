import { isHallBlock } from '../reservations/hallBlockRules.js';

// The map already uses local calendar fields for wall-clock arithmetic.
// Project the restaurant clock onto those fields even when staff travel.
export function restaurantWallClock(instant, timeZone = 'Europe/Sofia') {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
  });
  const part = Object.fromEntries(format.formatToParts(instant).map(x => [x.type, Number(x.value)]));
  return new Date(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
}

export function adjacentDay(date, step) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + step);
  return day.toISOString().slice(0, 10);
}

// A seated or late party stays on the shift until staff close the visit.
// Include walk-ins in the timetable, but label them separately from bookings.
export function buildShiftSchedule(rows, date) {
  const byId = new Map();
  const byTable = new Map();
  for (const row of rows) {
    if (row.reservedDate !== date || row.isDeleted || row.isNoShow || row.hasCompletedVisit ||
        !['Pending', 'Approved'].includes(row.status) || isHallBlock(row) ||
        !row.tableIds?.length || byId.has(row.id)) continue;
    byId.set(row.id, row);
  }
  const visits = Array.from(byId.values()).sort((a, b) => a.reservedTime.localeCompare(b.reservedTime));
  for (const visit of visits) {
    for (const id of new Set(visit.tableIds)) {
      if (!byTable.has(id)) byTable.set(id, { visits: [], bookings: 0 });
      const entry = byTable.get(id);
      entry.visits.push(visit);
      if (!visit.isWalkIn) entry.bookings++;
    }
  }
  return { visits, byTable, byId };
}

export function searchVisits(visits, query) {
  const term = query.trim().toLowerCase();
  if (!term) return visits;
  const digits = /^[+\d ()-]+$/.test(term) ? term.replace(/\D/g, '') : '';
  return visits.filter(row =>
    row.guestName.toLowerCase().includes(term) ||
    row.tableIds.some(id => id.toLowerCase().includes(term)) ||
    row.reservedTime.includes(term) ||
    (digits.length >= 3 && String(row.phone || '').replace(/\D/g, '').includes(digits)));
}

export function sameTables(first, second) {
  const keys = list => new Set(list.map(id => id.trim().toUpperCase()));
  const a = keys(first);
  const b = keys(second);
  return a.size === b.size && [...a].every(id => b.has(id));
}

export function needsGuestMoveConfirmation(row, target) {
  return row.bookingOrigin === 'guest' && !row.isWalkIn && !row.createdByAdmin &&
    !isHallBlock(row) && target.tableIds.length > 0 &&
    (row.area !== target.area || !sameTables(row.tableIds, target.tableIds));
}
