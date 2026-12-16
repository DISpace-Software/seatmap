import { validWineVolume } from '../../../domain/sommelier.js';

export const dishKeys = ['body', 'acidity', 'sweetness', 'fat', 'heat', 'umami'];
export const wineKeys = ['body', 'acidity', 'sweetness', 'tannin'];
export const styles = ['white', 'red', 'rose', 'sparkling', 'dessert'];

export function itemName(item, language) {
  const name = language === 'en' ? item.nameEn : language === 'ru' ? item.nameRu : item.nameBg;
  return name?.trim() ? name : item.nameBg || '#' + item.id;
}

// This is only a browsing shortcut. A category, a grape or a name is never a verified mapping.
function wineCandidate(item) {
  const words = [item.nameBg, item.nameEn, item.nameRu, item.descriptionBg, item.descriptionEn, item.descriptionRu]
    .join(' ').toLowerCase().split(/[^\p{L}]+/u);
  const has = (...terms) => terms.some(term => words.includes(term));
  const mixed = has('сангрия', 'sangria', 'sangría', 'cocktail', 'коктейл', 'коктейль', 'шприц', 'spritz', 'мимоза', 'mimosa', 'глинтвейн');
  const category = item.category?.toLowerCase().replace(/[-_]+/g, ' ');
  const section = /^(?:(?:red |white |ros[eé] |sparkling |dessert |house )?wines?|wine (?:sangria|list|by the glass)|вино|вина|вино и сангрия|винена листа|винная карта)$/.test(category);
  const generic = ['bar', 'alcohol', 'drinks', 'other', 'main'].includes(category);
  const bar = item.department === 'Bar' && !mixed && !has('сос', 'соус', 'sauce', 'ризото', 'risotto');
  const multiple = [has('бяло', 'белое', 'white'), has('червено', 'красное', 'red'), has('розе', 'rose', 'rosé', 'розовое')].filter(Boolean).length > 1;
  return {
    suggested: bar && (section || (generic && has('вино', 'wine', 'vino'))),
    eligible: bar && (section || generic) && !multiple,
    multiple,
  };
}

export function indexMenu(menu, config, language) {
  const profiles = new Map(config.profiles.map(p => [p.menuItemId, p]));
  const wines = new Map(config.wines.map(w => [w.id, w]));
  return menu.map(item => {
    const profile = profiles.get(item.id);
    const candidate = wineCandidate(item);
    const kind = profile?.kind || (candidate.suggested ? 'wine' : item.department === 'Kitchen' ? 'dish' : 'other');
    const wine = wines.get(profile?.wineId);
    const validPrice = item.price > 0 && item.price <= 10000 && Number(Number(item.price).toFixed(2)) === item.price;
    const hasVolume = validWineVolume(item.weight);
    const sellable = item.isActive && validPrice;
    const linked = Boolean(config.platformAvailable && candidate.eligible && kind === 'wine' && wine?.verified && profile?.verified);
    const status = kind === 'wine' && !hasVolume ? 'noVolume' : !validPrice ? 'noPrice' : !item.isActive ? 'inactive'
      : kind === 'wine' && !candidate.eligible ? candidate.multiple ? 'split' : 'wrongSection'
      : kind === 'dish' && item.department !== 'Kitchen' ? 'wrongSection' : !profile ? 'unmapped'
      : !profile.verified ? 'draft' : kind === 'dish' ? 'verified' : !linked ? 'unlinked'
        : profile.available ? 'stocked' : 'out';
    return {
      id: item.id, name: itemName(item, language), kind, profile, item, wine, linked, status, validPrice, hasVolume, sellable, candidate,
      search: [item.id, item.nameBg, item.nameEn, item.nameRu, item.category, wine?.name, item.weight].join(' ').toLowerCase(),
    };
  });
}

export function stepsFor(rows, config) {
  return [
    { id: 'wine', done: rows.some(r => r.kind === 'wine' && r.validPrice && r.hasVolume && r.candidate.eligible) },
    { id: 'catalogue', done: config.platformAvailable && config.wines.some(w => w.verified) },
    { id: 'stock', done: rows.some(r => r.status === 'stocked') },
    { id: 'dish', done: rows.some(r => r.status === 'verified') },
  ];
}

const emptyProfile = { kind: 'dish', wineId: null, serving: 'bottle', verified: false, available: false, notes: '' };
export function newProfile(row) {
  return row.profile || { ...emptyProfile, menuItemId: row.id, kind: row.kind === 'wine' ? 'wine' : 'dish' };
}

export function newWine() {
  // Keep the same id for retries, including when a response was lost after a successful write.
  return { id: crypto.randomUUID(), name: '', source: '', style: '', alcohol: '', verified: false };
}

export function toPayload(draft, shared) {
  if (shared) return { ...draft, name: draft.name.trim(), source: draft.source.trim(), alcohol: Number(draft.alcohol) };
  if (draft.kind === 'wine') {
    return { ...draft, ...Object.fromEntries(dishKeys.map(k => [k, 0])) };
  }
  return { ...draft, wineId: null, available: false, serving: 'bottle' };
}

// The current endpoints do not supply ETags. Check both the edited record and any linked
// catalogue entry immediately before writing. Simultaneous PUTs still need server-side CAS.
export function checkFresh(before, latest, payload, shared) {
  const record = data => shared
    ? data.wines.find(w => w.id === payload.id)
    : data.profiles.find(p => p.menuItemId === payload.menuItemId);
  const mappedWine = data => data.wines.find(w => w.id === payload.wineId);
  if (shared && !latest.canEditCatalogue) return 'permission';
  if ((shared || payload.kind === 'wine') && !latest.platformAvailable) return 'offline';
  if (JSON.stringify(record(before)) !== JSON.stringify(record(latest))
    || (!shared && payload.kind === 'wine' && JSON.stringify(mappedWine(before)) !== JSON.stringify(mappedWine(latest)))) return 'conflict';
  return null;
}
