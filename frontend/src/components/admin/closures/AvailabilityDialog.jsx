import { useLayoutEffect, useRef, useState } from 'react';
import { adminReservationTimes } from '../../../domain/reservations/tableConfig.js';
import { buildTimeRange } from '../../../domain/reservations/hallBlockRules.js';
import {
  affectedVisits,
  overlappingBlocks,
  shiftDay,
  validatePeriod,
} from '../../../domain/reservations/closureSchedule.js';
import { dateRange, guestCount, inPeriod, tableIds, zoneIcon } from './display.js';
import Glyph from './Glyph.jsx';

function VisitImpact({ rows, labels, visitsReady }) {
  const { t } = labels;
  if (!visitsReady)
    return (
      <p className="av-warning">
        {t('Броят на резервациите не е потвърден.', 'Booking count unavailable.', 'Количество броней не подтверждено.')}
      </p>
    );
  if (!rows.length)
    return (
      <p className="av-safe">
        <Glyph name="check" size={17} />
        {t('Няма резервации в избрания период.', 'No bookings in this period.', 'На этот период броней нет.')}
      </p>
    );
  return (
    <details className="av-impact" open={rows.length<=3}>
      <summary>
        {labels.bookings} · {rows.length} / {labels.guests} · {guestCount(rows)}
      </summary>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <span>
              {labels.short(row.reservedDate)} · {row.reservedTime}
            </span>
            <b>{row.guestName}</b>
            <span>{row.tableIds?.join(' + ')}</span>
          </li>
        ))}
      </ul>
      <p>
        {t(
          'Гостите не получават автоматично известие.',
          'Guests will not be contacted automatically.',
          'Автоматических сообщений гостям не будет.'
        )}
      </p>
    </details>
  );
}

function PeriodForm({ draft, patch, labels, today, editing }) {
  const { t } = labels;
  const [preview, setPreview] = useState(false);
  const [template, setTemplate] = useState('');
  const reopen = shiftDay(draft.endDate, 1);
  const presetText = (value, end) => {
    const after = shiftDay(end, 1);
    const reason = { holiday: 'за празниците', event: 'за частно събитие', repair: 'за ремонт' }[value];
    return (
      'Уважаеми гости,\nРесторантът ще бъде затворен ' +
      reason +
      '.' +
      (after ? '\nОчакваме ви отново на ' + after.split('-').reverse().join('.') + ' г.' : '')
    );
  };
  function changeDates(next) {
    const changed = { ...next };
    if (template) changed.message = presetText(template, next.endDate || draft.endDate);
    patch(changed);
  }
  return (
    <>
      <div className="av-fields">
        <label>
          {t('От дата', 'From', 'С даты')}
          <input
            type="date"
            name="startDate"
            value={draft.startDate}
            min={editing ? undefined : today}
            onChange={(e) => {
              const date = e.target.value;
              changeDates({
                startDate: date,
                ...(date > draft.endDate || draft.startDate === draft.endDate ? { endDate: date } : {}),
              });
            }}
          />
        </label>
        <label>
          {t('До включително', 'Through', 'До включительно')}
          <input
            type="date"
            name="endDate"
            value={draft.endDate}
            min={draft.startDate}
            onChange={(e) => changeDates({ endDate: e.target.value })}
          />
        </label>
      </div>
      {draft.startDate && reopen && draft.endDate >= draft.startDate && (
        <div className="av-reopen">
          <Glyph name="calendar" size={17} />
          <div>
            {dateRange(draft, labels)}
            <br />
            {t('Отваряне на', 'Reopens on', 'Открытие')} {labels.full(reopen)}
          </div>
        </div>
      )}
      <div className="av-pair">
        <label htmlFor="av-message">{t('Съобщение за гостите', 'Guest notice', 'Сообщение для гостей')}</label>
        <button type="button" className="av-text" disabled={!draft.message.trim()} onClick={() => setPreview(!preview)}>
          {preview ? labels.edit : t('Преглед', 'Preview', 'Предпросмотр')}
        </button>
      </div>
      {preview ? (
        <div className="av-preview">
          <p>{draft.message}</p>
          <strong>
            {t('Резервирай от', 'Book from', 'Бронировать с')} {labels.short(reopen)}
          </strong>
        </div>
      ) : (
        <>
          <textarea
            id="av-message"
            name="message"
            rows="4"
            value={draft.message}
            placeholder={t(
              'Какво да виждат гостите на сайта?',
              'What should guests see on the website?',
              'Что увидят гости на сайте?'
            )}
            onChange={(event) => {
              setTemplate('');
              patch({ message: event.target.value });
            }}
          />
          {(!draft.message.trim() || template) && (
            <div className="av-presets">
              <span>{t('Шаблон', 'BG text', 'Текст на BG')}</span>
              {[
                ['holiday', t('Празници', 'Holidays', 'Праздники')],
                ['event', t('Събитие', 'Event', 'Мероприятие')],
                ['repair', t('Ремонт', 'Renovation', 'Ремонт')],
              ].map(([key, title]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={key === template}
                  onClick={() => {
                    setTemplate(key);
                    patch({ message: presetText(key, draft.endDate) });
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function HoursForm({ draft, patch, labels, zones, today, closedAreas }) {
  const { t } = labels;
  return (
    <>
      <div className="av-areas">
        {zones
          .filter((z) => !closedAreas.includes(z.id))
          .map((z) => (
            <button
              type="button"
              key={z.id}
              data-area={z.id}
              aria-pressed={z.id === draft.area}
              disabled={!z.tables.length}
              onClick={() => patch({ area: z.id })}
            >
              <Glyph name={zoneIcon(z)} size={18} />
              {z.label}
            </button>
          ))}
      </div>
      <label>
        {t('Дата', 'Date', 'Дата')}
        <input
          type="date"
          name="reservedDate"
          min={today}
          value={draft.reservedDate}
          onChange={(e) => patch({ reservedDate: e.target.value })}
        />
      </label>
      <div className="av-fields">
        {['startTime', 'endTime'].map((key) => (
          <label key={key}>
            {key === 'startTime' ? t('От', 'From', 'С') : t('До включително', 'Through', 'До включительно')}
            <select name={key} value={draft[key]} onChange={(e) => patch({ [key]: e.target.value })}>
              {adminReservationTimes.map((time) => (
                <option key={time}>{time}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="av-presets">
        {[
          [t('Цял ден', 'All day', 'Весь день'), '10:00', '23:00'],
          [t('Обяд', 'Lunch', 'Обед'), '11:30', '15:00'],
          [t('Вечеря', 'Dinner', 'Ужин'), '18:00', '23:00'],
        ].map(([label, startTime, endTime]) => (
          <button
            type="button"
            key={label}
            aria-pressed={draft.startTime === startTime && draft.endTime === endTime}
            onClick={() => patch({ startTime, endTime })}
          >
            {label}
          </button>
        ))}
      </div>
      <label>
        {t('Бележка за екипа', 'Staff note', 'Заметка для команды')}
        <input
          type="text"
          name="note"
          value={draft.note}
          placeholder={t('По желание', 'Optional', 'Необязательно')}
          onChange={(e) => patch({ note: e.target.value })}
        />
      </label>
    </>
  );
}

export default function AvailabilityDialog({
  editing,
  today,
  zones,
  closedAreas,
  index,
  labels,
  supportsMultiple,
  visitsReady,
  busy,
  commit,
  dismiss,
  ready,
}) {
  const { t } = labels;
  const ref = useRef(null);
  const inFlight = useRef(false);
  const { selected, config, periods, i, zone, closed, block, copy } = editing;
  const original = periods[i];
  const [mode, setMode] = useState(editing.mode);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [dirty, setDirty] = useState(false);
  const day = selected;
  const copiedTimes = copy?.reservedTime?.split(' - ');
  const [draft, setDraft] = useState(() => ({
    startDate: original?.startDate || day,
    endDate: original?.endDate || day,
    message: original?.message || copy?.message || '',
    reservedDate: day,
    area: copy?.area || '',
    note: copy?.notes === 'Admin block' ? '' : copy?.notes || '',
    startTime: copiedTimes?.[0] || '18:00',
    endTime: copiedTimes?.at(-1) || '23:00',
  }));
  function patch(changes) {
    setDirty(true);
    setError('');
    setDraft((prev) => ({ ...prev, ...changes }));
  }
  useLayoutEffect(() => {
    const dialog = ref.current;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = prev;
    };
  }, []);
  useLayoutEffect(() => {
    if (!dirty && !busy) return;
    const protect = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty, busy]);

  const all = { id: 'all', label: labels.whole, tables: zones.flatMap((z) => z.tables) };
  const areas = [all, ...zones];
  const area = areas.find((z) => z.id === draft.area);
  const ids = area ? tableIds(area) : [];
  const others = periods.filter((_, key) => key !== i);
  const creating = mode === 'hours' || mode === 'period';
  const adding = creating && !original;
  const overlap = mode === 'hours' ? overlappingBlocks(index, { ...draft, tableIds: ids }) : [];
  const closedDay = config.enabled && periods.some((p) => inPeriod(draft.reservedDate, p));
  const periodError = validatePeriod(draft, others);
  const invalid = {
    date: t('Изберете валидни дати.', 'Select valid dates.', 'Выберите корректные даты.'),
    order: t('Краят е преди началото.', 'The end precedes the start.', 'Окончание раньше начала.'),
    overlap: t(
      'Тези дати се застъпват с друг период. Редактирайте го в графика.',
      'These dates overlap another closure. Edit it in the schedule.',
      'Даты пересекаются с другим периодом. Откройте его в расписании.'
    ),
    adjacent: t(
      'Съседни дати. Удължете съществуващия период.',
      'Extend the adjoining closure instead.',
      'Соседние даты. Продлите существующий период.'
    ),
    message: t(
      'Напишете съобщение или изберете шаблон.',
      'Write a notice or choose a template.',
      'Напишите сообщение или выберите шаблон.'
    ),
  };
  const problem =
    mode === 'period'
      ? invalid[periodError] ||
        ((!original && draft.startDate < today) || draft.endDate < today
          ? t('Изберете бъдещ период.', 'Select a current or future period.', 'Выберите текущий или будущий период.')
          : '')
      : mode === 'hours'
        ? !draft.reservedDate || draft.reservedDate < today
          ? invalid.date
          : closedDay
            ? t(
                'Ресторантът е затворен на тази дата.',
                'The restaurant is closed on that date.',
                'В этот день ресторан закрыт.'
              )
            : draft.startTime > draft.endTime
              ? invalid.order
              : !ids.length || closedAreas.includes(draft.area)
                ? t('Изберете отворена зона.', 'Select an open area.', 'Выберите открытый зал.')
                : ''
        : '';
  const activating = mode === 'toggle' && !config.enabled;
  const impact =
    mode === 'season' && closed
      ? affectedVisits(index, { startDate: today, area: zone.id })
      : mode === 'period'
        ? affectedVisits(index, { startDate: draft.startDate, endDate: draft.endDate })
        : mode === 'hours' && ids.length
          ? affectedVisits(index, { ...draft, startDate: draft.reservedDate, endDate: draft.reservedDate, tableIds: ids })
          : activating
            ? [...new Map(periods.flatMap((p) => affectedVisits(index, p)).map(row=>[row.id,row])).values()]
            : null;
  const toggleLabel = config.enabled ? labels.pause : labels.resume;
  const newLabel = t('Запази', 'Save', 'Сохранить');
  const sector = closed ? t('Скрий зоната', 'Hide area', 'Скрыть зал') : t('Отвори зоната', 'Reopen area', 'Открыть зал');
  const action = {
    season: sector,
    toggle: toggleLabel,
    unblock: labels.unblock,
    remove: labels.remove,
    period: newLabel,
    hours: t('Блокирай', 'Block', 'Заблокировать'),
  }[mode];
  const title =
    mode === 'visits'
      ? labels.bookings + ' · ' + labels.full(selected)
      : creating
        ? original
          ? t('Промяна на период', 'Edit closure', 'Изменение периода')
          : labels.add
        : action;
  const willEnable = !periods.length || config.enabled;
  const stale = t(
    'Друг администратор промени графика. Копирайте текста си и отворете обновения период.',
    'Another administrator changed the schedule. Copy your text and reopen the updated period.',
    'Другой администратор изменил расписание. Скопируйте свой текст и откройте обновлённый период.'
  );
  function change() {
    if (mode === 'hours')
      return {
        method: 'POST',
        path: 'reservations/block',
        date: draft.reservedDate,
        body: {
          area: draft.area,
          tableIds: ids,
          reservedDate: draft.reservedDate,
          times: buildTimeRange(draft.startTime, draft.endTime),
          note: draft.note.trim(),
        },
        success: t('Блокировката е запазена.', 'Time block saved.', 'Блокировка сохранена.'),
      };
    if (mode === 'season')
      return {
        method: 'PUT',
        path: 'seasonal-zones/' + encodeURIComponent(zone.id),
        body: { closed },
        success:
          zone.label +
          ' · ' +
          (closed
            ? t('Сезонно затворена', 'Hidden for the season', 'Закрыт на сезон')
            : t('Отворена', 'Reopened', 'Открыт')),
      };
    if (mode === 'unblock')
      return {
        method: 'PATCH',
        path: 'reservations/blocks/' + block.id + '/unblock',
        success: t('Блокировката е премахната.', 'Block removed.', 'Блокировка снята.'),
      };
    const updated = mode === 'toggle' ? [...periods] : [...others];
    if (mode === 'period')
      updated.push({ startDate: draft.startDate, endDate: draft.endDate, message: draft.message.trim() });
    const [first, ...extra] = updated.sort((a, b) => a.startDate.localeCompare(b.startDate));
    return {
      method: 'PUT',
      path: 'restaurant-closure',
      date: mode === 'period' ? draft.startDate : null,
      body: {
        ...first,
        enabled: mode === 'toggle' ? !config.enabled : willEnable,
        revision: config.revision,
        ...(supportsMultiple ? { additionalPeriods: extra } : {}),
      },
      success: t('Графикът е обновен.', 'Schedule updated.', 'Расписание обновлено.'),
    };
  }
  async function save(e) {
    e.preventDefault();
    if (mode === 'visits' || inFlight.current || problem || conflict || !ready || busy) return;
    inFlight.current = true;
    setError('');
    try {
      await commit(change());
    } catch (failure) {
      setConflict(failure.code === 'CLOSURE_CHANGED');
      setError(
        failure.code === 'CLOSURE_CHANGED'
          ? stale
          : failure.code === 'HALL_BLOCK_EXISTS'
            ? t('Тази блокировка вече съществува.', 'This time block already exists.', 'Такая блокировка уже есть.')
            : failure.message ||
              t(
                'Не получихме потвърждение. Обновете графика.',
                'No confirmation. Refresh the schedule.',
                'Нет подтверждения. Обновите расписание.'
              )
      );
    } finally {
      inFlight.current = false;
    }
  }
  return (
    <dialog
      ref={ref}
      className="av-dialog"
      data-admin-swipe-lock="true"
      aria-labelledby="av-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <form onSubmit={save} noValidate>
        <header>
          <h2 id="av-title">{title}</h2>
          <button
            type="button"
            aria-label={labels.close}
            className="av-icon"
            data-dismiss=""
            disabled={busy}
            onClick={dismiss}
          >
            <Glyph name="close" />
          </button>
        </header>
        <div className="av-body">
          <fieldset disabled={busy}>
            {adding && (
              <div className="av-tabs">
                {['period', 'hours'].map((option) => (
                  <button
                    type="button"
                    key={option}
                    data-mode={option}
                    aria-pressed={mode === option}
                    disabled={option === 'period' && !supportsMultiple && periods.length > 0}
                    onClick={() => {
                      setMode(option);
                      setError('');
                    }}
                  >
                    <Glyph name={option === 'hours' ? 'clock' : 'calendar'} size={18} />
                    {labels[option]}
                  </button>
                ))}
              </div>
            )}
            {mode === 'visits' && (
              <ul className="av-guest-list">
                {[...(index.visits.get(selected) || [])]
                  .sort((a, b) => a.reservedTime.localeCompare(b.reservedTime))
                  .map((row) => (
                    <li key={row.id}>
                      <time>{row.reservedTime}</time>
                      <div>
                        <strong>{row.guestName}</strong>
                        <small>
                          {zones.find((z) => z.id === row.area)?.label || row.area} · {t('Маси', 'Tables', 'Столы')}{' '}
                          {row.tableIds?.join(' + ') || '—'}
                        </small>
                      </div>
                      <span>
                        <Glyph name="guests" size={17} />
                        {row.guestCount}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
            {mode === 'period' && (
              <>
                <p>
                  {labels.whole} · {t('Сайт и приложение', 'Website and app', 'Сайт и приложение')}
                </p>
                <PeriodForm {...{ draft, patch, labels, today }} editing={!!original} />
                {(copy ||
                  (original &&
                    draft.message === original.message &&
                    (draft.startDate !== original.startDate || draft.endDate !== original.endDate))) && (
                  <p className="av-warning">
                    {t(
                      'Проверете датите в съобщението за гостите.',
                      'Check dates in the guest notice.',
                      'Проверьте даты в сообщении для гостей.'
                    )}
                  </p>
                )}
                {!willEnable && (
                  <p className="av-warning">
                    {t(
                      'Записът ще остане на пауза. Активирайте периодите от графика.',
                      'Saved paused. Activate periods in the schedule.',
                      'Период останется на паузе. Включите периоды в расписании.'
                    )}
                  </p>
                )}
              </>
            )}
            {mode === 'hours' && (
              <>
                <HoursForm {...{ draft, patch, labels, today, closedAreas }} zones={areas} />
                {!!ids.length && (
                  <p>
                    {labels.full(draft.reservedDate)} · {draft.startTime} – {draft.endTime} · {labels.tables(ids.length)}
                  </p>
                )}
                {overlap.length > 0 && (
                  <p className="av-warning">
                    {t('Има застъпване', 'Overlapping blocks', 'Пересекающиеся блокировки')} ·{' '}
                    {overlap.map((row) => row.reservedTime).join(', ')}
                  </p>
                )}
              </>
            )}
            {mode === 'season' && (
              <>
                <h3>{zone.label}</h3>
                <p>
                  {closed
                    ? t(
                        'Скрива зоната веднага от сайта, приложението и картата, докато не я отворите отново.',
                        'Hides this area immediately from the site, app and floor plan until reopened.',
                        'Зал сразу исчезнет с сайта, из приложения и с карты до ручного открытия.'
                      )
                    : t(
                        'Зоната ще се вижда отново веднага. Планираните затваряния остават в сила.',
                        'Shows this area immediately. Scheduled closures still apply.',
                        'Зал сразу станет видимым. Запланированные закрытия останутся в силе.'
                      )}
                </p>
              </>
            )}
            {mode === 'unblock' && (
              <>
                <h3>{areas.find((z) => z.id === block.area)?.label || block.area}</h3>
                <p>
                  {labels.full(block.reservedDate)} · {block.reservedTime}
                </p>
                <p>
                  {t(
                    'Премахва само тази часова блокировка.',
                    'Only this time block will be removed.',
                    'Снимается только эта блокировка по времени.'
                  )}
                </p>
                <p>
                  {t('Маси', 'Tables', 'Столы')} · {block.tableIds.join(', ')}
                </p>
              </>
            )}
            {(mode === 'toggle' || mode === 'remove') && (
              <>
                <p>
                  {mode === 'remove'
                    ? t(
                        'Премахва периода от графика.',
                        'This period will be removed.',
                        'Этот период будет удалён из расписания.'
                      )
                    : activating
                      ? t(
                          'Включва затварянето и съобщенията за всички периоди.',
                          'Enables closures and notices for all periods.',
                          'Закрытия и уведомления включатся для всех периодов.'
                        )
                      : t(
                          'Възобновява онлайн резервациите за тези дати. Запазва графика.',
                          'Resumes online bookings for these dates. The schedule is kept.',
                          'Онлайн-бронирование возобновится на эти даты. Расписание сохранится.'
                        )}
                </p>
                {(original ? [original] : periods).map((p) => (
                  <h3 key={p.startDate}>{dateRange(p, labels)}</h3>
                ))}
              </>
            )}
            {impact && <VisitImpact rows={impact} {...{ labels, visitsReady }} />}
          </fieldset>
        </div>
        {mode !== 'visits' && (
          <footer>
            {(conflict || error || problem || !ready) && (
              <p role="alert">
                {conflict
                  ? stale
                  : error || problem || t('Обновете графика.', 'Refresh the schedule.', 'Обновите расписание.')}
              </p>
            )}
            <div className="av-actions">
              <button type="button" className="av-secondary" onClick={dismiss} disabled={busy}>
                {t('Отказ', 'Cancel', 'Отмена')}
              </button>
              <button type="submit" className="av-primary" data-commit="" disabled={!!problem || busy || conflict || !ready}>
                {busy ? '…' : action}
              </button>
            </div>
            <small className={impact?.length && visitsReady ? 'av-count-warning' : undefined}>
              {!!impact?.length && visitsReady && (
                <strong>
                  {labels.bookings} · {impact.length} · {labels.guests} · {guestCount(impact)}
                  <br />
                </strong>
              )}
              {t('Съществуващите резервации се запазват.', 'Existing bookings are kept.', 'Действующие брони сохранятся.')}
            </small>
          </footer>
        )}
      </form>
    </dialog>
  );
}
