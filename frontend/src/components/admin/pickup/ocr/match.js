const normalized = name => name.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('bg');

// Edit distance with bounded work. Only the two cells either side of the
// diagonal can be part of a match within two edits.
function similar(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  let current = new Array(right.length + 1);
  for (let i = 1; i <= left.length; i++) {
    const start = Math.max(1, i - limit);
    const end = Math.min(right.length, i + limit);
    current[start - 1] = start === 1 ? i : limit + 1;
    let best = limit + 1;
    for (let j = start; j <= end; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1,
        previous[j - 1] + Number(left[i - 1] !== right[j - 1]));
      best = Math.min(best, current[j]);
    }
    if (best > limit) return false;
    current[end + 1] = limit + 1;
    [previous, current] = [current, previous];
  }
  return previous[right.length] <= limit;
}

// The caller supplies only the active restaurant's reviewed names. Never
// replace automatically or infer a new day's price, portion or description.
export function suggestName(name, names = []) {
  const value = normalized(name);
  if (value.length < 5 || value.length > 150) return '';
  const limit = value.length > 16 ? 2 : 1;
  let suggestion = '';
  for (const known of names) {
    const candidate = normalized(known);
    if (candidate === value) return '';
    if (!similar(value, candidate, limit)) continue;
    if (suggestion) return '';
    suggestion = known;
  }
  return suggestion;
}
