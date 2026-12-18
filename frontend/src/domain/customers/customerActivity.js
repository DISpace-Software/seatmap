const localDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit",
});

export function sofiaDate(utc) {
  if (!utc) return "";
  const value = typeof utc === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+$/.test(utc) ? utc + "Z" : utc;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? localDay.format(date) : "";
}

export function selectCustomerPeriod(customers, mode, period, today) {
  const days = { today: 1, week: 7, month: 30 }[period];
  const start = days && new Date(Date.parse(today + "T00:00:00Z") - (days - 1) * 86400000).toISOString().slice(0, 10);
  const includes = date => !!date && (!start || (date >= start && date <= today));
  const result = [];
  for (const customer of customers) {
    if (mode === "birthdays" && !customer.birthDate) continue;
    const rows = start ? customer.reservations.filter(row => includes(row.reservedDate)) : customer.reservations;
    // The online filter identifies guests, keeping their full activity in the selected window.
    if (mode === "website" && !rows.some(row => row.bookingOrigin === "guest")) continue;
    const isNew = includes(customer.firstReservation);
    if (start && !rows.length && !(customer.isManualProfile && isNew)) continue;
    const periodCount = start ? rows.filter(row => row.outcome === "visit").length : customer.visits;
    result.push({ ...customer, isNew, periodCount, periodReservations: rows });
  }
  return result;
}

export function customerSummary(customers) {
  const totals = { visits: 0, noShow: 0, guestCancelled: 0, adminCancelled: 0, deleted: 0, added: 0 };
  for (const customer of customers) {
    totals.visits += customer.periodCount;
    if (customer.isNew) totals.added++;
    for (const row of customer.periodReservations) {
      switch (row.outcome) {
        case "noShow": case "guestCancelled": case "adminCancelled": case "deleted": totals[row.outcome]++; break;
      }
    }
  }
  const known = totals.visits + totals.noShow;
  return { ...totals, attendanceRate: known ? Math.round(100 * totals.visits / known) : null };
}

export function newGuestAlerts(previousIds, rows, today) {
  if (!previousIds) return [];
  return rows.filter(row => !previousIds.has(row.id) && row.frequentNoShow && row.bookingOrigin === "guest" &&
    !row.isHallBlock && !row.isWalkIn && !row.isNoShow && !row.isArrived && !row.hasCompletedVisit &&
    !row.isDeleted && row.reservedDate >= today && ["Approved", "Pending"].includes(row.status)).map(row => row.id);
}
