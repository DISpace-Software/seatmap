import { useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE_URL } from '../../../config/api';
import { strings } from './copy';
import { checkFresh, indexMenu, stepsFor } from './model';
import SommelierDialog from './SommelierDialog';
import './sommelier.css';

const base = API_BASE_URL + '/api/sommelier';
async function readConfig(adminFetch, signal) {
  const response = await adminFetch(base + '/configuration', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('error');
  const data = await response.json();
  if (!Array.isArray(data?.profiles) || !Array.isArray(data?.wines)) throw new Error('error');
  return data;
}

export default function SommelierWorkspace({ adminFetch, menuItems = [], language, onAddWine }) {
  const t = useMemo(() => strings(language), [language]);
  const [config, setConfig] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('dish');
  const [statusFilter,setStatusFilter] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(8);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    readConfig(adminFetch, controller.signal).then(result => {
      if (!controller.signal.aborted) setConfig(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError('error');
    });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [adminFetch, refresh]);

  const rows = useMemo(() => config ? indexMenu(menuItems, config, language) : [], [menuItems, config, language]);

  function reload() {
    setConfig(null);
    setError('');
    setNotice('');
    setRefresh(n => n + 1);
  }

  async function save(payload, shared = false) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const latest = await readConfig(adminFetch, controller.signal);
      const conflict = checkFresh(config, latest, payload, shared);
      if (conflict) { setError(conflict); return; }
      if (controller.signal.aborted) return;
      const key = shared ? 'id' : 'menuItemId';
      const collection = shared ? 'wines' : 'profiles';
      const id = payload[key];
      const response = await adminFetch(base + '/' + collection + '/' + id, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: controller.signal,
      });
      if (!response.ok) {
        setError(response.status === 409 ? 'conflict' : response.status === 403 ? 'permission' : 'saveError');
        return;
      }
      const result = await response.json();
      if (result?.[key] !== id || typeof result.verified !== 'boolean') throw new Error('saveError');
      if (controller.signal.aborted) return;
      const records = latest[collection].filter(record => record[key] !== id);
      setConfig({ ...latest, [collection]: [result, ...records] });
      setNotice(result.name || rows.find(row => row.id === id)?.name || '');
      setEdit(null);
    } catch {
      if (!controller.signal.aborted) setError('saveError');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  function browse(next) {
    setTab(next);
    setStatusFilter('');
    setQuery('');
    setLimit(8);
    setNotice('');
  }
  function openEditor(next) {
    setError('');
    setNotice('');
    setEdit(next);
  }
  function addWine(event) {
    browse('wine');
    event.currentTarget.closest('details').open = false;
    onAddWine();
  }
  if (!config) return error
    ? <p role="alert">{t[error]} <button type="button" className="ghost-button rounded-lg p-2" onClick={reload}>{t.retry}</button></p>
    : <p role="status">{t.loading}</p>;

  const steps = stepsFor(rows, config);
  const done = steps.filter(s => s.done).length;
  const next = steps.find(s => !s.done)?.id;
  const canEdit = config.canEditCatalogue && config.platformAvailable;
  const instructions = {
    dish: t.stepDish, wine: t.stepWine, catalogue: canEdit ? t.createPath : t.ask, stock: t.stepStock,
  };
  const shared = tab === 'catalogue';
  const options = { dish: t.dishes, wine: t.wines, catalogue: t.catalogue, all: t.all };
  const sections = {
    dish: rows.filter(row => row.kind === 'dish'),
    wine: rows.filter(row => row.kind === 'wine'),
    catalogue: config.wines,
    all: rows,
  };
  const allStatuses = language==='ru' ? 'Все статусы' : language==='bg' ? 'Всички статуси' : 'All statuses';
  const statusOf = row => shared ? row.verified ? 'verified' : 'draft' : row.status;
  const counts = new Map();
  for (const row of sections[tab]) {
    const status = statusOf(row);
    counts.set(status,(counts.get(status) || 0)+1);
  }
  const activeStatus = counts.has(statusFilter) ? statusFilter : '';
  const search = query.toLowerCase().trim().split(/\s+/);
  const filtered = sections[tab].filter(row => {
    const value = shared ? [row.name, t[row.style], row.style].join(' ').toLowerCase() : row.search;
    return (!activeStatus || statusOf(row)===activeStatus) && search.every(term => value.includes(term));
  });
  const blocker = !config.platformAvailable && (next === 'catalogue' || next === 'stock');
  const pendingWine = sections.wine.find(r => !r.item.isActive && r.candidate.eligible && r.validPrice && r.hasVolume);
  const showAdd = next === 'wine' || (tab === 'wine' && (!pendingWine || !onAddWine));
  const activate = next === 'stock' && pendingWine?.linked && pendingWine.profile.available;
  const noWine = sections.wine.length === 0;
  return <section className="smr">
    <div className="smr-line">
      <strong>{t.progress} · {done}/{steps.length}</strong>
      <button className="smr-link" type="button" disabled={saving} onClick={reload}>{t.refresh}</button>
    </div>
    <progress aria-label={t.progress} value={done} max={steps.length} />
    {!config.platformAvailable && <p role="status" className="smr-alert">{t.offline}</p>}
    {!blocker && <p className="smr-note">{activate ? t.activate : next ? instructions[next] : t.ready}</p>}
    {pendingWine && !activate && !pendingWine.linked && next && <div className="smr-add">
      <button className="smr-action" type="button" disabled={saving}
        onClick={() => openEditor({row: pendingWine})}>{t.openProfile} · {pendingWine.name}</button>
      <small>{t.linkFirst}</small>
    </div>}
    {showAdd && <div className="smr-add">
      <button className="smr-action" type="button" disabled={saving || !onAddWine} onClick={addWine}>{t.addWine}</button>
      <small>{onAddWine ? t.inactiveStart : t.finishMenu}</small>
    </div>}
    <details className="smr-help"><summary>{t.how}</summary><small>{t.threeChecks} {canEdit ? t.createPath : t.ask}</small></details>
    <div className="smr-tabs">
      {Object.entries(options).map(([id, name]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => browse(id)}>
          {name} <span>{sections[id].length}</span>
        </button>
      )}
    </div>
    {shared && <p className="smr-note">{t.shared}. {!canEdit && config.platformAvailable ? t.ask : ''}</p>}
    {tab === 'wine' && !noWine && <p className="smr-note">{t.exact}</p>}
    {tab === 'wine' && noWine && <p className="smr-note">{t.emptyWines}</p>}
    {tab === 'dish' && !sections.dish.length && <p className="smr-note">{t.noDishes}</p>}
    <div className="smr-actions">
      <input type="search" value={query} aria-label={shared ? t.findWine : t.search} placeholder={shared ? t.findWine : t.search}
        onChange={event => { setQuery(event.target.value); setLimit(8); }} />
      {shared && canEdit && <button className="smr-action" type="button" disabled={saving} onClick={() => openEditor({ shared: true })}>{t.addShared}</button>}
    </div>
    {counts.size>1 && <div className="work-switch">
      {['',...counts.keys()].map(key=>
        <button key={key} type="button" aria-pressed={activeStatus===key}
          onClick={()=>{setStatusFilter(key);setLimit(8);}}>{key ? counts.get(key) : sections[tab].length} · {key ? t[key] : allStatuses}</button>)}
    </div>}
    {error && !edit && <p role="alert" className="smr-alert">{t[error]}</p>}
    {notice && <p role="status" className="smr-success">{t.saved} · {notice}</p>}
    {sections[tab].length > 0 && !filtered.length && <p role="status">{t.noResults}</p>}
    <ul className="smr-list" aria-label={options[tab]}>
      {filtered.slice(0, limit).map(row => {
        const status = shared ? row.verified ? 'verified' : 'draft' : row.status;
        const description = shared ? [t[row.style], row.alcohol + '%']
          : [row.item.weight, '€' + Number(row.item.price).toFixed(2), row.wine?.name];
        const detail = <>
          <strong>{row.name}</strong>
          <small>{description.filter(Boolean).join(' · ')}</small>
          <small className={['verified', 'stocked'].includes(status) ? 'smr-success' : ''}>{t[status]}</small>
        </>;
        return <li key={row.id} className="smr-row">
          {shared && !canEdit ? <div className="smr-item">{detail}</div>
            : <button type="button" className="smr-item" disabled={saving} onClick={() => openEditor({ row, shared })}>{detail}</button>}
          {row.kind === 'dish' && row.item.department === 'Kitchen' && row.sellable &&
            <button type="button" className="smr-link" disabled={saving}
              aria-label={t.check + ' · ' + row.name} onClick={() => openEditor({ preview: true, row })}>{t.check}</button>}
          {row.linked && ((row.validPrice && row.hasVolume) || row.profile.available) &&
            <button type="button" role="switch" aria-checked={row.profile.available} aria-label={t.stock + ' · ' + row.name}
              disabled={saving} onClick={() => save({ ...row.profile, available: !row.profile.available })}>
              <span aria-hidden="true" />
            </button>}
        </li>;
      })}
    </ul>
    {limit < filtered.length && <button type="button" className="smr-link" onClick={() => setLimit(n => n + 8)}>{t.more} · {limit}/{filtered.length}</button>}
    {tab === 'wine' && !showAdd && onAddWine && <button className="smr-link" type="button" disabled={saving} onClick={addWine}>{t.addWine}</button>}
    {edit && <SommelierDialog {...edit} rows={rows} t={t} language={language} config={config} save={save}
      error={error} saving={saving} close={() => {
        setEdit(null);
        setError('');
        if (error === 'conflict' || error === 'permission') reload();
      }} />}
  </section>;
}
