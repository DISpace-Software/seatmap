const present = value => typeof value === "string" && value.trim().length > 0;
const positive = value => Number.isSafeInteger(value) && value > 0;

export function validWineVolume(weight) {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(?:ml|мл|l|л|cl|сл)\.?\s*$/iu.exec(weight || "");
  const value = Number(match?.[1].replace(",", "."));
  return Number.isFinite(value) && value > 0;
}

// A static menu slug must never become a restaurant's numeric menu ID.
export function readSelection(data) {
  const valid = row => positive(row?.menuItemId) && present(row.name);
  if (!Array.isArray(data?.wines) || !Array.isArray(data.dishes)) return null;
  const wines = new Map(data.wines.filter(w => valid(w) && validWineVolume(w.volume) && positive(w.priceMinor) && w.currency === "EUR")
    .map(w => [w.menuItemId, w]));
  const dishes = new Map(data.dishes.filter(d => valid(d) && !wines.has(d.menuItemId))
    .map(d => [d.menuItemId, d]));
  return wines.size && dishes.size ? { wines, dishes } : null;
}

export function matchesList(row, wines) {
  const wine = wines.get(row?.menuItemId);
  return Boolean(wine && validWineVolume(wine.volume) && row.currency === "EUR" && row.name === wine.name &&
    row.priceMinor === wine.priceMinor && row.volume === wine.volume);
}

export function pairedWines(response, wines, { maxPriceMinor, serving } = {}) {
  const estimated = response?.status === "consultation";
  const rows = estimated ? response.suggestedPairings : response?.status === "ok" ? response.recommendations : null;
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  return rows.filter(row => {
    if (!matchesList(row, wines) || seen.has(row.menuItemId) ||
        !present(row.why) || (estimated ? row.estimated !== true : row.estimated === true) ||
        (maxPriceMinor && row.priceMinor > maxPriceMinor) || (serving && serving !== row.serving)) return false;
    seen.add(row.menuItemId);
    return true;
  }).slice(0, 3);
}

export function budgetInCents(text) {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= 10000000 ? cents : NaN;
}
