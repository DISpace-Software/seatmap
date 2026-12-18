import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages";
import { changed, count, fetchOrder, lunchTimes, requestBody, terminal, totals } from "./model";
import { Cart, Catalog, Lunch, Receipt } from "./OrderViews";
import "./panel.css";

const emptyGuest = { guestName: "", phone: "", note: "" };

function useReceipt(order, watching, initial, recover) {
  const recovered = useEffectEvent(recover);
  const [update, setUpdate] = useState(null);
  const [version, setVersion] = useState(0);
  const current = update?.token === order?.token ? update : null;
  const receipt = current?.receipt ?? (initial?.id === order?.id ? initial : null);
  const finished = terminal(receipt?.status);
  const { endpoint, id, token } = order || {};
  useEffect(() => {
    if (!watching || !token || finished) return;
    let timer, controller;
    async function read() {
      clearTimeout(timer);
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 12000);
      try {
        const receipt = await fetchOrder(endpoint, { order: { id, token }, signal: request.signal });
        if (controller !== request) return;
        setUpdate({ token, receipt });
        if (!id) recovered(token, receipt);
      } catch {
        if (controller === request) setUpdate(prev => ({ token, failed: true, receipt: prev?.token === token ? prev.receipt : null }));
      } finally {
        clearTimeout(timeout);
        if (controller === request && !document.hidden) timer = setTimeout(read, 15000);
      }
    }
    function resume() { if (!document.hidden) read(); }
    timer = setTimeout(read, 0);
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller?.abort();
      controller = null;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [watching, id, token, endpoint, finished, version]);
  return { receipt, failed: current?.failed, refresh: () => setVersion(v => v + 1) };
}

function Frame({ t, close, title, busy, tenant, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(<dialog data-pickup-dialog="" className={"pk-dialog pk-" + tenant} ref={ref}
    aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="pk-top">
      <h2>{title}</h2>
      <button type="button" disabled={busy} data-pickup-close="" aria-label={t.close} onClick={close}>×</button>
    </div>
    {children}
  </dialog>, document.body);
}

function LunchPhoto({ lunch, t, reviewed, close }) {
  const [large, setLarge] = useState(!reviewed);
  return <div className={"pk-enlarged" + (large ? "" : " pk-fit")} tabIndex={0} role="region" aria-label={t.photo}>
    <button type="button" className="pk-link" autoFocus
      onClick={reviewed ? () => setLarge(!large) : close}>
      {large ? t.fit + " −" : t.zoom + " +"}
    </button>
    <img src={lunch.photo} alt={t.lunch}/>
  </div>;
}

export default function PickupDialog({ pickup }) {
  const { language, endpoint, phone, catalog: data, order, remember, view, open } = pickup;
  const t = useMemo(() => messages(language), [language]);
  const [lines, setLines] = useState([]);
  const [initial, setInitial] = useState(null);
  const [guest, setGuest] = useState(emptyGuest);
  const [slot, setSlot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [warning, warn] = useState("");
  const [zoom, setZoom] = useState(false);
  const pages = useRef(null);
  const restoreFocus = useRef(false);
  // Restore focus in the same commit that makes the list visible. A later
  // animation frame can steal focus from the guest's next search or tap.
  useLayoutEffect(() => {
    if (!zoom && restoreFocus.current) {
      restoreFocus.current = false;
      pages.current?.querySelector("[data-pickup-zoom]")?.focus({ preventScroll: true });
    }
  }, [zoom]);
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(null);
  const status = useReceipt(order && { ...order, endpoint }, view === "status" && !busy, initial, (token, receipt) => {
    if (token !== order?.token || order.id || inFlight.current) return;
    complete(receipt, token);
  });
  if (!view) return null;
  const quote = totals(lines, data?.discountPercent ?? 0);
  const slots = quote.hasLunch ? lunchTimes(data) : data?.slots;
  const time = slot && slot.date === data?.date && slot.discountPercent === data?.discountPercent ? slot.time : "";
  const selectTime = time => setSlot(time ? { time, date: data.date, discountPercent: data.discountPercent } : null);
  const showPhoto = zoom && view === "lunch" && data?.lunch?.revision === zoom;
  const reviewed = view === "lunch" && Boolean(data?.lunch?.dishes.length);
  const lunchWindow = view === "lunch" || (view === "cart" && quote.hasLunch);
  const stale = lines.some(line => changed(line, data));
  const lunchOnly = data?.lunch && !data.pickupEnabled;
  const title = view === "status" ? t.status : lunchOnly ? t.lunch : t.title;

  function navigate(page) {
    if (inFlight.current) return;
    warn("");
    setZoom(false);
    open(page);
  }
  function close() {
    if (inFlight.current) return;
    if (showPhoto) {
      restoreFocus.current = true;
      setZoom(false);
      return;
    }
    warn("");
    setZoom(false);
    pickup.close();
  }
  function reset() {
    if (inFlight.current) return;
    setAttempt(null);
    setInitial(null);
    remember(null);
    if (data?.pickupEnabled) navigate("menu");
    else close();
  }
  function change(line, quantity) {
    warn("");
    setLines(old => old.flatMap(item => {
      if (item.key !== line.key) return [item];
      const next = item.quantity + quantity - line.quantity;
      return next > 0 ? [{ ...item, quantity: Math.min(20, next) }] : [];
    }));
  }
  function add(line) {
    const existing = lines.find(item => item.key === line.key);
    if (existing && changed(existing, data)) { warn(t.stale); return false; }
    if ((existing?.quantity || 0) + line.quantity > 20 || (!existing && (lines.length >= 40 ||
        (line.priceMinor === null && lines.filter(item => item.priceMinor === null).length >= 12)))) {
      warn(t.limit);
      return false;
    }
    warn("");
    if (existing) change(existing, existing.quantity + line.quantity);
    else setLines(old => old.some(item => item.key === line.key) ? old : [...old, line]);
    return true;
  }

  function complete(receipt, token) {
    remember({ id: receipt.id, token });
    setInitial(receipt);
    setAttempt(null);
    setLines([]);
    setGuest(emptyGuest);
    selectTime("");
    open("status");
  }

  async function send(body) {
    if (!body || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    warn("");
    // Freeze the exact body before dispatch. A timeout is not a rejection:
    // keep the same idempotency key and payload until the outcome is known.
    setAttempt(body);
    remember({ id: null, token: body.requestId });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const receipt = await fetchOrder(endpoint, { body, signal: controller.signal });
      complete(receipt, body.requestId);
    } catch (error) {
      if (([400, 409].includes(error.status) || (error.status === 429 && !attempt)) && error.code !== "REQUEST_CONFLICT") {
        remember(null);
        setAttempt(null);
        open("cart");
        warn(error.status === 429 ? t.wait : error.status === 409 ? t.changed : t.invalid);
        if (error.status === 409) { selectTime(""); pickup.refresh(); }
      } else {
        open("status");
      }
    } finally {
      clearTimeout(timeout);
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (order || inFlight.current || !data?.full || !data.pickupEnabled || !lines.length) return;
    if (!slots.includes(time) || lines.some(line => changed(line, data))) { warn(t.changed); return; }
    if (guest.guestName.trim().length < 2 || !/^\+?[\d\s().-]+$/.test(guest.phone.trim()) ||
        !/^\d{7,15}$/.test(guest.phone.replace(/\D/g, ""))) { warn(t.invalid); return; }
    send(requestBody(lines, data, time, guest));
  }

  function content() {
    if (view === "status") return <Receipt t={t} {...status} reset={reset} hasOrder={Boolean(order?.id || status.receipt || (!status.failed && !busy))}
      busy={busy} retry={attempt && (() => send(attempt))} />;
    if (pickup.error) return <div className="pk-empty"><p role="alert">{t.failure}</p>
      <button type="button" className="pk-link" onClick={pickup.refresh}>{t.retry}</button></div>;
    if (!data || (!data.full && data.pickupEnabled)) return <p className="pk-empty" role="status">{t.loading}</p>;
    if (reviewed) return <Catalog key={data.lunch.revision} lunch {...{ t, data, lines, change, add }} />;
    if (view === "lunch") return <Lunch key={data.lunch?.revision} {...{ t, data, add, warn }} enlarge={() => setZoom(data.lunch.revision)} />;
    if (!data.pickupEnabled) return <p className="pk-empty" role="status">{t.unavailable}</p>;
    if (view === "cart") return <Cart {...{ t, data, lines, quote, change, time, selectTime, guest, setGuest, busy, submit }}
      open={navigate} disabled={Boolean(order) && !busy} />;
    return <Catalog {...{ t, data, lines, change, add }} />;
  }

  return <Frame {...{ t, title, busy }} close={close} tenant={pickup.tenant}>
    {showPhoto && <LunchPhoto lunch={data.lunch} {...{ t, reviewed, close }} />}
    <div ref={pages} className="pk-pages" hidden={showPhoto}>
      {(data?.pickupEnabled || order) && <div className="pk-tabs">
        {[data?.pickupEnabled && "menu", data?.lunch && "lunch", data?.pickupEnabled && "cart", order && !busy && "status"].filter(Boolean).map(page =>
          <button type="button" disabled={busy} key={page} data-pickup-tab={page} aria-pressed={page === view} onClick={() => navigate(page)}>
            {t[page]}{page === "cart" && Boolean(lines.length) && <b>{count(lines)}</b>}
          </button>)}
      </div>}
      <div className="pk-scroll" key={view}>
        {view !== "status" && data && <div className="pk-window">
          <div className="pk-hours">
            {reviewed && <time dateTime={data.date}>{t.today} · {t.day(data.date)}</time>}
            <span>{!reviewed && t.today + " · "}{lunchWindow ? data.lunchStart + "–" + data.lunchEnd : data.pickupStart + "–" + data.pickupEnd}</span>
            {data.pickupEnabled && data.discountPercent > 0 && <b>−{data.discountPercent}%</b>}
          </div>
          {reviewed && <button type="button" className="pk-original" data-pickup-zoom="" onClick={() => setZoom(data.lunch.revision)}>
            <img src={data.lunch.photo} alt="" />
            <span>{t.photo} <span aria-hidden="true">↗</span></span>
          </button>}
        </div>}
        {content()}
      </div>
      {warning && <p className="pk-warning" role="alert">{warning}</p>}
      <div className="pk-footer">
        {phone && <a href={"tel:" + phone} aria-label={t.call + " " + phone}><span aria-hidden="true">☎</span> {phone}</a>}
        {view !== "status" && view !== "cart" && data?.pickupEnabled && lines.length > 0 &&
          <button type="button" className="pk-primary" onClick={() => navigate("cart")}>
            {t.openCart} · {count(lines)}{!stale && !quote.needsPricing && " · " + t.money(quote.totalMinor)}
          </button>}
      </div>
    </div>
  </Frame>;
}
