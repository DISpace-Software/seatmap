// The primary period may be the next one rather than today's. The switch
// applies to the whole calendar, independently of the banner's isActive.
export function reopeningForDate(closure, date) {
  if (!closure?.enabled || !date) return null;
  const extra = Array.isArray(closure.additionalPeriods) ? closure.additionalPeriods : [];
  const periods = [closure, ...extra].filter(p => p?.startDate && p.endDate);
  let next = date;
  for (const period of periods.sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    if (next < period.startDate || next > period.endDate) continue;
    next = period.reopenDate || new Date(Date.parse(period.endDate) + 86400000).toISOString().slice(0, 10);
  }
  return next === date ? null : next;
}
