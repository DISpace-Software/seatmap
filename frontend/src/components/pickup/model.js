export const count = lines => lines.reduce((total, line) => total + line.quantity, 0);
export const terminal = status => status === "completed" || status === "declined";
const isLunch = line => line.key.startsWith("lunch:");

export function totals(lines, discountPercent) {
  const subtotalMinor = lines.reduce((sum, item) => sum + (item.priceMinor ?? 0) * item.quantity, 0);
  const discountMinor = Math.floor((subtotalMinor * discountPercent + 50) / 100);
  return { subtotalMinor, discountMinor, totalMinor: subtotalMinor - discountMinor, discountPercent,
    hasLunch: lines.some(isLunch), needsPricing: lines.some(item => item.priceMinor === null) };
}

export function lunchTimes(data) {
  return data?.lunch?.revision ? data.slots.filter(t => t >= data.lunchStart && t < data.lunchEnd) : [];
}

export function changed(line, data) {
  if (!data?.pickupEnabled || line.date !== data.date) return true;
  if (isLunch(line)) {
    if (!data.lunch || line.revision !== data.lunch.revision) return true;
    if (line.priceMinor === null) return !data.lunch.photoOnly;
    return !data.lunch.dishes.some(item => line.key === "lunch:" + item.id &&
      line.priceMinor === item.priceMinor && line.name === item.name);
  }
  return !data.menu.some(item => line.key === "menu:" + item.id && line.priceMinor === item.priceMinor);
}

export function contactProblem(guest, data) {
  const name = guest.guestName.trim();
  const phone = guest.phone.trim();
  const email = guest.email?.trim() || "";
  if (name.length < 2 || name.length > 80) return "invalidName";
  if (!/^\+?[\d\s().-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ""))) return "invalidPhone";
  if (email && data.emailConfirmationEnabled !== true) return "emailUnavailable";
  if (email) {
    const [user, domain] = email.split("@");
    if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email) ||
        user.length > 64 || user.startsWith(".") || user.endsWith(".") || user.includes("..") ||
        !domain.includes(".") || domain.split(".").some(part => !part || part.length > 63 ||
          part.startsWith("-") || part.endsWith("-"))) return "invalidEmail";
  }
  return "";
}

export function requestBody(lines, data, time, guest, language) {
  const lunchItems = lines.filter(line => line.priceMinor === null).map(({ name, quantity }) => ({ name, quantity }));
  const email = guest.email?.trim();
  return {
    requestId: crypto.randomUUID(),
    guestName: guest.guestName.trim(), phone: guest.phone.trim().replace(/[^\S ]/g, ""), note: guest.note.trim(), date: data.date, time,
    ...(email && data.emailConfirmationEnabled === true ? { email, language } : {}),
    items: lines.filter(line => line.priceMinor !== null).map(({ key, quantity, priceMinor }) => ({ key, quantity, priceMinor })),
    lunchItems, lunchRevision: lines.some(isLunch) ? data.lunch.revision : "",
    discountPercent: data.discountPercent, totalMinor: totals(lines, data.discountPercent).totalMinor,
  };
}

export async function fetchOrder(endpoint, { body, order, signal }) {
  const url = endpoint + "/orders" + (order ? "/" + encodeURIComponent(order.id ?? "current") : "");
  const response = await fetch(url, {
    method: body ? "POST" : "GET", signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: body ? { "Content-Type": "application/json" } : { "X-Pickup-Token": order.token },
    body: body && JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error("Order failed");
    error.code = result?.code;
    error.status = response.status;
    throw error;
  }
  if (!result?.id || (order?.id && result.id !== order.id) || !Array.isArray(result.items) ||
      !["pending", "accepted", "ready", "completed", "declined"].includes(result.status) ||
      !Number.isSafeInteger(result.totalMinor) || !Number.isSafeInteger(result.discountMinor) ||
      !Number.isSafeInteger(result.subtotalMinor)) throw new Error("Missing order receipt");
  return result;
}

// App handoff is an untrusted selection, never an order or a price quote.
export function lunchSelection(fragment, tenant, data) {
  const parts = fragment.split("/");
  if (parts.length !== 5 || parts[0] !== "#seatmap-lunch" || parts[1] !== tenant ||
      !data?.lunch || data.date !== parts[2] || data.lunch.revision !== parts[3] ||
      !data.pickupEnabled || !lunchTimes(data).length) return null;
  if (!parts[4]) return [];
  const entries = parts[4].split(",");
  if (entries.length > 40) return null;
  const lines = [];
  for (const entry of entries) {
    if (!/^[1-9]\d?x([1-9]|1\d|20)x[1-9]\d{0,6}$/.test(entry)) return null;
    const [id,quantity,price] = entry.split("x").map(Number);
    const dish = data.lunch.dishes.find(row => row.id === id);
    const key = "lunch:" + id;
    if (!dish || price !== dish.priceMinor || lines.some(line => line.key === key)) return null;
    lines.push({key, quantity, name:dish.name, priceMinor:dish.priceMinor, date:data.date, revision:data.lunch.revision});
  }
  return lines;
}
