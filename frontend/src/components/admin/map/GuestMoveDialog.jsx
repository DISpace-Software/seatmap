import './shift-tools.css';
import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getMapModalPortalTarget } from '../../../domain/adminMap/mapInteraction.js';
import { getZoneName } from '../../../domain/reservations/floorPlanNames.js';
import { adminLocalText, mapQuantity } from '../../../i18n/adminText.js';

export default function GuestMoveDialog({ request, language, zones, onAnswer }) {
  const dialog = useRef(null);
  const keep = useRef(null);
  const title = useId();
  const description = useId();
  const { reservation, target, conflict } = request;
  const t = (...labels) => adminLocalText(language, ...labels);
  const bookings = conflict && mapQuantity(language, 'bookings', conflict.conflictingReservationIds.length);
  const zone = area => getZoneName(zones.find(item => item.id === area), language) || area;

  // Use the browser top layer also when the map itself is a modal on iPad.
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    keep.current.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="guest-move-dialog" data-same-time-dialog={conflict ? "" : undefined} aria-labelledby={title} aria-describedby={description}
      onCancel={event => { event.preventDefault(); onAnswer(false); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); onAnswer(false); }
      }}
      onClick={event => { event.stopPropagation(); if (event.target === dialog.current) onAnswer(false); }}>
      <div>
        <div className="shift-eyebrow">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M12 3 2 21h20L12 3ZM12 9v5m0 2v2" strokeLinejoin="round"/>
          </svg>
          {conflict ? t('Съвпадение на часа', 'Same start time', 'Совпадение по времени')
            : t('Онлайн резервация', 'Online booking', 'Онлайн-бронирование')}
        </div>
        {conflict ? <>
          <h2 id={title}>{t('Още една резервация за същия час?', 'Book the same table at the same time?', 'Ещё одна бронь на это же время?')}</h2>
          <div className="guest-move-identity">
            <strong>{t('Маса', 'Table', 'Стол')} {conflict.tableIds.join(' + ')} · {conflict.reservedTime}</strong>
            <span>{target.reservedDate.split('-').reverse().join('.')} · {target.guestName}</span>
          </div>
          <p id={description}>{t(
            `За този час вече има ${bookings}. Всички резервации ще останат в сила.`,
            `You already have ${bookings} at this time. All bookings will be kept.`,
            `На это время уже есть ${bookings}. Все брони сохранятся.`
          )}</p>
          <div className="guest-move-actions">
            <button type="button" ref={keep} data-same-time-cancel="" onClick={() => onAnswer(false)}>
              {t('Назад', 'Go back', 'Назад')}
            </button>
            <button type="button" data-same-time-confirm="" onClick={() => onAnswer(true)}>
              {t('Да, запази', 'Save anyway', 'Да, сохранить')}
            </button>
          </div>
        </> : <>
        <h2 id={title}>{t('Да променим ли масата?', 'Change the assigned table?', 'Перенести бронь на другой стол?')}</h2>
        <p id={description}>{t(
          'Гостът е избрал конкретна маса през сайта или приложението. Уточнете промяната с него.',
          'The guest selected a specific table on the website or in the app. Check the change with them.',
          'Гость выбрал конкретный стол на сайте или в приложении. Согласуйте с ним перенос.'
        )}</p>
        <div className="guest-move-identity">
          <strong>{reservation.guestName}</strong>
          <span>{reservation.reservedDate.split('-').reverse().join('.')} · {reservation.reservedTime} · {mapQuantity(language, "guests", reservation.guestCount)}</span>
        </div>
        <div className="guest-move-compare">
          <div><small>{t('Сега','Current','Сейчас')}</small><strong>{reservation.tableIds.join(' + ')}</strong><span>{zone(reservation.area)}</span></div>
          <span aria-hidden="true">→</span>
          <div><small>{t('След промяната','After move','После переноса')}</small><strong>{target.tableIds.join(' + ')}</strong><span>{zone(target.area)}</span></div>
        </div>
        {(target.reservedDate !== reservation.reservedDate || target.reservedTime !== reservation.reservedTime || target.guestCount !== reservation.guestCount) &&
          <p>{t('Нови данни', 'New details', 'Новые данные')} · {target.reservedDate.split('-').reverse().join('.')} · {target.reservedTime} · {mapQuantity(language, "guests", target.guestCount)}</p>}
        <div className="guest-move-actions">
          <button type="button" ref={keep} onClick={() => onAnswer(false)}>{t('Назад', 'Go back', 'Назад')}</button>
          <button type="button" onClick={() => onAnswer(true)}>{t('Да, премести', 'Yes, move', 'Да, перенести')}</button>
        </div>
        </>}
      </div>
    </dialog>, getMapModalPortalTarget(document)
  );
}
