export const declineReasons = {
  guest: ['По желание на клиента','Guest request','По просьбе гостя'],
  unavailable: ['Изчерпано ястие','Item unavailable','Блюдо закончилось'],
  capacity: ['Натоварена кухня','Kitchen at capacity','Кухня перегружена'],
  duplicate: ['Дублирана поръчка','Duplicate order','Дубль заказа'],
  other: ['Друго','Other','Другое'],
};

export function matchesHistory(row, query) {
  const clean = value => String(value ?? '').toLowerCase().replace(/[\s()+#-]/g,'');
  const term = clean(query);
  return [row.number,row.guestName,row.phone,row.email].some(field => clean(field).includes(term));
}

export function pickupTotals(rows) {
  let total = 0, count = 0, declined = 0, duration = 0, timed = 0, unknown = 0;
  const dishes = new Map();
  for (const row of rows) {
    if (row.status === 'declined') declined++;
    if (row.status !== 'completed') continue;
    total += row.totalMinor;
    count++;
    const elapsed = Date.parse(row.readyAtUtc) - Date.parse(row.acceptedAtUtc);
    if (elapsed >= 0) { duration += elapsed; timed++; }
    for (const item of row.items) {
      if (!item.name) { unknown += item.quantity; continue; }
      const key = item.key.startsWith('lunch:') ? 'lunch:'+item.name.toLowerCase() : item.key;
      const dish = dishes.get(key) || { key, name:item.name, count:0 };
      dish.count += item.quantity;
      dishes.set(key,dish);
    }
  }
  return {total,count,declined,unknown,timed,minutes: timed ? Math.round(duration/timed/60000) : null,
    dishes:[...dishes.values()].sort((a,b)=>b.count-a.count)};
}
