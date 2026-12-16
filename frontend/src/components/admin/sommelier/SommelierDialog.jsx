import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiFetch } from '../../../config/api';
import { tenantContext } from '../../../config/tenantRuntime';
import { pairedWines } from '../../../domain/sommelier.js';
import { dishKeys, newProfile, newWine, styles, toPayload, wineKeys } from './model';

function GuestView({ t, language, row, rows }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const search = new URLSearchParams({ dishId: row.id, language });
    const url = API_BASE_URL + '/api/v1/restaurants/' + tenantContext.tenantId + '/sommelier?' + search;
    apiFetch(url, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => { if (!controller.signal.aborted) setResult({ failed: true }); });
    return () => controller.abort();
  }, [row.id, language, attempt]);
  if (!result) return <p role="status">{t.loading}</p>;
  if (result.failed) return <p role="alert">{t.error} <button type="button" className="smr-link"
    onClick={() => { setResult(null); setAttempt(n => n + 1); }}>{t.retry}</button></p>;

  const offers = new Map(rows.filter(r => r.status === 'stocked').map(r => [r.id, {
    name: r.name, volume: r.item.weight, priceMinor: Math.round(r.item.price * 100), currency: 'EUR',
  }]));
  const wines = pairedWines(result, offers, {});
  const messages = { no_wines: t.no_wines, no_match: t.no_match, not_configured: t.not_configured, consultation: t.consultation };
  if (!wines.length) return <p>{messages[result.status] || t.refreshMenu}</p>;
  return <section>
    <h4>{result.status === 'ok' ? t.pairs : t.estimated}</h4>
    {wines.map(w => <article key={w.menuItemId} className="smr-tasting">
      <strong>{w.name} · €{(w.priceMinor / 100).toFixed(2)}</strong>
      <small>{[w.volume, t[w.serving]].filter(Boolean).join(' · ')}</small>
      {w.why && <p>{w.why}</p>}
      {w.taste && <p>{w.taste}</p>}
      {w.ask && <p className="smr-note">{w.ask}</p>}
    </article>)}
  </section>;
}

function Levels({ t, draft, change, shared }) {
  return <>
    <p className="smr-note">{t.scale}</p>
    <div className="smr-levels">
      {(shared ? wineKeys : dishKeys).map(key =>
        <fieldset key={key}>
          <legend>{shared && key === 'body' ? t.wineBody : t[key]}</legend>
          <div className="smr-rating">
            {[0, 1, 2, 3, 4, 5].map(level =>
              <label key={level}>
                <input type="radio" name={key} value={level} required checked={draft[key] === level}
                  onChange={() => change(key, level)} />
                <span>{level}</span>
              </label>
            )}
          </div>
        </fieldset>
      )}
    </div>
  </>;
}

function CatalogueFields({ t, draft, change }) {
  return <>
    <p className="smr-note">{t.warning}</p>
    {['name', 'source'].map(key =>
      <label key={key}>{t[key]}<input required maxLength={key === 'name' ? 200 : 500}
        value={draft[key]} pattern=".*\S.*" onChange={event => change(key, event.target.value)} /></label>
    )}
    <div className="smr-levels">
      <label>{t.style}<select value={draft.style} required onChange={event => change('style', event.target.value)}>
        <option value="">—</option>
        {styles.map(type => <option key={type} value={type}>{t[type]}</option>)}
      </select></label>
      <label>{t.alcohol}<input type="number" inputMode="decimal" min="0" max="25" step="0.1" required
        value={draft.alcohol} onChange={event => change('alcohol', event.target.value)} /></label>
    </div>
    <Levels t={t} draft={draft} change={change} shared />
  </>;
}

function WineFields({ t, config, draft, change }) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const options = config.wines.filter(w => w.id === draft.wineId || w.name.toLowerCase().includes(query));
  const selected = options.find(w => w.id === draft.wineId);
  return <>
    <p className="smr-note">{t.exact}</p>
    {!config.platformAvailable ? <p role="alert">{t.offline}</p> : <>
      {config.wines.length > 0 && <label>{t.findWine}
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} />
      </label>}
      <label>{t.catalogue}
        <select value={draft.wineId || ''} required onChange={event => change('wineId', event.target.value)}>
          <option value="">—</option>
          {options.map(w => <option key={w.id} value={w.id}>{w.name} · {w.verified ? t.verified : t.draft}</option>)}
        </select>
      </label>
      {selected && <small>{selected.name} · {t[selected.style]} · {selected.alcohol}%</small>}
      {(!options.length || !selected?.verified) && <p className="smr-note">{config.canEditCatalogue ? t.createPath : t.ask}</p>}
    </>}
    <label>{t.serving}
      <select value={draft.serving} onChange={event => change('serving', event.target.value)}>
        <option value="glass">{t.glass}</option>
        <option value="bottle">{t.bottle}</option>
      </select>
    </label>
    <label className="smr-check">
      <input type="checkbox" checked={draft.available} onChange={event => change('available', event.target.checked)} />
      {t.available}
    </label>
  </>;
}

function EditForm({ t, row, config, shared, close, save, saving, error, draft, setDraft, dirty }) {
  const isWine = !shared && draft.kind === 'wine';
  const linked = isWine && config.wines.find(w => w.id === draft.wineId);
  const validSection = shared || (isWine ? row.candidate.eligible : row.item.department === 'Kitchen');
  const canVerify = validSection && (shared || row.validPrice) && (!isWine || (linked?.verified && row.hasVolume));
  const wasVerified = shared ? row?.verified : row.profile?.verified;
  const change = (key, value) => setDraft(current => ({
    ...current, ...(!['available', 'verified'].includes(key) && { verified: false }), [key]: value,
  }));
  function submit(event) {
    event.preventDefault();
    if (saving || !dirty || (draft.verified && !canVerify)) return;
    if (wasVerified && !draft.verified && !window.confirm(t.withdrawn)) return;
    save(toPayload(draft, shared), shared);
  }
  return <form onSubmit={submit}>
    <div className="smr-content"><fieldset disabled={saving} className="smr-controls">
      {shared ? <CatalogueFields t={t} draft={draft} change={change} /> : <>
        <label>{t.kind}
          <select value={draft.kind} onChange={event => change('kind', event.target.value)}>
            <option value="dish">{t.dish}</option>
            <option value="wine">{t.wine}</option>
          </select>
        </label>
        {row.profile && row.profile.kind !== draft.kind && <p role="alert" className="smr-alert">{t.replaced}</p>}
        {isWine ? <WineFields t={t} draft={draft} config={config} change={change} />
          : <Levels t={t} draft={draft} change={change} />}
        <label>{t.notes}<textarea rows={2} maxLength={500} value={draft.notes || ''}
          onChange={event => change('notes', event.target.value)} /></label>
      </>}
      {!validSection ? <p className="smr-alert">{isWine && row.candidate.multiple ? t.split : t.wrongSection}</p>
        : isWine && !row.hasVolume ? <p className="smr-alert">{t.noVolume}</p>
        : !shared && !row.validPrice ? <p className="smr-alert">{t.needPrice}</p> :
        isWine && !linked?.verified && <p className="smr-note">{t.needWine}</p>}
      {!shared && !row.item.isActive && <p className="smr-note">{t.activate}</p>}
      <label className="smr-check">
        <input type="checkbox" checked={draft.verified} disabled={!canVerify && !draft.verified}
          onChange={event => change('verified', event.target.checked)} />
        {shared ? t.verifyWine : t.verify}
      </label>
      {!draft.verified && <p className={wasVerified ? 'smr-alert' : 'smr-note'}>{wasVerified ? t.withdrawn : t.unfinished}</p>}
    </fieldset></div>
    <footer>
      {error && <p role="alert" className="smr-alert">{t[error]}</p>}
      <div className="smr-actions">
        <button type="button" disabled={saving} onClick={close}>{t.close}</button>
        <button className="smr-action" disabled={saving || !dirty || error === 'conflict' || (draft.verified && !canVerify)
          || (isWine && (!linked || !config.platformAvailable))}>
          {saving ? t.saving : draft.verified ? t.publish : t.saveDraft}
        </button>
      </div>
    </footer>
  </form>;
}

export default function SommelierDialog(props) {
  const { t, preview, shared, row, saving, close } = props;
  const ref = useRef(null);
  const [initial] = useState(() => preview ? null : shared ? row || newWine() : newProfile(row));
  const [draft, setDraft] = useState(initial);
  const dirty = draft !== initial;
  useLayoutEffect(() => {
    const element = ref.current;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function dismiss() {
    if (!saving && (!dirty || window.confirm(t.discard))) close();
  }
  return <dialog ref={ref} className="smr smr-dialog" data-admin-swipe-lock="true" aria-labelledby="sommelier-title"
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <header>
      <div>
        <small>{preview ? t.preview : shared ? t.shared : [row.item.weight, '€' + Number(row.item.price).toFixed(2)].filter(Boolean).join(' · ')}</small>
        <h3 id="sommelier-title">{row?.name || t.addShared}</h3>
      </div>
      <button type="button" disabled={saving} aria-label={t.close} onClick={dismiss}>×</button>
    </header>
    {preview ? <div className="smr-content"><GuestView {...props} /></div>
      : <EditForm {...props} draft={draft} setDraft={setDraft} dirty={dirty} close={dismiss} />}
  </dialog>;
}
