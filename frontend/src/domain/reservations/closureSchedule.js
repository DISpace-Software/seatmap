import { isWithinHallBlock } from './availability.js';
import { isHallBlock } from './hallBlockRules.js';

function validDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < '0001-01-01') return false;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso);
}

// Date-only ISO strings parse as UTC. Calendar steps never cross a local DST gap.
export function shiftDay(iso, days) {
  if (!validDay(iso) || !Number.isInteger(days)) return '';
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0, 10) : '';
}

export function monthGrid(iso) {
  if (!validDay(iso)) return [];
  const month = iso.slice(0, 7);
  const first = month + '-01';
  const monday = shiftDay(first, -((new Date(first).getUTCDay() + 6) % 7));
  const length = shiftDay(monday, 35).startsWith(month) ? 42 : 35;
  return Array.from({ length }, (_, i) => shiftDay(monday, i));
}

export function localDay(timeZone = 'Europe/Sofia', now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const { year, month, day } = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

export function periodsOf(closure) {
  const extra = Array.isArray(closure?.additionalPeriods) ? closure.additionalPeriods : [];
  return [closure, ...extra]
    .filter((p) => p?.startDate && p.startDate !== '0001-01-01' && p.endDate)
    .map(({ startDate, endDate, message }) => ({ startDate, endDate, message: message ?? '' }));
}

export function validatePeriod({ startDate, endDate, message }, otherPeriods = []) {
  if (!validDay(startDate) || !validDay(endDate) || startDate === '0001-01-01' || endDate === '9999-12-31') return 'date';
  if (endDate < startDate) return 'order';
  if (otherPeriods.some((p) => p.startDate <= endDate && startDate <= p.endDate)) return 'overlap';
  const before = shiftDay(startDate, -1);
  const after = shiftDay(endDate, 1);
  if (otherPeriods.some((p) => p.endDate === before || p.startDate === after)) return 'adjacent';
  return message?.trim() ? '' : 'message';
}

export function indexSchedule(reservations) {
  const visits = new Map();
  const blocks = new Map();
  const seen = new Set();
  for (const row of reservations) {
    if (
      row.isDeleted ||
      row.isNoShow ||
      row.hasCompletedVisit ||
      row.isReleased ||
      row.isPublicHold ||
      !['Pending', 'Approved'].includes(row.status) ||
      seen.has(row.id)
    )
      continue;
    const block = isHallBlock(row);
    if (block && row.status !== 'Approved') continue;
    const day = String(row.reservedDate).slice(0, 10);
    const target = block ? blocks : visits;
    if (!target.has(day)) {
      if (!validDay(day)) continue;
      target.set(day, []);
    }
    target.get(day).push(row);
    if (row.id != null) seen.add(row.id);
  }
  return { visits, blocks };
}

function matchesTables(tableIds, area) {
  if (!tableIds?.length) return (row) => !area || area === 'all' || row.area === area;
  const key = (id) => String(id).trim().toUpperCase();
  const tables = new Set(tableIds.map(key));
  return (row) => row.tableIds?.some((id) => tables.has(key(id)));
}

export function affectedVisits(index, { startDate, endDate, area, tableIds, startTime, endTime }) {
  if (!startDate) return [];
  const matches = matchesTables(tableIds, area);
  const hours = (startTime || endTime) && `${startTime || '00:00'} - ${endTime || '23:59'}`;
  const result = [];
  for (const [day, rows] of index.visits) {
    if (day < startDate || (endDate && day > endDate)) continue;
    for (const row of rows) {
      if (matches(row) && (!hours || isWithinHallBlock(hours, row.reservedTime))) result.push(row);
    }
  }
  return result;
}

export function overlappingBlocks(index, { reservedDate, tableIds, startTime, endTime }) {
  if (!startTime || !endTime || !tableIds?.length) return [];
  const matches = matchesTables(tableIds);
  const hours = `${startTime} - ${endTime}`;
  // Two inclusive clock intervals overlap if either contains the other's start,
  // including ranges wrapping past midnight on the same service date.
  return (index.blocks.get(reservedDate) ?? []).filter(
    (row) =>
      matches(row) &&
      row.reservedTime &&
      (isWithinHallBlock(row.reservedTime, startTime) ||
        row.reservedTime.split(',').some((part) => isWithinHallBlock(hours, part.trim().split(' - ')[0])))
  );
}
