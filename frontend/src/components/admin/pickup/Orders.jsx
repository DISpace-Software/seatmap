import { declineReasons } from './history.js';
import { useLayoutEffect, useRef, useState } from 'react';
import { pickupRequest, usePickupData } from './api.js';
import { asCents, euros, quote } from './logic.js';
import { Confirm, Loading, Problem } from './shared.jsx';
import { useDraft } from './useDraft.js';

const nextStatus = { pending: 'accepted', accepted: 'ready', ready: 'completed' };
const isOpen = order => Boolean(nextStatus[order.status]);
const slot = order => order.date + 'T' + order.time;
const filters = ['active', 'groups', 'pending', 'accepted', 'ready', 'closed'];
const matches = (order, filter) => filter === 'active' ? isOpen(order)
  : filter === 'groups' ? !!order.group
  : filter === 'closed' ? !isOpen(order) : filter === order.status;

// Print only the packing slips. Keep contacts and the rest of the queue off paper.
function printPacking(order) {
  const frame = document.createElement('iframe');
  frame.title = order.number;
  frame.style.cssText = 'position:fixed;left:-10000px;width:1px;height:1px;border:0';
  document.body.append(frame);
  const doc = frame.contentDocument;
  const style = doc.createElement('style');
  style.textContent = 'body{font:14px system-ui;margin:0}section{break-inside:avoid;border:1px dashed;padding:12px;margin:6px;white-space:pre-line;overflow-wrap:anywhere}strong{display:block;font-size:19px}';
  doc.head.append(style);
  for (const person of order.group.people) {
    const slip = doc.createElement('section');
    const heading = doc.createElement('strong');
    heading.textContent = person.name;
    slip.append(heading, '#' + order.number + ' · ' + order.time + ' · ' + order.group.title,
      ...person.items.map(item => '\n' + item.quantity + ' × ' + item.name), '\n' + person.note);
    doc.body.append(slip);
  }
  frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once:true });
  setTimeout(() => frame.remove(),120000);
  frame.contentWindow.print();
}

function Contact({ order, t }) {
  const mailStatus = order.status === 'pending' ? (order.emailRequested ? 'requested' : null) : order.emailStatus;
  const mailText = {
    requested: t('Поискано е потвърждение по имейл', 'Email confirmation requested', 'Гость попросил подтверждение по почте'),
    queued: t('Потвърждението чака изпращане', 'Confirmation queued', 'Письмо в очереди на отправку'),
    sent: t('Потвърждението е изпратено', 'Confirmation sent', 'Письмо отправлено'),
    failed: t('Неуспешно изпращане. Обадете се на госта.', 'Email failed. Call the guest.', 'Не удалось отправить письмо. Позвоните гостю.'),
    cancelled: t('Изпращането е отменено', 'Email cancelled', 'Отправка письма отменена'),
  }[mailStatus];
  return <div className="pk-contact">
    <strong>{order.guestName}</strong>
    <a className="pk-phone" href={'tel:'+order.phone.replace(/[^\d+]/g, '')}>
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M5 3h4l2 5-3 2c1.6 3.2 3.5 5.2 6.5 6.4l2-3 4.5 2V20c0 1-1 1.5-2 1.5C10 20.7 3.3 14 2.5 5.2 2.5 4 3.5 3 5 3Z"/>
      </svg>
      {order.phone}
    </a>
    {order.email && <div className="pk-email" data-email-status={mailStatus}>
      <a href={'mailto:' + encodeURIComponent(order.email).replace('%40', '@')}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>
        </svg>
        <span>{order.email}</span>
      </a>
      {mailText && <p>{mailText}</p>}
    </div>}
  </div>;
}

function Order({ order, onUpdate, t, language, labels, now, drafts, hidden, stale, focusRef }) {
  const [packing,setPacking] = useState(false);
  const [prices, setPrices] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [reason,setReason] = useState('');
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const step = nextStatus[order.status];
  const pricing = order.needsPricing && order.status === 'pending';
  const amount = quote(order, prices);
  const amountText = minor => euros(minor, language);
  const late = step && slot(order) < now;
  const until = Math.round((Date.parse(slot(order)+'Z') - Date.parse(now+'Z'))/60000);
  const due = ['pending','accepted'].includes(order.status) && until>=0 && until<=15;
  const disabled = busy || stale;
  const advance = {
    accepted: t('Приеми', 'Accept', 'Принять'),
    ready: t('Готова за вземане', 'Mark ready', 'Готов к выдаче'),
    completed: t('Предадена', 'Mark collected', 'Выдан'),
  }[step];
  const decline = t('Откажи', 'Decline', 'Отклонить');
  const confirmDecline = t('Отказ на поръчка', 'Decline order', 'Отмена заказа');
  useDraft(drafts, busy || (pricing && Object.values(prices).some(Boolean)));

  async function change(status) {
    if (disabled) return;
    const acceptQuote = status === 'accepted' && pricing;
    if (acceptQuote && (!confirmed || !amount)) return;
    setDeclining(false);
    setBusy(true);
    setError('');
    try {
      await onUpdate(order, {
        status, expectedStatus: order.status,
        ...(status === 'declined' && reason && { declineReason:reason }),
        ...(acceptQuote && { lunchPrices: amount.lunchPrices, confirmedByPhone: true }),
      });
    } catch (reason) {
      setError(reason.code === 'INVALID_PRICES' ? 'prices' : 'save');
    } finally { setBusy(false); }
  }
  const invalidPrices = t('Въведете цена от 0,01 до 1 000 € за всяка порция.',
    'Enter a unit price from €0.01 to €1,000 per portion.', 'Укажите цену каждой порции от 0,01 до 1 000 €.');
  return <article className="pk-order" data-pickup-order={order.id} data-state={order.status} data-pricing={pricing} hidden={hidden} aria-busy={busy}
    ref={focusRef} data-focused={focusRef ? 'true' : undefined} tabIndex={-1} aria-label={'#'+order.number+' · '+order.guestName}>
    <header className="pk-order-head">
      <div>
        <span className="pk-number">#{order.number}</span>
        <time dateTime={slot(order)}>
          {order.date !== now.slice(0, 10) && <small>{order.date.split('-').reverse().join('.')} </small>}
          {order.time}
        </time>
      </div>
      <div className="pk-state">
        <span className="pk-pill">{labels[order.status]}</span>
        {late && <strong data-pickup-overdue="" className="pk-late">{t('Закъснява','Overdue','Просрочен')} · {Math.abs(until)} {t('мин','min','мин')}</strong>}
        {due && <strong className="pk-late">{t('До вземане','Pickup in','До выдачи')} · {until} {t('мин','min','мин')}</strong>}
      </div>
    </header>
    <Contact order={order} t={t} />
    {order.note && <p className="pk-note">{order.note}</p>}
    <div className="pk-check">
      {order.group && <>
        <strong>{order.group.title} · {order.group.people.length} {t('души','people','чел.')}</strong>
        <div className="pk-filters">
          <button type="button" aria-pressed={!packing} onClick={()=>setPacking(false)}>{t('По ястия','By dish','По блюдам')}</button>
          <button type="button" aria-pressed={packing} onClick={()=>setPacking(true)}>{t('Опаковане','Pack by name','По именам')}</button>
        </div>
        {packing && <button type="button" onClick={()=>printPacking(order)}>{t('Печат на етикети','Print labels','Печать этикеток')}</button>}
        {packing ? order.group.people.map(p=><section className="pk-note" key={p.name}>
          <strong>{p.name}</strong>
          {p.items.map(i=><div key={i.key}>{i.quantity} × {i.name}</div>)}
          {p.note && <b>{p.note}</b>}
        </section>) : order.group.people.filter(p=>p.note).map(p=>
          <p className="pk-note" key={p.name}>{p.name} · {p.items.map(i=>i.name).join(', ')} — {p.note}</p>)}
      </>}
      {!packing && <ul className="pk-items">
        {order.items.map(item => {
          const input = pricing && item.priceMinor == null;
          const value = prices[item.key] ?? '';
          const price = item.priceMinor ?? asCents(value);
          return <li key={item.key}>
            <div className="pk-row">
              <b>{item.quantity}×</b>
              <div className="pk-dish">
                {item.key.startsWith('lunch:') && !order.group && <small>{t('От снимката', 'From lunch photo', 'С фото обеда')}</small>}
                {item.name}
              </div>
              <span>{price == null ? '—' : amountText(item.quantity * price)}</span>
            </div>
            {input && <label className="pk-unit">
              {t('За порция', 'Per portion', 'За порцию')}
              <input type="text" inputMode="decimal" autoComplete="off" disabled={disabled}
                data-lunch-price={item.key} aria-label={t('Цена за порция', 'Unit price', 'Цена за порцию')+' · '+item.name}
                placeholder="0,00" value={value} aria-invalid={Boolean(value) && price == null}
                onChange={event => {
                  setPrices({...prices, [item.key]: event.target.value});
                  setConfirmed(false);
                  setError('');
                }} /> €
            </label>}
          </li>;
        })}
      </ul>}
      <div className="pk-amount">
        {!!order.discountPercent && <div>
          <span>{t('Отстъпка', 'Discount', 'Скидка')} · {order.discountPercent}%</span>
          <span>−{amountText((amount || order).discountMinor)}</span>
        </div>}
        <div>
          <span>{!amount ? t('Без обедните ястия', 'Excluding lunch', 'Без стоимости обеда')
            : step ? t('За плащане на място', 'Pay at pickup', 'К оплате при выдаче')
              : t('Общо', 'Total', 'Итого')}</span>
          <strong data-pickup-total="" data-partial={!amount}>{amountText((amount || order).totalMinor)}</strong>
        </div>
      </div>
    </div>
    {pricing && <div className="pk-price-call">
      <p>{t('Обадете се на госта. Уточнете ястията от снимката и крайната сума с отстъпката.',
        'Call the guest to confirm the dishes from the photo and the final total after discount.',
        'Позвоните гостю. Согласуйте блюда с фотографии и итоговую сумму со скидкой.')}</p>
      {Object.values(prices).some(value => value && asCents(value) == null) && <p className="pk-late">{invalidPrices}</p>}
      <label>
        <input type="checkbox" name="confirmedByPhone" disabled={disabled || !amount} checked={confirmed}
          onChange={event => setConfirmed(event.target.checked)} />
        {t('Гостът потвърди по телефона', 'Guest confirmed by phone', 'Гость подтвердил по телефону')}
      </label>
    </div>}
    {error && <Problem t={t} error={error === 'prices' ? invalidPrices : error} />}
    {step && <footer className="pk-row">
      <button type="button" className="pk-cancel" data-pickup-status="declined" disabled={disabled}
        onClick={() => {setReason('');setDeclining(true);}}>{decline}</button>
      <button type="button" className="pk-main" data-pickup-status={step} disabled={disabled || (pricing && (!amount || !confirmed))}
        onClick={() => change(step)}>{busy ? '…' : advance}</button>
    </footer>}
    {declining && <Confirm t={t} title={confirmDecline+' #'+order.number} onCancel={() => setDeclining(false)}
      confirmLabel={decline} onConfirm={() => change('declined')}>
      {order.guestName} · {order.time}. {t('Отказът е окончателен. Уведомете госта по телефона.',
        'This cannot be undone. Please call the guest.', 'Отмену нельзя будет вернуть. Сообщите гостю по телефону.')}
      <label className="ph-reason">{t('Причина за отказ','Reason for declining','Причина отказа')}
        <select name="declineReason" value={reason} onChange={event=>setReason(event.target.value)}>
          <option value="">{t('Не е посочена','Not specified','Не указана')}</option>
          {Object.entries(declineReasons).map(([key,label])=><option key={key} value={key}>{t(...label)}</option>)}
        </select>
      </label>
    </Confirm>}
  </article>;
}

export default function Orders({ adminFetch, t, active, refresh, focusId, focusKey, onOrderChanged, ...shared }) {
  const feed = usePickupData(adminFetch, 'orders', { interval: 10000, paused: !active, refresh: refresh + '/' + focusKey });
  const [view, setView] = useState({ filter: 'active', query: '', focusKey: '', target: null });
  const focusRef = useRef(null);
  const scrolled = useRef('');
  const [notice, setNotice] = useState('');
  if (focusKey && view.focusKey !== focusKey) {
    setView({ filter: 'active', query: '', focusKey, target: focusId });
    setNotice('');
  }
  const target = feed.data?.find?.(row => row.id === view.target);
  const filter = target && !isOpen(target) ? 'closed' : view.filter;
  const { query } = view;
  const browse = change => setView({ ...view, filter, target: null, ...change });
  // Wait for the requested card, including a late first response. Polls must not steal focus again.
  useLayoutEffect(() => {
    const card = focusRef.current;
    if (!active || !card || scrolled.current === view.focusKey) return;
    scrolled.current = view.focusKey;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ behavior: 'instant', block: card.offsetHeight > window.innerHeight * .85 ? 'start' : 'center' });
  }, [active, target?.id, view.focusKey]);
  const labels = {
    groups: t('Групови','Groups','Групповые'),
    active: t('Активни', 'Open', 'Активные'),
    pending: t('Нови', 'New', 'Новые'),
    accepted: t('Приети', 'Accepted', 'Принятые'),
    ready: t('Готови', 'Ready', 'Готовые'),
    closed: t('Приключени', 'Closed', 'Закрытые'),
    completed: t('Предадена', 'Collected', 'Выдан'),
    declined: t('Отказана', 'Declined', 'Отклонён'),
  };
  const statusLabels = {
    ...labels, pending: t('Нова','New','Новый'), accepted: t('Приета','Accepted','Принят'), ready: t('Готова','Ready','Готов'),
  };
  const rows = Array.isArray(feed.data) ? [...feed.data].sort((a, b) => slot(a).localeCompare(slot(b)) * (filter === 'closed' ? -1 : 1)) : [];
  const search = query.trim().toLowerCase().replace(/[\s#]/g, '');
  const match = row => matches(row, filter) && [row.number, row.group?.title, row.guestName, row.phone, row.email].some(value =>
    String(value || '').toLowerCase().replace(/\s/g, '').includes(search));

  async function update(order, body) {
    setNotice('');
    try {
      const updated = await pickupRequest(adminFetch, 'orders/'+encodeURIComponent(order.id), {method: 'PATCH', body});
      if (updated.id !== order.id || updated.status !== body.status) throw new Error('Invalid order response');
      feed.replace(previous => previous?.map(row => row.id === updated.id && row.status === order.status ? updated : row));
      setView(previous => previous.target === updated.id ? { ...previous, target: null } : previous);
      setNotice('#'+updated.number+' · '+statusLabels[updated.status]);
      onOrderChanged?.(updated);
    } catch (error) {
      if (error.status !== 409) throw error;
      setNotice(t('Поръчката вече е променена. Проверете статуса.', 'The order has changed. Check its status.',
        'Заказ уже изменён. Проверьте его статус.'));
      await feed.reload(true);
    }
  }

  return <>
    <div className="pk-queue">
      <div className="pk-filters">
        {filters.map(key => <button key={key} type="button" data-pickup-filter={key} aria-pressed={filter === key}
          onClick={() => browse({ filter: key })}>{labels[key]} <b>{rows.filter(row => matches(row, key)).length}</b></button>)}
      </div>
      <label className="pk-search">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6" />
        </svg>
        <input type="search" autoComplete="off" value={query} onChange={event => browse({ query: event.target.value })}
          placeholder={t('Номер, име, телефон, имейл', 'Order, name, phone or email', 'Номер, имя, телефон, почта')}
          aria-label={t('Търси поръчка', 'Find order', 'Найти заказ')} />
      </label>
    </div>
    {notice && <p role="status" className="pk-notice">{notice}</p>}
    {feed.error && <Problem t={t} error={feed.error} retry={feed.reload} />}
    {!feed.data && !feed.error && <Loading t={t} />}
    {feed.data && !rows.some(match) && <div className="pk-empty">
      <strong>{search || filter !== 'active' ? t('Няма съвпадения', 'No matching orders', 'Нет подходящих заказов')
        : t('Няма активни поръчки', 'No open orders', 'Нет активных заказов')}</strong>
      {search || filter !== 'active'
        ? <button type="button" onClick={() => browse({ filter: 'active', query: '' })}>
          {t('Покажи активните', 'Show open orders', 'Показать активные')}</button>
        : <p>{t('Новите поръчки се появяват автоматично.', 'New orders appear automatically.', 'Новые заказы появятся автоматически.')}</p>}
    </div>}
    <div className="pk-cards">
      {rows.filter(row => isOpen(row) || match(row)).map(order =>
        <Order key={order.id+':'+order.status} order={order} labels={statusLabels} t={t} {...shared}
          focusRef={target?.id === order.id ? focusRef : undefined} hidden={!match(order)} stale={!!feed.error} onUpdate={update} />
      )}
    </div>
  </>;
}
