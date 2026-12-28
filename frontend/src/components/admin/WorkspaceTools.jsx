import { useState } from 'react';
import { adminLocalText } from '../../i18n/adminText.js';
import { formatEuroAmount } from '../../admin/presentation/formatters.js';
import { getAdminRoleLabel } from '../../admin/presentation/roles.js';

export function GuestPreview({ form, language, event = false }) {
  const t = (...labels) => adminLocalText(language,...labels);
  const [locale,setLocale] = useState('Bg');
  const title = event ? 'title' : 'name';
  const description = event ? 'text' : 'description';
  const photo = event ? form.imageUrls?.[0] : form.imageUrl;
  return <section className="work-preview">
    <div className="work-switch">
      <b>{t('Преглед','Preview','Предпросмотр')}</b>
      {(event ? ['Bg','En'] : ['Bg','En','Ru']).map(code=><button type="button" key={code}
        aria-pressed={locale===code} onClick={()=>setLocale(code)}>{code.toUpperCase()}</button>)}
    </div>
    <div className="work-sample">
      {photo && <img alt="" src={photo} referrerPolicy="no-referrer" loading="lazy"/>}
      <div>
        <small>{event ? form.badge : form.weight}</small>
        <h3>{form[title+locale] || form[title+'Bg'] || '—'}</h3>
        <p>{form[description+locale] || form[description+'Bg']}</p>
        {!event && <strong>{formatEuroAmount(Number(String(form.price).replace(',','.')) || 0)}</strong>}
        {event && form.activeUntilLocal && <small>{form.activeUntilLocal.replace('T',' ')}</small>}
      </div>
    </div>
    {locale!=='Bg' && (!form[title+locale] || (form[description+'Bg'] && !form[description+locale])) &&
      <small>{t('Липсва превод. Показан е българският текст.','Missing translation. Showing Bulgarian text.','Нет перевода. Показан болгарский текст.')}</small>}
  </section>;
}

export function RoleChange({ before, after, language }) {
  if (before===after) return null;
  const t = (...labels)=>adminLocalText(language,...labels);
  return <div className="work-note" role="status">
    <strong>{getAdminRoleLabel(before,language)} → {getAdminRoleLabel(after,language)}</strong>
    <p>{['Kitchen','Bar'].includes(after)
      ? t('Само поръчки за тази станция.','Orders for this station only.','Только заказы этой станции.')
      : after==='Waiter' ? t('Карта, сметки и опашка за вкъщи в Pro.','Pro floor plan, bills and pickup queue.','В Pro доступны зал, счета и очередь самовывоза.')
      : t('Управленски достъп до гости и отчети.','Management access to guests and reports.','Управленческий доступ к клиентам и отчётам.')}</p>
  </div>;
}

export function CapacityReview({ saved, current, reservations, ready, today, language }) {
  const t = (...labels)=>adminLocalText(language,...labels);
  const active = rows=>rows.filter(r=>r.isActive!==false);
  const seats = rows=>active(rows).reduce((n,r)=>n+Number(r.seats || 0),0);
  const ids = new Set(active(current).map(row=>String(row.id)));
  const removed = new Set(active(saved).map(row=>String(row.id)).filter(id=>!ids.has(id)));
  const before = seats(saved), after = seats(current);
  if (!removed.size && before===after) return null;
  const affected = reservations.filter(row=>row.reservedDate>=today && ['Pending','Approved'].includes(row.status) &&
    !row.isNoShow && !row.hasCompletedVisit && row.tableIds?.some(id=>removed.has(String(id))));
  return <div className="work-note" role="status">
    <strong>{t('Места','Seats','Мест')} · {before} → {after}</strong>
    {!!removed.size && <p>{t('Премахнати маси','Removed tables','Убираемые столы')} · {[...removed].join(', ')}</p>}
    {!!removed.size && !ready && <p>{t('Няма актуални данни за резервациите.','Booking data unavailable.','Нет актуальных данных о бронях.')}</p>}
    {!!affected.length && <details><summary>{t('Проверете резервациите','Check bookings','Проверьте брони')} · {affected.length}</summary>
      {affected.map(r=><p key={r.id}>#{r.id} · {r.reservedDate} {r.reservedTime} · {r.tableIds.join(' + ')}</p>)}</details>}
  </div>;
}
