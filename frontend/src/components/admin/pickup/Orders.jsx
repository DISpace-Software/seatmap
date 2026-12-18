import { useState } from 'react';
import { pickupRequest, usePickupData } from './api.js';
import { asCents, euros, quote } from './logic.js';
import { Confirm, Loading, Problem } from './shared.jsx';
import { useDraft } from './useDraft.js';

const nextStatus = { pending: 'accepted', accepted: 'ready', ready: 'completed' };
const isOpen = order => Boolean(nextStatus[order.status]);
const slot = order => order.date + 'T' + order.time;
const filters = ['active', 'pending', 'accepted', 'ready', 'closed'];
const matches = (order, filter) => filter === 'active' ? isOpen(order)
  : filter === 'closed' ? !isOpen(order) : filter === order.status;

function Order({ order, onUpdate, t, language, labels, now, drafts, hidden, stale }) {
  const [prices, setPrices] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const step = nextStatus[order.status];
  const pricing = order.needsPricing && order.status === 'pending';
  const amount = quote(order, prices);
  const amountText = minor => euros(minor, language);
  const late = step && slot(order) < now;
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
        ...(acceptQuote && { lunchPrices: amount.lunchPrices, confirmedByPhone: true }),
      });
    } catch (reason) {
      setError(reason.code === 'INVALID_PRICES' ? 'prices' : 'save');
    } finally { setBusy(false); }
  }
  const invalidPrices = t('Въведете цена от 0,01 до 1 000 € за всяка порция.',
    'Enter a unit price from €0.01 to €1,000 per portion.', 'Укажите цену каждой порции от 0,01 до 1 000 €.');
  return <article className="pk-order" data-pickup-order={order.id} data-state={order.status} hidden={hidden} aria-busy={busy}>
    <header className="pk-order-head">
      <div>
        <span className="pk-number">#{order.number}</span>
        <time dateTime={slot(order)}>
          {order.date !== now.slice(0, 10) && <small>{order.date.split('-').reverse().join('.')} </small>}
          {order.time}
        </time>
      </div>
      <span className="pk-pill">{labels[order.status]}</span>
      {late && <strong data-pickup-overdue="" className="pk-late">{t('Закъснява', 'Overdue', 'Просрочен')}</strong>}
    </header>
    <div className="pk-contact">
      <strong>{order.guestName}</strong>
      <a href={'tel:'+order.phone.replace(/[^\d+]/g, '')}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M5 3h4l2 5-3 2c1.6 3.2 3.5 5.2 6.5 6.4l2-3 4.5 2V20c0 1-1 1.5-2 1.5C10 20.7 3.3 14 2.5 5.2 2.5 4 3.5 3 5 3Z"/>
        </svg>
        {order.phone}
      </a>
    </div>
    {order.note && <p className="pk-note">{order.note}</p>}
    <ul className="pk-items">
      {order.items.map(item => {
        const input = pricing && item.priceMinor == null;
        const value = prices[item.key] ?? '';
        const price = item.priceMinor ?? asCents(value);
        return <li key={item.key}>
          <div className="pk-row">
            <b>{item.quantity}×</b>
            <div className="pk-dish">
              {item.key.startsWith('lunch:') && <small>{t('От снимката', 'From lunch photo', 'С фото обеда')}</small>}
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
    </ul>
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
        onClick={() => setDeclining(true)}>{decline}</button>
      <button type="button" className="pk-main" data-pickup-status={step} disabled={disabled || (pricing && (!amount || !confirmed))}
        onClick={() => change(step)}>{busy ? '…' : advance}</button>
    </footer>}
    {declining && <Confirm t={t} title={confirmDecline+' #'+order.number} onCancel={() => setDeclining(false)}
      confirmLabel={decline} onConfirm={() => change('declined')}>
      {order.guestName} · {order.time}. {t('Отказът е окончателен. Уведомете госта по телефона.',
        'This cannot be undone. Please call the guest.', 'Отмену нельзя будет вернуть. Сообщите гостю по телефону.')}
    </Confirm>}
  </article>;
}

export default function Orders({ adminFetch, t, active, refresh, ...shared }) {
  const feed = usePickupData(adminFetch, 'orders', { interval: 10000, paused: !active, refresh });
  const [filter, setFilter] = useState('active');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const labels = {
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
  const rows = Array.isArray(feed.data) ? [...feed.data].sort((a, b) => slot(a).localeCompare(slot(b))) : [];
  const search = query.trim().toLowerCase().replace(/[\s#]/g, '');
  const match = row => matches(row, filter) && [row.number, row.guestName, row.phone].some(value =>
    String(value).toLowerCase().replace(/\s/g, '').includes(search));

  async function update(order, body) {
    setNotice('');
    try {
      const updated = await pickupRequest(adminFetch, 'orders/'+encodeURIComponent(order.id), {method: 'PATCH', body});
      if (updated.id !== order.id || updated.status !== body.status) throw new Error('Invalid order response');
      feed.replace(previous => previous?.map(row => row.id === updated.id && row.status === order.status ? updated : row));
      setNotice('#'+updated.number+' · '+statusLabels[updated.status]);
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
          onClick={() => setFilter(key)}>{labels[key]} <b>{rows.filter(row => matches(row, key)).length}</b></button>)}
      </div>
      <input type="search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}
        placeholder={t('Номер, име или телефон', 'Order, name or phone', 'Номер, имя или телефон')}
        aria-label={t('Търси поръчка', 'Find order', 'Найти заказ')} />
    </div>
    {notice && <p role="status" className="pk-notice">{notice}</p>}
    {feed.error && <Problem t={t} error={feed.error} retry={feed.reload} />}
    {!feed.data && !feed.error && <Loading t={t} />}
    {feed.data && !rows.some(match) && <div className="pk-empty">
      <strong>{search || filter !== 'active' ? t('Няма съвпадения', 'No matching orders', 'Нет подходящих заказов')
        : t('Няма активни поръчки', 'No open orders', 'Нет активных заказов')}</strong>
      <p>{t('Новите поръчки се появяват автоматично.', 'New orders appear automatically.', 'Новые заказы появятся автоматически.')}</p>
    </div>}
    <div className="pk-cards">
      {rows.filter(row => isOpen(row) || match(row)).map(order =>
        <Order key={order.id+':'+order.status} order={order} labels={statusLabels} t={t} {...shared}
          hidden={!match(order)} stale={!!feed.error} onUpdate={update} />
      )}
    </div>
  </>;
}
