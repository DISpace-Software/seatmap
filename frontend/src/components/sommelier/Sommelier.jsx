import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { translations } from "./copy.js";
import { budgetInCents, matchesList, pairedWines, readSelection } from "../../domain/sommelier.js";
import { readPublic } from "./useSommelier.js";
import "./sommelier.css";

function Glass({ style = "red" }) {
  return <svg className="sm-glass" data-style={style} viewBox="0 0 80 96" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
    <path d="M7 79V37a33 33 0 0 1 66 0v42M11 68V37a29 29 0 1 1 58 0v31" opacity=".32"/>
    <path className="sm-liquid" d="M21 39C32 29 47 48 59 34c3 15-6 24-19 24-12 0-19-7-19-19Z" stroke="none"/>
    <path d="M27 21h26c2 6 6 13 6 20a19 18 0 1 1-38 0c0-7 4-14 6-20ZM40 59v22m-14 3c19-4 9-4 28 0H26ZM25 41q0 7 6 11"/>
    <path d="m66 55 2 6 5 2-5 2-2 6-2-6-5-2 5-2Zm-49-40v9m-4-4h8"/>
  </svg>;
}

function AskWaiter({ text, t }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(t.copied);
    } catch { setMessage(t.manual); }
  }
  return <details className="sm-ask">
    <summary>{t.staff}</summary>
    <p>{text}</p>
    <button type="button" className="sm-link" onClick={copy}>{t.copy}</button>
    <span role="status">{message}</span>
  </details>;
}

function Wine({ wine, t, language, alternate }) {
  const price = (wine.priceMinor / 100).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return <article className="sm-wine">
    <div className="sm-pour">
      <Glass style={wine.style} />
      <div>
        <span className="sm-label">{wine.estimated ? t.estimate : alternate ? t.more : t.best}</span>
        <h3>{wine.name}</h3>
        <p>{[t[wine.serving], wine.volume].filter(Boolean).join(" · ")} <strong>{price} €</strong></p>
      </div>
    </div>
    {wine.taste && <p className="sm-notes">{wine.taste}</p>}
    <h4>{t.why}</h4>
    <p>{wine.why}</p>
    {wine.ask && <AskWaiter text={wine.ask} t={t} />}
  </article>;
}

function Pairings({ sommelier, t, filters, reset }) {
  const { endpoint, selected, language, wines } = sommelier;
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const menuRequest = useRef(null);
  useEffect(() => () => menuRequest.current?.abort(), []);
  async function refresh() {
    const controller = new AbortController();
    menuRequest.current = controller;
    setRefreshing(true);
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const current = readSelection(await readPublic(sommelier.url, controller.signal));
      if (!current) {
        setResult({ response: { status: "no_wines" } });
        return;
      }
      sommelier.update(current);
      setResult(null);
      setAttempt(n => n + 1);
    } catch { setResult({ error: true }); }
    finally { clearTimeout(timeout); setRefreshing(false); }
  }
  const params = new URLSearchParams({ dishId: selected, language, ...filters });
  const url = endpoint + "?" + params;
  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    const timeout = setTimeout(() => controller.abort(), 12000);
    const debounce = setTimeout(async () => {
      try {
        const response = await readPublic(url, controller.signal);
        if (live) setResult({ response });
      } catch {
        if (live) setResult({ error: true });
      } finally { clearTimeout(timeout); }
    }, 180);
    return () => { live = false; controller.abort(); clearTimeout(debounce); clearTimeout(timeout); };
  }, [url, attempt]);
  if (!result) return <p className="sm-status" role="status">{t.wait}</p>;
  const rows = pairedWines(result.response, wines, filters);
  const filtered = Object.keys(filters).length > 0;
  if (result.error || !result.response?.status) return <div className="sm-status" role="alert">
    <p>{t.error}</p>
    <button className="sm-link" type="button" onClick={() => { setResult(null); setAttempt(n => n + 1); }}>{t.retry}</button>
  </div>;
  const listed = result.response.status === "ok" ? result.response.recommendations : result.response.suggestedPairings;
  const stale = Array.isArray(listed) && listed.some(row => !matchesList(row, wines));
  if (!rows.length && stale) return <div className="sm-status" role="status">
    <p>{t.changed}</p>
    <button className="sm-link" type="button" disabled={refreshing} onClick={refresh}>{refreshing ? t.wait : t.refresh}</button>
  </div>;
  if (!rows.length) return <div className="sm-status" role="status">
    <p>{filtered ? t.notFound : t.empty}</p>
    {filtered && <button className="sm-link" type="button" onClick={reset}>{t.reset}</button>}
  </div>;
  return <div aria-live="polite" className="sm-choices">
    {rows.map((wine, i) => <Wine key={wine.menuItemId} wine={wine} t={t} language={language} alternate={i > 0} />)}
  </div>;
}

function Pills({ group, values, active, onChange, t }) {
  return <div role="group" aria-label={t[group]} className="sm-pills">
    {values.map(value => <button key={value} type="button" aria-pressed={active === value}
      onClick={() => onChange(active === value ? "" : value)}>{t[value]}</button>)}
  </div>;
}

function Picker({ sommelier, t }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase(sommelier.language);
  const rows = Array.from(sommelier.dishes.values()).filter(d =>
    [d.name, d.description].join(" ").toLocaleLowerCase(sommelier.language).includes(q));
  return <div className="sm-pick">
    <label htmlFor="sm-search">{t.choose}</label>
    <input id="sm-search" type="search" autoComplete="off" placeholder={t.search} value={query} onChange={e => setQuery(e.target.value)} />
    <div className="sm-list">
      {rows.map(d => <button type="button" key={d.menuItemId} onClick={() => sommelier.select(d.menuItemId)}>
        <span>{d.name} <small>{d.weight}</small>{d.description && <small>{d.description}</small>}</span>
        <span aria-hidden="true">→</span>
      </button>)}
      {!rows.length && <p className="sm-status" role="status">{t.none}</p>}
    </div>
  </div>;
}

function Dialog({ sommelier, t }) {
  const ref = useRef(null);
  const { dishes, select, selected } = sommelier;
  const dish = dishes.get(selected);
  const [preference, prefer] = useState("");
  const [serving, serve] = useState("");
  const [budget, setBudget] = useState("");
  const cents = budgetInCents(budget);
  const filters = {};
  if (cents) filters.maxPriceMinor = cents;
  if (preference) filters.preference = preference;
  if (serving) filters.serving = serving;
  const reset = () => { prefer(""); serve(""); setBudget(""); };
  const dismiss = () => select(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    ref.current.scrollTop = 0;
    ref.current.querySelector(dish ? ".sm-dish" : "#sm-search")?.focus({ preventScroll: true });
  }, [dish]);

  return createPortal(<dialog className="sm-dialog" ref={ref} aria-labelledby="sm-title"
    onCancel={event => { event.stopPropagation(); event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <div className="sm-inner">
      <div className="sm-head">
        <h2 id="sm-title"><Glass />{t.title}</h2>
        <button type="button" onClick={dismiss} aria-label={t.close}>×</button>
      </div>
      {!dish ? <Picker sommelier={sommelier} t={t} /> : <>
        <div className="sm-form">
          <div className="sm-dish" tabIndex={-1}>
            <div><span className="sm-label">{t.dish}</span><h3>{dish.name}</h3></div>
            <button type="button" className="sm-link" onClick={() => select(0)}>{t.change}</button>
          </div>
          <div className="sm-controls">
            <Pills group="taste" values={["fresh", "soft", "bold"]} active={preference} onChange={prefer} t={t} />
            <Pills group="serving" values={["glass", "bottle"]} active={serving} onChange={serve} t={t} />
            <label>{t.limit}<input inputMode="decimal" placeholder="—" value={budget} maxLength={10} aria-invalid={Number.isNaN(cents)}
              onChange={event => setBudget(event.target.value)} /></label>
          </div>
        </div>
        {Number.isNaN(cents) ? <p role="alert" className="sm-status">{t.invalid}</p> :
          <Pairings key={JSON.stringify([selected, filters])} t={t} sommelier={sommelier} filters={filters} reset={reset} />}
      </>}
    </div>
  </dialog>, document.body);
}

export default function Sommelier({ sommelier }) {
  if (!sommelier) return null;
  const t = translations[sommelier.language] || translations.bg;
  return <>
    <button className="sm-launch" type="button" aria-haspopup="dialog" onClick={() => sommelier.select(0)}>
      <Glass /><span><small>{t.title}</small>{t.intro}</span><span aria-hidden="true">→</span>
    </button>
    {sommelier.selected !== null && <Dialog sommelier={sommelier} t={t} />}
  </>;
}
