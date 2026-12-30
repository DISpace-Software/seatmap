import { lunchSelection } from "./model";
import { useEffect, useRef, useState } from "react";

const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const validDish = row => Number.isSafeInteger(row?.id) && row.id > 0 &&
  typeof row.name === "string" && row.name.trim() &&
  Number.isSafeInteger(row.priceMinor) && row.priceMinor > 0;

function readLunch(lunch, photo) {
  const rows = lunch.dishes;
  const photoOnly = rows == null || (Array.isArray(rows) && rows.length === 0);
  // An unreviewed list or an ambiguous price must never become a guest quote
  // or silently switch to a free-text order for a different version.
  const reviewed = lunch.reviewed === true && Array.isArray(rows) && rows.length > 0 && rows.length <= 80 &&
    rows.every(row => validDish(row) && row.id <= 80 && row.priceMinor <= 1000000 &&
      row.name.trim().length >= 2 && row.name.length <= 150 &&
      typeof row.description === "string" && row.description.length <= 400 &&
      typeof row.category === "string" && row.category.length <= 80 &&
      (row.weightGrams == null || (Number.isSafeInteger(row.weightGrams) && row.weightGrams > 0 && row.weightGrams <= 9999))) &&
    new Set(rows.map(row => row.id)).size === rows.length;
  return { ...lunch, photo, photoOnly, dishes: reviewed ? rows : [] };
}

// The server owns local opening times. Never use the visitor's time zone to
// decide whether an old photo or a pickup slot is still available.
function readCatalog(data, full, savedLunch) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data?.date) || !Number.isFinite(Date.parse(data.date)) || !time.test(data.now) ||
      typeof data.pickupEnabled !== "boolean" || !Array.isArray(data.slots) ||
      !Number.isInteger(data.discountPercent) || data.discountPercent < 0 || data.discountPercent > 50) {
    throw new Error("Invalid pickup schedule");
  }
  const enabled = data.pickupEnabled;
  const slots = enabled ? data.slots.filter(slot => time.test(slot) && slot >= data.now &&
    slot >= data.pickupStart && slot < data.pickupEnd) : [];
  const photo = data.lunch?.photo === "" && savedLunch?.date === data.date &&
    savedLunch.revision === data.lunch.revision ? savedLunch.photo : data.lunch?.photo;
  const lunch = data.lunch?.published && data.lunch.date === data.date &&
    typeof data.lunch.revision === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(data.lunch.revision) &&
    time.test(data.lunchStart) && time.test(data.lunchEnd) && data.now >= data.lunchStart && data.now < data.lunchEnd &&
    typeof photo === "string" && photo.length < 1500000 && photo.startsWith("data:image/jpeg;base64,") ?
      readLunch(data.lunch, photo) : null;
  const menu = full && enabled && Array.isArray(data.menu) ? data.menu.filter(validDish) : [];
  return { ...data, slots, lunch, menu, full };
}

function previousOrder(key) {
  try {
    const order = JSON.parse(sessionStorage.getItem(key));
    if (uuid.test(order?.token) && (order.id === null || uuid.test(order.id)) &&
        Date.now() - order.recorded < 36 * 3600000) return order;
  } catch { /* The open tab still works without storage. */ }
  return null;
}

export function usePickup({ api, tenant, language, phone, enabled = true }) {
  const endpoint = enabled && api ? api.replace(/\/$/, "") + "/api/v1/restaurants/" + encodeURIComponent(tenant) + "/pickup" : "";
  const storageKey = "seatmap.pickup." + tenant;
  const [order, setOrder] = useState(() => previousOrder(storageKey));
  const [handoff] = useState(() => typeof window !== 'undefined' && window.location.hash.startsWith('#seatmap-lunch/') ? window.location.hash.slice(0,1200) : '');
  const [selection, setSelection] = useState(undefined);
  useEffect(() => {
    if (handoff && window.location.hash.startsWith('#seatmap-lunch/')) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, [handoff]);
  const [invite] = useState(() => tenant === "casa-di-fratelli" && typeof window !== "undefined" &&
    /^#group\/(new|[a-f0-9-]{36})$/i.test(window.location.hash) ? window.location.hash.slice(7) : "");
  const [view, setView] = useState(invite ? "group" : null);
  const [seen, setSeen] = useState(Boolean(invite));
  const [response, setResponse] = useState(null);
  const cached = useRef(null);
  const [version, setVersion] = useState(0);
  const url = endpoint && endpoint + "?language=" + language;
  const full = Boolean((handoff && !seen) || (view && view !== "status"));

  useEffect(() => {
    if (cached.current?.url !== url) cached.current = null;
    if (!url) return;
    let controller, timer, expiry;
    function expire() {
      cached.current = null;
      setResponse(null);
    }
    async function read() {
      clearTimeout(timer);
      if (document.hidden) return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 12000);
      const start = Date.now();
      let next = 45000;
      try {
        const saved = cached.current?.url === url ? cached.current.lunch : null;
        const res = await fetch(url + (full ? "&catalog=true" : ""), {
          signal: request.signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
          headers: saved ? { "X-Lunch-Revision": saved.revision } : undefined,
        });
        if (!res.ok) throw new Error("Unavailable");
        const data = readCatalog(await res.json(), full, saved);
        if (controller !== request) return;
        const partialMinute = Date.parse(data.serverNowUtc) % 60000 || 0;
        const until = end => (end - minutes(data.now)) * 60000 - partialMinute;
        const limit = Math.min(until(1440), data.lunch ? until(minutes(data.lunchEnd)) : Infinity,
          data.slots.length ? until(minutes(data.pickupEnd)) : Infinity);
        const elapsed = Math.max(0, Date.now() - start);
        next = Math.max(1000, Math.min(300000, (Number(data.refreshInSeconds) || 60) * 1000, limit) - elapsed);
        clearTimeout(expiry);
        // Hide expired content even while a refresh is still in flight.
        if (elapsed < limit) {
          cached.current = data.lunch ? { url, lunch: data.lunch } : null;
          setResponse({ url, data });
          expiry = setTimeout(expire, limit - elapsed);
        } else expire();
      } catch {
        if (controller === request) {
          cached.current = null;
          setResponse({ url, error: true });
        }
      } finally {
        clearTimeout(timeout);
        if (controller === request) timer = setTimeout(read, next);
      }
    }
    function resume() {
      if (!document.hidden) read();
    }
    timer = setTimeout(read, 0);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    return () => {
      controller?.abort();
      controller = null;
      clearTimeout(timer);
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
    };
  }, [url, full, version]);

  if (handoff && !seen && response?.url === url && response.data?.full) {
    const lines = lunchSelection(handoff, tenant, response.data);
    setSeen(true);
    setSelection(order ? undefined : lines);
    setView(order ? 'status' : lines?.length ? 'cart' : 'lunch');
  }

  function remember(next) {
    // No names, phone numbers, order notes or menu choices in browser storage.
    const record = next ? { id: next.id, token: next.token, recorded: Date.now() } : null;
    setOrder(record);
    try {
      if (record) sessionStorage.setItem(storageKey, JSON.stringify(record));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Private browsing. */ }
  }

  const failedImport = Boolean(handoff && !seen && response?.url === url && response.error);
  return {
    tenant, language, phone, endpoint, order, remember, selection, invite,
    seen: seen || failedImport, view: failedImport ? "lunch" : view,
    catalog: response?.url === url ? response.data : null,
    error: response?.url === url && response.error,
    open(next) { setSeen(true); setView(next); },
    close() { setSeen(true); setView(null); },
    refresh() { setResponse(null); setVersion(value => value + 1); },
  };
}
