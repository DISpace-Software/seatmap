import { useState } from 'react';
import { adminLocalText, mapQuantity } from '../../../i18n/adminText.js';
import { adjacentDay, searchVisits } from '../../../domain/adminMap/shiftSchedule.js';
import { getReservationMinutesFromNow } from '../../../domain/adminMap/liveReservations.js';
import MapOverlay from '../MapOverlay.jsx';
import './shift-tools.css';

function isLate(visit, today, now) {
  return today && !visit.isArrived && getReservationMinutesFromNow(visit, now) <= -10;
}

export function VisitList({ visits, language, onSelect, today, now }) {
  const t = (...labels) => adminLocalText(language, ...labels);
  return (
    <div className="shift-visits">
      {visits.map(visit => {
        const late = isLate(visit, today, now);
        return (
          <button type="button" className="shift-visit" key={visit.id} onClick={() => onSelect(visit.id)}
            data-state={visit.isArrived ? 'seated' : late ? 'late' : 'expected'}>
            <time>{visit.reservedTime}</time>
            <span className="shift-visit-details">
              <strong>{visit.guestName}</strong>
              <span>{visit.tableIds.join(' + ')} · {mapQuantity(language, "guests", visit.guestCount)}
                {visit.isWalkIn ? t(' · На място', ' · Walk-in', ' · Без брони')
                  : visit.bookingOrigin === 'guest' ? t(' · Онлайн', ' · Online', ' · Онлайн') : ''}
              </span>
            </span>
            {visit.isArrived ? <small>{t('Тук', 'Seated', 'За столом')}</small>
              : late ? <small>{t('Закъснява','Late','Опаздывает')}</small> : null}
            <span aria-hidden="true">›</span>
          </button>
        );
      })}
    </div>
  );
}

function VisitSearch({ showTimes, onTimes, visits, language, onSelect, onClose, date, today, now, focusSearch }) {
  const [query, setQuery] = useState('');
  const t = (...labels) => adminLocalText(language, ...labels);
  const [filter, setFilter] = useState('all');
  const matches = searchVisits(visits, query);
  const groups = [
    ['all', t('Всички', 'All', 'Все'), matches],
    ['seated', t('Тук', 'Seated', 'За столом'), matches.filter(visit => visit.isArrived)],
    ['expected', t('Чакаме', 'Expected', 'Ждём'), matches.filter(visit => !visit.isArrived)],
  ];
  if (today) groups.push(['late', t('Закъсняват', 'Late', 'Опаздывают'), matches.filter(visit => isLate(visit, today, now))]);
  const filtered = groups.find(([id]) => id === filter)?.[2] || matches;
  const prompt = t('Име, телефон, маса или час', 'Name, phone, table or time', 'Имя, телефон, стол или время');
  function open(id) {
    onClose();
    onSelect(id);
  }
  return (
    <MapOverlay title={t('Гости на картата', 'Guests on map', 'Гости на карте')} onClose={onClose}>
      <div className="shift-find">
        <div className="shift-find-head">
          <input type="search" data-initial-focus={focusSearch || undefined} placeholder={prompt} aria-label={prompt} value={query} autoComplete="off"
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && filtered.length === 1 && !event.nativeEvent.isComposing) open(filtered[0].id);
            }} />
          <div className="shift-filters" role="group" aria-label={t('Статус', 'Status', 'Статус')}>
            {groups.map(([id, label, rows]) => (
              <button type="button" key={id} data-filter={id} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                {label} <b>{rows.length}</b>
              </button>
            ))}
          </div>
          {onTimes && <button type="button" className="shift-time-toggle" role="switch" aria-checked={showTimes}
            onClick={()=>onTimes(!showTimes)}>
            {t('Следващ час върху масите','Show next booking time on tables','Время следующей брони на столах')}</button>}
          <div role="status">{date.split('-').reverse().join('.')} · {t('Посещения','Visits','Визиты')} {filtered.length} / {visits.length}</div>
        </div>
        {!filtered.length && <p>{t('Няма съвпадения за деня.', 'No matches for this day.', 'За этот день ничего не найдено.')}</p>}
        <VisitList visits={filtered} onSelect={open} language={language} now={now} today={today} />
      </div>
    </MapOverlay>
  );
}

export function ShiftTools({ showTimes, onTimes, language, date, today, now, onDateChange, onSelect, visits, expanded, moving,
  busy, onCancel, stale, onRefresh, outdated }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const t = (...labels) => adminLocalText(language, ...labels);
  const name = t('Дата на картата', 'Map date', 'Дата карты');
  const selectDate = day => onDateChange?.(day === today ? '' : day);
  const find = t('Намери гост', 'Find guest', 'Найти гостя');
  const guest = moving?.bookingOrigin === 'guest';
  return (
    <div className="shift-tools" data-expanded={expanded}>
      {moving ? (
        <div className="shift-moving" data-guest={guest}>
          <div>
            <strong>{moving.guestName} · {moving.tableIds.join(' + ')} · {moving.reservedTime}</strong>
            <span role="status">{outdated
              ? t('Променена резервация · отворете отново', 'Booking changed · reopen to continue', 'Бронь изменилась · откройте заново')
              : guest ? t('Сайт или приложение · съгласувайте с госта', 'Website or app · check with guest', 'Сайт или приложение · уточните у гостя') :
              t('Изберете нова маса', 'Choose another table', 'Выберите другой стол')}</span>
          </div>
          <button type="button" onClick={onCancel} disabled={busy}>{t('Отказ','Cancel','Отмена')}</button>
        </div>
      ) : (
        <div className="shift-calendar">
          <button type="button" aria-label={t('Предишен ден','Previous day','Предыдущий день')}
            onClick={() => selectDate(adjacentDay(date, -1))}>‹</button>
          <input type="date" name={expanded ? 'expandedMapDate' : 'mapDate'} value={date} aria-label={name}
            onChange={event => selectDate(event.target.value)} />
          <button type="button" aria-label={t('Следващ ден','Next day','Следующий день')}
            onClick={() => selectDate(adjacentDay(date, 1))}>›</button>
          <button type="button" aria-pressed={date === today} onClick={() => selectDate(today)}>
            {t('Днес', 'Today', 'Сегодня')}
          </button>
          <button type="button" className="shift-roster-button" onClick={() => setSearchOpen('roster')}
            aria-label={t('Списък с гости', 'Guest list', 'Список гостей')}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M7 5h10M7 10h10M7 15h10M3 5h.2M3 10h.2M3 15h.2" />
            </svg>
            <span>{t('Гости', 'Guests', 'Гости')}</span><b>{visits.length}</b>
          </button>
          <button type="button" aria-label={find} title={find} className="shift-search-button" onClick={() => setSearchOpen('search')}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5" strokeLinecap="round"/>
            </svg>

          </button>
        </div>
      )}
      {stale && <button className="shift-stale" type="button" onClick={onRefresh}>
        {t('Данните не са актуални · Обнови', 'Data may be out of date · Refresh', 'Данные могли устареть · Обновить')}
      </button>}
      {searchOpen && <VisitSearch showTimes={showTimes} onTimes={date>=today ? onTimes:null} focusSearch={searchOpen === 'search'} visits={visits} language={language} onSelect={onSelect} onClose={() => setSearchOpen(false)}
        date={date} today={date === today} now={now} />}
    </div>
  );
}
