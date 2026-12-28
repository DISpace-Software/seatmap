import { sofiaDate } from '../customers/customerActivity.js';

const dayMs = 86400000;
export function periodBounds(key, today, from, to) {
  if (key === 'all') return ['', ''];
  if (key === 'range') return [from, to];
  if (/^\d{4}-\d{2}$/.test(key)) {
    const end = new Date(key + '-01T00:00:00Z');
    end.setUTCMonth(end.getUTCMonth()+1, 0);
    return [key + '-01', end.toISOString().slice(0,10)];
  }
  const days = { today: 1, week: 7, month: 30, year: 365 }[key] || 1;
  return [new Date(Date.parse(today + 'T00:00:00Z') - (days - 1) * dayMs).toISOString().slice(0, 10), today];
}

export function inPeriod(date, [from, to]) {
  return !!date && (!from || date >= from) && (!to || date <= to);
}

export function serviceDate(order, dates) {
  return dates.get(order.reservationId) || order.reservation?.reservedDate?.slice(0, 10) || sofiaDate(order.createdAtUtc);
}

export function isParty(row) {
  return row.guestCount > 0 && !row.isDeleted && !row.isHallBlock &&
    !(row.createdByAdmin && (row.phone === 'admin' || row.guestName === 'Admin block'));
}

export function averageFeedback(rows) {
  const values = rows.map(row => [row.atmosphereRating, row.foodRating, row.serviceRating,
    row.onlineReservationRating, row.softwareRating].map(Number).filter(n => n > 0 && Number.isFinite(n)))
    .filter(group => group.length).map(group => group.reduce((a,b) => a+b, 0) / group.length);
  return values.length ? (values.reduce((a,b) => a+b, 0) / values.length).toFixed(1) : '—';
}

export function reportData(reservations, orders, bounds) {
  const bookingCounts = () => ({total:0, bookings:0, guests:0, attended:0, cancelled:0, noShows:0});
  const channels = Object.fromEntries(['guest','staff','waitlist','unknown'].map(key=>[key,bookingCounts()]));
  const totals = bookingCounts();
  const monthly = new Map();
  const sources = Object.fromEntries(['guest','staff','waitlist','walkIn','unknown'].map(key => [key, { key, parties: 0, guests: 0 }]));
  const weekdays = Array(7).fill(0);
  const dates = new Map();
  const result = { channels, totals, monthly, guests: 0, parties: 0, visits: 0, noShows: 0, cancelled: 0, unmarked: 0,
    paid: 0, paidCount: 0, closed: 0, closedCount: 0, open: 0, openCount: 0, mismatches: 0, discrepancies: [], weekdays, sources };
  for (const row of reservations) {
    dates.set(row.id, row.reservedDate);
    if (!isParty(row) || !inPeriod(row.reservedDate, bounds)) continue;
    if (!row.isWalkIn) {
      const channel = Object.hasOwn(channels,row.bookingOrigin) ? channels[row.bookingOrigin] : channels.unknown;
      const month = row.reservedDate.slice(0,7);
      if (!monthly.has(month)) monthly.set(month,bookingCounts());
      for (const counts of [totals,channel,monthly.get(month)]) {
        counts.total++;
        if (row.isNoShow) counts.noShows++;
        else if (row.status==='Cancelled') counts.cancelled++;
        else {
          counts.bookings++;
          counts.guests += Number(row.guestCount);
          if (row.isArrived || row.hasCompletedVisit) counts.attended++;
        }
      }
    }
    if (row.isNoShow) { if (!row.isWalkIn) result.noShows++; continue; }
    if (row.status === 'Cancelled') { if (!row.isWalkIn) result.cancelled++; continue; }
    if (!row.isArrived && !row.hasCompletedVisit) { result.unmarked++; continue; }
    const source = sources[row.isWalkIn ? 'walkIn' : row.bookingOrigin] || sources.unknown;
    const guests = Number(row.guestCount);
    source.parties++;
    source.guests += guests;
    result.parties++;
    result.guests += guests;
    if (!row.isWalkIn) result.visits++;
    const index = (new Date(row.reservedDate + 'T00:00:00Z').getUTCDay() + 6) % 7;
    weekdays[index] += guests;
  }
  const known = result.visits + result.noShows;
  result.attendance = known ? Math.round(10000 * result.visits / known)/100 : null;

  const waiters = new Map(), products = new Map();
  for (const order of orders) {
    if (order.status === 'Cancelled' || !inPeriod(serviceDate(order, dates), bounds)) continue;
    const items = (order.items || []).filter(item => item.status !== 'Cancelled' && !['BillRequest','WaiterCall'].includes(item.kind));
    if (order.items?.length && !items.length) continue;
    const cents = Math.round(order.totalPrice * 100);
    if (order.status !== 'Paid') {
      const bucket = order.status === 'Completed' || order.inventoryConsumedAtUtc ? 'closed' : 'open';
      result[bucket] += cents;
      result[bucket + 'Count']++;
      continue;
    }
    result.paid += cents;
    result.paidCount++;
    const key = order.assignedWaiterId ?? null;
    const waiter = waiters.get(key) || { key, name: order.assignedWaiterName, count: 0, cents: 0, tables: new Set() };
    waiter.count++;
    waiter.cents += cents;
    for (const table of String(order.tableLabel || '').split(',')) if (table.trim() && table.trim() !== '—') waiter.tables.add(table.trim());
    waiters.set(key, waiter);
    let sum = 0;
    for (const item of items) {
      const id = item.menuItemId ?? JSON.stringify([item.name,item.kind]);
      const product = products.get(id) || { key: id, name: item.name, count: 0, cents: 0 };
      const amount = Math.round(item.unitPrice * 100) * item.quantity;
      product.count += item.quantity;
      product.cents += amount;
      sum += amount;
      products.set(id, product);
    }
    if (sum !== cents) {
      result.mismatches++;
      result.discrepancies.push({ id:order.id, table:order.tableLabel, billed:cents, lines:sum });
    }
  }
  result.waiters = [...waiters.values()].sort((a,b) => b.cents-a.cents);
  result.products = [...products.values()].sort((a,b) => b.count-a.count || b.cents-a.cents);
  return result;
}

// Compare consecutive windows of equal length, including both endpoints.
export function previousBounds([start,end]) {
  if (!start || !end || start > end) return null;
  const first = Date.parse(start + 'T00:00:00Z');
  const last = Date.parse(end + 'T00:00:00Z');
  const prior = first - (last - first + dayMs);
  if (!Number.isFinite(prior) || prior < Date.parse('0001-01-01')) return null;
  return [prior, first-dayMs].map(time => new Date(time).toISOString().slice(0,10));
}

export function portionLimit(items, lines) {
  const stock = new Map(items.map(item => [String(item.id ?? item.Id),item]));
  const needed = new Map();
  for (const line of lines) {
    const id = String(line.inventoryItemId);
    const quantity = Math.round(Number(line.quantity)*1000);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;
    needed.set(id,(needed.get(id) || 0) + quantity);
  }
  let limit = null;
  for (const [id,quantity] of needed) {
    const item = stock.get(id);
    if (!item || (item.isActive ?? item.IsActive) === false) return null;
    const available = Math.round(Number(item.currentQuantity ?? item.CurrentQuantity)*1000);
    if (!Number.isSafeInteger(available)) return null;
    const portions = Math.max(0,Math.floor(available / quantity));
    if (!limit || portions < limit.portions) limit = { portions, name:item.name ?? item.Name };
  }
  return limit;
}
