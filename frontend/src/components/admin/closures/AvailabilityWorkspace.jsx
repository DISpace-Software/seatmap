import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE_URL } from '../../../config/api.js';
import { useSeasonalZones } from '../../../context/SeasonalZonesContext.js';
import { indexSchedule, localDay, periodsOf } from '../../../domain/reservations/closureSchedule.js';
import { isCasaTenant } from '../../../admin/tenant.js';
import { dateRange, guestCount, inPeriod, scheduleLabels, zoneIcon } from './display.js';
import MonthView from './MonthView.jsx';
import AvailabilityDialog from './AvailabilityDialog.jsx';
import Glyph from './Glyph.jsx';
import './availability.css';

function Agenda({ labels, periods, enabled, index, actions, today, edit, select, zones, supportsMultiple }) {
  const { t } = labels;
  const [past, setPast] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const events = [
    ...periods.map((p, i) => ({ day: p.startDate, until: p.endDate, period: p, i })),
    ...Array.from(index.blocks.values())
      .flat()
      .map((block) => ({ day: block.reservedDate, until: block.reservedDate, block })),
  ]
    .filter((e) => (past ? e.until < today : e.until >= today))
    .sort(
      (a, b) =>
        (past ? -1 : 1) * (a.day + (a.block?.reservedTime || '')).localeCompare(b.day + (b.block?.reservedTime || ''))
    );
  const add = (icon, title, action) => (
    <button
      className="av-icon"
      type="button"
      data-remove-period={icon === 'trash' ? '' : undefined}
      aria-label={title}
      title={title}
      disabled={!actions}
      onClick={action}
    >
      <Glyph name={icon} size={18} />
    </button>
  );
  return (
    <section className="av-panel av-agenda">
      <header>
        <h2>{t('График', 'Schedule', 'Расписание')}</h2>
        <div className="av-tabs">
          {[t('Предстоящи', 'Upcoming', 'Ближайшие'), t('Минали', 'Past', 'Прошедшие')].map((label, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={past === !!i}
              onClick={() => {
                setPast(!!i);
                setExpanded(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {periods.length > 0 && (
          <button
            className="av-text"
            type="button"
            data-toggle-periods=""
            disabled={!actions}
            onClick={() => edit({ mode: 'toggle' })}
          >
            <Glyph name={enabled ? 'pause' : 'play'} size={16} />
            {enabled ? labels.pause : labels.resume}
          </button>
        )}
      </header>
      {!events.length && (
        <p className="av-blank">
          {past
            ? t('Няма минали затваряния.', 'No past closures.', 'Нет прошедших закрытий.')
            : t('Няма планирани затваряния.', 'No closures scheduled.', 'Нет запланированных закрытий.')}
        </p>
      )}
      {(expanded ? events : events.slice(0, 5)).map(({ day, period, i, block }) => {
        const isPeriod = !!period;
        const title = isPeriod ? dateRange(period, labels) : labels.full(day) + ' · ' + block.reservedTime;
        const zone =
          block && (block.area === 'all' ? labels.whole : zones.find((z) => z.id === block.area)?.label || block.area);
        const note = block?.notes && block.notes !== 'Admin block' ? block.notes : '';
        return (
          <article key={block ? 'b' + block.id : 'p' + i}>
            <button
              type="button"
              className="av-event"
              title={title}
              onClick={() => {
                select(day);
                document.querySelector('[data-availability]')?.scrollIntoView({ block: 'start' });
              }}
            >
              <span className={'av-glyph ' + (isPeriod ? (enabled ? 'av-red' : '') : 'av-gold')}>
                <Glyph name={isPeriod ? 'calendar' : 'clock'} size={21} />
              </span>
              <span>
                <strong>{title}</strong>
                <small>
                  {isPeriod ? labels.whole : zone} · {isPeriod ? labels.period : labels.hours}
                  {isPeriod && !enabled && ' · ' + labels.paused}
                  {note && ' · ' + note}
                </small>
              </span>
            </button>
            <div className="av-actions">
              {(!isPeriod || supportsMultiple) &&
                add('copy', t('Копирай', 'Duplicate', 'Копировать') + ' · ' + title, () =>
                  edit({ mode: isPeriod ? 'period' : 'hours', copy: period || block })
                )}
              {isPeriod && add('edit', labels.edit + ' · ' + title, () => edit({ mode: 'period', i }))}
              {isPeriod
                ? periods.length > 1 && add('trash', labels.remove + ' · ' + title, () => edit({ mode: 'remove', i }))
                : !past && add('unlock', labels.unblock + ' · ' + title, () => edit({ mode: 'unblock', block }))}
            </div>
          </article>
        );
      })}
      {events.length > 5 && (
        <button className="av-text" type="button" onClick={() => setExpanded(!expanded)}>
          {expanded
            ? t('По-малко', 'Show less', 'Свернуть')
            : t('Всички', 'Show all', 'Показать все') + ' (' + events.length + ')'}
        </button>
      )}
    </section>
  );
}

export default function AvailabilityWorkspace({
  language,
  timeZone,
  adminFetch,
  zones,
  planReady,
  reservations,
  visitsReady,
  reloadVisits,
  refresh,
  onBack,
}) {
  const labels = useMemo(() => scheduleLabels(language), [language]);
  const { t } = labels;
  const { closedAreas, loaded, error: zoneError, updateZones, reloadZones } = useSeasonalZones();
  const [today, setToday] = useState(() => localDay(timeZone));
  const [picked, setPicked] = useState('');
  const selected = picked || today;
  const [config, setConfig] = useState(null);
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const sequence = useRef(0);
  const read = useCallback(
    async (signal) => {
      const active = ++sequence.current;
      try {
        const result = await adminFetch(API_BASE_URL + '/api/restaurant-closure', { cache: 'no-store', signal });
        if (!result.ok) throw new Error();
        const saved = await result.json();
        if (typeof saved.enabled !== 'boolean' || !saved.startDate || !saved.endDate) throw new Error();
        if (active === sequence.current) {
          setConfig(saved);
          setFailure(false);
        }
      } catch {
        if (!signal?.aborted && active === sequence.current) setFailure(true);
      }
    },
    [adminFetch]
  );
  useEffect(() => {
    const controller = new AbortController();
    const update = () => {
      if (!document.hidden) {
        setToday(localDay(timeZone));
        void read(controller.signal);
      }
    };
    void read(controller.signal);
    const timer = setInterval(update, 60000);
    window.addEventListener('focus', update);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, [timeZone, refresh, read]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(timeout);
  }, [notice]);

  const index = useMemo(() => indexSchedule(reservations), [reservations]);
  const periods = useMemo(() => periodsOf(config), [config]);
  const enabled = !!config?.enabled;
  const active = enabled ? periods : [];
  const period = active.find((p) => inPeriod(selected, p));
  const blocks = index.blocks.get(selected) || [];
  const guests = index.visits.get(selected) || [];
  const openCount = zones.filter((z) => !closedAreas.includes(z.id)).length;
  const supportsMultiple = isCasaTenant && Array.isArray(config?.additionalPeriods);
  const error = failure || zoneError;
  const ready = !!config && loaded && planReady && !error;
  const actions = ready && !busy;
  const edit = (options) => {
    setNotice('');
    setEditing({ ...options, selected, config, periods });
  };
  async function commit(change) {
    setBusy(true);
    try {
      const response = await adminFetch(API_BASE_URL + '/api/' + change.path, {
        method: change.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change.body),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        if (result?.code === 'CLOSURE_CHANGED') void read();
        if (result?.code === 'HALL_BLOCK_EXISTS') void reloadVisits({ silent: true });
        const problem = new Error(result?.message || '');
        problem.code = result?.code;
        throw problem;
      }
      if (change.path === 'restaurant-closure') {
        if (
          typeof result?.enabled !== 'boolean' ||
          (supportsMultiple && result.additionalPeriods?.length !== change.body.additionalPeriods.length)
        ) {
          void read();
          throw new Error(t('Проверете запазените периоди.', 'Check the saved periods.', 'Проверьте сохранённые периоды.'));
        }
        ++sequence.current;
        setConfig(result);
        setFailure(false);
      } else if (change.path.startsWith('seasonal-zones/')) {
        if (!Array.isArray(result?.closedAreas)) {
          void reloadZones();
          throw new Error();
        }
        updateZones(result);
      } else {
        await reloadVisits({ silent: true });
      }
      if (change.date) setPicked(change.date);
      setEditing(null);
      setNotice(change.success);
    } finally {
      setBusy(false);
    }
  }
  const wholeClosed = !!period || !openCount;
  const status = wholeClosed
    ? t('Затворено', 'Closed', 'Закрыто')
    : blocks.length
      ? t('По график', 'Time blocks', 'По расписанию')
      : t('Отворено', 'Open', 'Открыто');
  const msg = t(
    'Проверете връзката. Данните не са актуални.',
    'Some data could not be refreshed.',
    'Не все данные удалось обновить.'
  );
  return (
    <main className="av" data-availability="" data-admin-swipe-lock="true">
      <header className="av-heading">
        <button className="av-icon" type="button" aria-label={t('Назад', 'Back', 'Назад')} onClick={onBack}>
          <Glyph name="back" />
        </button>
        <h1>{t('Зали и затваряния', 'Areas & closures', 'Залы и закрытия')}</h1>
        <button
          type="button"
          className="av-primary"
          data-new-closure=""
          aria-label={labels.add}
          disabled={!actions}
          onClick={() => edit({ mode: !supportsMultiple && periods.length ? 'hours' : 'period' })}
        >
          <Glyph name="add" />
          <span className="av-expanded">{labels.add}</span>
          <span className="av-compact">{t('Ново', 'Add', 'Добавить')}</span>
        </button>
      </header>
      {notice && (
        <div role="status" className="av-flash">
          <Glyph name="check" />
          {notice}
        </div>
      )}
      {(error || !visitsReady) && (
        <div role="alert" className="av-warning">
          {msg}
          <button
            type="button"
            className="av-text"
            onClick={() => {
              void read();
              void reloadZones();
              void reloadVisits({ silent: true });
            }}
          >
            {t('Обнови', 'Refresh', 'Обновить')}
          </button>
        </div>
      )}
      {!ready && !error && (
        <div role="status" className="av-blank">
          {t('Зареждане…', 'Loading…', 'Загрузка…')}
        </div>
      )}
      <div className="av-split">
        <MonthView
          labels={labels}
          today={today}
          index={index}
          selected={selected}
          select={setPicked}
          periods={active}
          visitsReady={visitsReady}
        />
        <div className="av-side">
          <section className="av-panel av-detail">
            <div className="av-pair">
              <div>
                <p className="av-kicker">
                  {selected === today ? t('Днес · ', 'Today · ', 'Сегодня · ') : ''}
                  {labels.weekday(selected)}
                </p>
                <h2>{labels.day(selected)}</h2>
              </div>
              {ready && (
                <span className={'av-status ' + (wholeClosed ? 'av-red' : blocks.length ? 'av-gold' : 'av-mint')}>
                  <i className="av-dot" />
                  {status}
                </span>
              )}
            </div>
            <div className="av-totals">
              {visitsReady && guests.length > 0 ? (
                <button type="button" data-show-visits="" onClick={() => edit({ mode: 'visits' })}>
                  <strong>
                    {guests.length}
                    <Glyph name="right" size={17} />
                  </strong>
                  {labels.bookings}
                </button>
              ) : (
                <span>
                  <strong>{visitsReady ? 0 : '–'}</strong>
                  {labels.bookings}
                </span>
              )}
              <span>
                <strong>{visitsReady ? guestCount(guests) : '–'}</strong>
                {labels.guests}
              </span>
              <span>
                <strong>{ready ? openCount + '/' + zones.length : '–'}</strong>
                {t('По сезон', 'In season', 'В сезоне')}
              </span>
            </div>
            {period && (
              <button
                type="button"
                className="av-focus av-red"
                disabled={!actions}
                onClick={() => edit({ mode: 'period', i: periods.indexOf(period) })}
              >
                <Glyph name="calendar" />
                <span>{dateRange(period, labels)}</span>
                <Glyph name="edit" size={17} />
              </button>
            )}
            {blocks.map((block) => (
              <button
                type="button"
                className="av-focus av-gold"
                key={block.id}
                disabled={!actions}
                onClick={() => edit({ mode: 'unblock', block })}
              >
                <Glyph name="clock" />
                <span>
                  {zones.find((z) => z.id === block.area)?.label || labels.whole} · {block.reservedTime}
                </span>
                <Glyph name="right" />
              </button>
            ))}
            {!period && (
              <button
                type="button"
                className="av-quick"
                disabled={!actions || selected < today || !openCount}
                onClick={() => edit({ mode: 'hours' })}
              >
                <Glyph name="clock" size={18} />
                {t('Блокирай по часове', 'Block by time', 'Закрыть по часам')}
                <Glyph name="arrow" size={17} />
              </button>
            )}
          </section>
          <section className="av-panel av-season">
            <header>
              <h2>{labels.season}</h2>
              <span>{t('В сила сега', 'In effect now', 'Действует сейчас')}</span>
            </header>
            {zones.map((zone) => {
              const hidden = closedAreas.includes(zone.id);
              return (
                <button
                  type="button"
                  className="av-zone"
                  key={zone.id}
                  data-season={zone.id}
                  disabled={!actions}
                  aria-label={
                    zone.label +
                    ' · ' +
                    (hidden
                      ? t('Отвори зоната', 'Show area', 'Открыть зал')
                      : t('Скрий за сезона', 'Hide for season', 'Скрыть на сезон'))
                  }
                  onClick={() => edit({ mode: 'season', zone, closed: !hidden })}
                >
                  <span className="av-glyph">
                    <Glyph name={zoneIcon(zone)} />
                  </span>
                  <span>
                    <strong>{zone.label}</strong>
                    <small>
                      {labels.tables(zone.tables.length)} ·{' '}
                      {labels.seats(zone.tables.reduce((sum, row) => sum + Number(row.seats || 0), 0))}
                    </small>
                  </span>
                  {ready && (
                    <span className={hidden ? 'av-gold' : 'av-mint'}>
                      <i className="av-dot" />
                      {hidden ? t('Скрита', 'Hidden', 'Скрыто') : t('Видима', 'Visible', 'Открыто')}
                    </span>
                  )}
                  <Glyph name="right" size={17} />
                </button>
              );
            })}
          </section>
        </div>
      </div>
      {config && (
        <Agenda {...{ labels, periods, enabled, index, actions, today, edit, zones, supportsMultiple }} select={setPicked} />
      )}
      {editing && (
        <AvailabilityDialog
          {...{ editing, today, zones, closedAreas, index, labels, supportsMultiple, visitsReady, busy, commit }}
          dismiss={() => !busy && setEditing(null)}
          ready={ready}
        />
      )}
    </main>
  );
}
