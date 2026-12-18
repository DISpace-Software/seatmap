export const maxDishes = 80;

// Keep typed decimals as text through intermediate edits ("6," is not yet a price).
export function lunchRow(item, key, language) {
  const price = item.priceMinor == null ? '' : (item.priceMinor / 100).toFixed(2);
  return {
    key, name: item.name ?? '', category: item.category ?? '', description: item.description ?? '',
    weight: String(item.weightGrams ?? ''), price: language === 'en' ? price : price.replace('.', ','),
    y: Number.isFinite(item.y) && item.y >= 0 && item.y <= 1 ? item.y : null,
    nameFlag: !!item.nameFlag, weightFlag: !!item.weightFlag, priceFlag: !!item.priceFlag,
  };
}

function priceMinor(value) {
  const parts = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!parts) return null;
  const amount = Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
  return amount > 0 && amount <= 1000000 ? amount : null;
}

const tidy = text => text.trim().replace(/\s+/gu, ' ');

export function lunchFields(row) {
  const weight = row.weight.trim();
  const name = tidy(row.name);
  return {
    name: name.length < 2 || name.length > 150,
    category: tidy(row.category).length > 80,
    description: tidy(row.description).length > 400,
    price: priceMinor(row.price) == null,
    weight: weight !== '' && (!/^\d{1,4}$/.test(weight) || Number(weight) < 1),
  };
}

// Never send OCR metadata, temporary row keys or original files to the server.
export function lunchDish(row, index) {
  return {
    id: index + 1, name: tidy(row.name), category: tidy(row.category), description: tidy(row.description),
    weightGrams: row.weight.trim() === '' ? null : Number(row.weight), priceMinor: priceMinor(row.price),
  };
}
