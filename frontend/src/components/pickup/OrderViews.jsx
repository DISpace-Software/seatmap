import { useState } from "react";
import { changed, lunchTimes, terminal } from "./model";

function Quantity({ line, t, onChange }) {
  return <div className="pk-quantity">
    <button type="button" aria-label={t.less + " · " + line.name} onClick={() => onChange(line.quantity - 1)}>−</button>
    <output>{line.quantity}</output>
    <button type="button" aria-label={t.more + " · " + line.name} disabled={line.quantity >= 20} onClick={() => onChange(line.quantity + 1)}>+</button>
  </div>;
}

function Summary({ t, quote, declined = false }) {
  return <div className="pk-summary">
    {quote.needsPricing && <div data-pickup-partial="" className="pk-note">
      {declined ? t.noPayment : <>{t.lunchNote} {quote.discountPercent > 0 && t.lunchDiscount}</>}
    </div>}
    {(!quote.needsPricing || quote.subtotalMinor > 0) && <>
      <div><span>{quote.needsPricing ? t.known : t.subtotal}</span><b>{t.money(quote.subtotalMinor)}</b></div>
      {quote.discountPercent > 0 &&
        <div><span>{t.discount} · {quote.discountPercent}%</span><b>−{t.money(quote.discountMinor)}</b></div>}
      {!declined && <div data-pickup-total={quote.totalMinor}><strong>{quote.needsPricing ? t.partial : t.total}</strong><b>{t.money(quote.totalMinor)}</b></div>}
    </>}
  </div>;
}

export function Catalog({ t, data, lines, change, add }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const categories = [...new Set(data.menu.map(item => item.category).filter(value => typeof value === "string" && value))];
  const terms = query.toLowerCase().trim().split(/\s+/);
  const items = data.menu.filter(row => (!category || category === row.category) &&
    terms.every(term => (row.name + " " + (row.description || "")).toLowerCase().includes(term)));
  return <>
    <div className="pk-search">
      <input type="search" autoComplete="off" placeholder={t.search} aria-label={t.search}
        value={query} onChange={event => setQuery(event.target.value)} />
      {categories.length > 1 && <select value={category} aria-label={t.category} onChange={event => setCategory(event.target.value)}>
        <option value="">{t.all}</option>
        {categories.map(category => <option key={category} value={category}>{t.categoryName(category)}</option>)}
      </select>}
    </div>
    {!data.slots.length && <p className="pk-note">{t.noSlots}</p>}
    {!items.length && <div className="pk-empty"><p>{t.noDishes}</p>
      {(category || query) && <button type="button" className="pk-link" onClick={() => { setCategory(""); setQuery(""); }}>{t.clear}</button>}
    </div>}
    <ul className="pk-list">
      {items.map(item => {
        const key = "menu:" + item.id;
        const line = lines.find(line => line.key === key);
        return <li key={key} className="pk-dish">
          <div className="pk-info">
            <h3>{item.name}</h3>
            {item.description && <p>{item.description}</p>}
            <div className="pk-price"><b>{t.money(item.priceMinor)}</b>{item.weight && <small>{item.weight}</small>}</div>
          </div>
          {line ? <Quantity t={t} line={line} onChange={quantity => change(line, quantity)} /> :
            <button type="button" className="pk-add" aria-label={t.add + " · " + item.name}
              disabled={!data.slots.length} data-pickup-add={item.id}
              onClick={() => add({ key, name: item.name, quantity: 1, priceMinor: item.priceMinor, date: data.date })}>+</button>}
        </li>;
      })}
    </ul>
  </>;
}

export function Lunch({ t, data, add, enlarge, warn }) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  function submit(event) {
    event.preventDefault();
    const dish = name.trim().replace(/\s+/g, " ");
    if (dish.length < 2 || dish.length > 100 || !Number.isInteger(+quantity) || +quantity < 1 || +quantity > 20) {
      warn(t.invalidLunch);
      return;
    }
    const accepted = add({
      key: "lunch:" + dish.toLowerCase(), name: dish, quantity: +quantity,
      priceMinor: null, date: data.date, revision: data.lunch.revision,
    });
    if (accepted) { setName(""); setQuantity("1"); }
  }
  if (!data.lunch) return <p className="pk-empty" role="status">{t.expired}</p>;
  return <div className={"pk-lunch" + (data.pickupEnabled ? " pk-lunch-order" : "")}>
    <button type="button" className="pk-photo" data-pickup-zoom="" onClick={enlarge}>
      <img src={data.lunch.photo} alt={t.lunch} />
      <span>{t.zoom} <span aria-hidden="true">↗</span></span>
    </button>
    {data.pickupEnabled && (lunchTimes(data).length ?
      <form className="pk-lunch-form" onSubmit={submit}>
        <p className="pk-note">{t.lunchNote} {data.discountPercent > 0 && t.lunchDiscount}</p>
        <label>{t.lunchName}
          <input name="lunchName" autoComplete="off" value={name} onChange={event => setName(event.target.value)}
            minLength={2} maxLength={100} required />
        </label>
        <div className="pk-portions">
          <label>{t.portions}
            <input name="lunchQuantity" type="number" inputMode="numeric" min={1} max={20} required
              value={quantity} onChange={event => setQuantity(event.target.value)} />
          </label>
          <button type="submit" className="pk-primary" data-pickup-add-lunch="">+ {t.add}</button>
        </div>
      </form> : <p className="pk-note">{t.noLunchTime}</p>)}
  </div>;
}

export function Cart({ t, data, lines, quote, change, time, selectTime, guest, setGuest, disabled, submit, open, busy }) {
  const slots = quote.needsPricing ? lunchTimes(data) : data.slots;
  const stale = lines.some(line => changed(line, data));
  const formAttr = name => ({
    name, value: guest[name], onChange: event => setGuest({ ...guest, [name]: event.target.value }),
  });
  if (!lines.length) return <div className="pk-empty">
    <p>{t.empty}</p>
    <button type="button" className="pk-link" onClick={() => open("menu")}>{t.choose} →</button>
  </div>;
  return <form className="pk-cart" onSubmit={submit}>
    <fieldset disabled={busy}>
      <ul className="pk-list">
        {lines.map(line => {
          const needsChange = changed(line, data);
          return <li key={line.key} className={"pk-dish" + (needsChange ? " pk-stale" : "")}>
            <div className="pk-info">
              <h3>{line.name}</h3>
              <p>{line.priceMinor === null ? t.pendingPrice : t.money(line.priceMinor * line.quantity)}</p>
            </div>
            {needsChange ? <button type="button" className="pk-link" onClick={() => change(line, 0)}>{t.remove}</button>
              : <Quantity t={t} line={line} onChange={quantity => change(line, quantity)} />}
          </li>;
        })}
      </ul>
      {stale && <p className="pk-note" role="alert">{t.stale}</p>}
      <Summary t={t} quote={quote} />
    </fieldset>
    <fieldset className="pk-details" disabled={busy}>
      <label>{t.pickupTime} · {t.today}
        <select required name="time" value={slots.includes(time) ? time : ""} onChange={event => selectTime(event.target.value)}>
          <option value="" disabled>{t.chooseTime}</option>
          {slots.map(slot => <option key={slot} value={slot}>{slot}</option>)}
        </select>
      </label>
      {!slots.length && <p className="pk-note">{quote.needsPricing ? t.noLunchTime : t.noSlots}</p>}
      <label>{t.guestName}<input {...formAttr("guestName")} autoComplete="name" required minLength={2} maxLength={80}/></label>
      <label>{t.phone}<input {...formAttr("phone")} autoComplete="tel" type="tel" inputMode="tel" required maxLength={30}/></label>
      <label>{t.note}<textarea {...formAttr("note")} rows={2} maxLength={400} /></label>
      <div className="pk-pay"><strong>{t.pay}</strong><p>{t.confirm}</p></div>
      {disabled ? <button type="button" className="pk-primary" onClick={() => open("status")}>{t.status}</button> :
        <button type="submit" className="pk-primary" data-pickup-submit="" disabled={!slots.length || stale || busy}>
          {busy ? t.sending : t.send}
        </button>}
    </fieldset>
  </form>;
}

export function Receipt({ t, receipt, failed, refresh, reset, busy, retry, hasOrder }) {
  if (!hasOrder) return <div className="pk-empty">
    <p role="alert">{t.offline}</p>
    <button type="button" className="pk-link" disabled={busy} data-pickup-refresh="" onClick={refresh}>↻ {t.refresh}</button>
    {retry && <button type="button" disabled={busy} className="pk-primary" onClick={retry}>{busy ? t.sending : t.retrySame}</button>}
    <button type="button" className="pk-link" disabled={busy} onClick={reset}>{t.forget}</button>
  </div>;
  return <div className="pk-receipt">
    {receipt && <>
      <div className="pk-progress" role="status" data-pickup-status={receipt.status}>
        <small>{t.order} № {receipt.number}</small>
        <h3>{t[receipt.status]}</h3>
        <p>{receipt.date.split("-").reverse().join(".")} · {receipt.time}</p>
        {receipt.status === "declined" && <p>{t.noPayment}</p>}
      </div>
      <ul className="pk-list">
        {receipt.items.map(item => <li className="pk-dish" key={item.key}>
          <div className="pk-info">{item.quantity} × {item.name}</div>
          <b>{item.priceMinor === null ? t.pendingPrice : t.money(item.priceMinor * item.quantity)}</b>
        </li>)}
      </ul>
      <Summary t={t} quote={receipt} declined={receipt.status === "declined"} />
      {receipt.status !== "declined" && receipt.status !== "completed" &&
        <p className="pk-pay"><b>{t.pay}</b> · {t.stored}</p>}
    </>}
    {failed ? <p role="alert" className="pk-note">{t.checkFailed}</p> : !receipt && <p role="status">{t.checking}</p>}
    {terminal(receipt?.status) ? <button type="button" className="pk-link" onClick={reset}>{t.new}</button>
      : <button type="button" className="pk-link" data-pickup-refresh="" onClick={refresh}>↻ {t.refresh}</button>}
    {failed && !receipt && <button type="button" className="pk-link" onClick={reset}>{t.forget}</button>}
  </div>;
}
