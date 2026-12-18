export function euros(minor, language) {
  const amount = (minor / 100).toFixed(2);
  return (language === 'en' ? amount : amount.replace('.', ',')) + ' €';
}

export function asCents(input) {
  const match = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(String(input ?? '').trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return cents >= 1 && cents <= 100000 ? cents : null;
}

// Unit prices are keyed by the photo line, never by its position in a filtered view.
// One rounding operation on the combined subtotal, using the original order's rate.
export function quote(order, prices) {
  if (!order.needsPricing) return order;
  let subtotalMinor = 0;
  const lunchPrices = [];
  for (const item of order.items) {
    const priceMinor = item.priceMinor ?? asCents(prices[item.key]);
    if (priceMinor == null) return null;
    if (item.priceMinor == null) lunchPrices.push({ key: item.key, priceMinor });
    subtotalMinor += priceMinor * item.quantity;
  }
  const discountMinor = Math.floor((subtotalMinor * order.discountPercent + 50) / 100);
  return { subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor, lunchPrices };
}

export function dayOffset(date, offset) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

export function clock(timeZone, settings, updated, instant) {
  if (settings?.today && settings.now) {
    const elapsed = Math.max(0, instant - updated);
    const date = new Date(Date.parse(settings.today + 'T' + settings.now + 'Z') + elapsed);
    if (Number.isFinite(date.getTime())) return date.toISOString().slice(0, 16);
  }
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const local = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return `${local.year}-${local.month}-${local.day}T${local.hour}:${local.minute}`;
}
