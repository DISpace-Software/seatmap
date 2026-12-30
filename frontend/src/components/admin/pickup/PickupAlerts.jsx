import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminLocalText } from '../../../i18n/adminText.js';
import { pickupRequest, usePickupData } from './api.js';
import { euros } from './logic.js';
import { PickupIcon } from './PickupBadge.jsx';
import './alerts.css';

// Poll only compact, tenant-scoped IDs. Fetch contact details for one visible
// alert, never for a badge, a background tab or a different restaurant.
export default function PickupAlerts({
  adminFetch,
  restaurant,
  language,
  tenant,
  onPending,
  onAccepted,
  onOpen,
  enabled,
  changed,
  refresh,
}) {
  const summary = usePickupData(adminFetch, 'orders?summary=true', { interval: enabled ? 8000 : 30000, refresh });
  const [delayed, setDelayed] = useState({});
  const [parent, setParent] = useState(() => document.fullscreenElement || document.body);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [notice, setNotice] = useState('');
  const t = (...labels) => adminLocalText(language, ...labels);
  const { data, error, reload, replace } = summary;
  const ids = Array.isArray(data?.pendingIds) ? data.pendingIds : [];
  const id = enabled && visible && ids.find((key) => !delayed[key]);
  const dismiss = useCallback((key) => {
    setDelayed((prev) => ({ ...prev, [key]: Date.now() + 60000 }));
  }, []);
  const remove = useCallback(
    (key) => {
      replace((prev) => {
        if (!prev?.pendingIds?.includes(key)) return prev;
        const pendingIds = prev.pendingIds.filter((item) => item !== key);
        return { pendingIds, pending: pendingIds.length };
      });
      void reload(true);
    },
    [reload, replace]
  );
  useEffect(() => {
    if (changed?.id && changed.status !== 'pending') remove(changed.id);
  }, [changed, remove]);
  useEffect(() => {
    onPending(error ? 0 : data?.pending || 0);
  }, [data?.pending, error, onPending]);
  useEffect(() => {
    const next = Math.min(...Object.values(delayed));
    if (!Number.isFinite(next)) return;
    const timeout = setTimeout(
      () => {
        setDelayed((prev) => Object.fromEntries(Object.entries(prev).filter(([, until]) => until > Date.now())));
      },
      Math.max(0, next - Date.now())
    );
    return () => clearTimeout(timeout);
  }, [delayed]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    const fullscreen = () => setParent(document.fullscreenElement || document.body);
    const visibility = () => setVisible(!document.hidden);
    const message = (event) => {
      if (event.data?.type === 'pickup-refresh' && event.data.tenantId === tenant) void reload(true);
    };
    document.addEventListener('fullscreenchange', fullscreen);
    document.addEventListener('visibilitychange', visibility);
    navigator.serviceWorker?.addEventListener('message', message);
    return () => {
      document.removeEventListener('fullscreenchange', fullscreen);
      document.removeEventListener('visibilitychange', visibility);
      navigator.serviceWorker?.removeEventListener('message', message);
    };
  }, [reload, tenant]);
  if (!id)
    return notice && visible
      ? createPortal(
          <div className="pk-alert pk-alert-result" role="status">
            {notice}
          </div>,
          parent
        )
      : null;
  return createPortal(
    <AlertCard
      key={id}
      {...{ id, adminFetch, t, language, restaurant, remove }}
      pending={ids.length}
      stale={!!error}
      retry={() => reload(true)}
      later={() => dismiss(id)}
      view={() => {
        dismiss(id);
        onOpen(id);
      }}
      finish={(number, conflict) => {
        remove(id);
        onAccepted();
        setNotice(
          '#' +
            number +
            ' · ' +
            (conflict
              ? t('Статусът вече е променен', 'Status already changed', 'Статус уже изменён')
              : t('Приета', 'Accepted', 'Заказ принят'))
        );
      }}
    />,
    parent
  );
}

function AlertCard({ id, adminFetch, t, language, restaurant, pending, stale, retry, remove, later, view, finish }) {
  const path = 'orders/' + encodeURIComponent(id);
  const detail = usePickupData(adminFetch, path);
  const order = detail.data;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    if (order && order.status !== 'pending') remove(id);
  }, [id, order, remove]);
  if (order && order.status !== 'pending') return null;
  if (!order && !detail.error) return null;
  const valid = order?.id === id && Array.isArray(order.items);
  const title = t('Нова поръчка', 'New pickup order', 'Новый заказ');
  const snooze = t('Напомни след 1 минута', 'Remind me in 1 minute', 'Напомнить через минуту');
  const pricing = valid && order.needsPricing;
  async function accept() {
    if (sending.current || !valid || pricing || stale || detail.error) return;
    sending.current = true;
    setBusy(true);
    try {
      const updated = await pickupRequest(adminFetch, path, {
        method: 'PATCH',
        body: { status: 'accepted', expectedStatus: 'pending' },
      });
      if (updated.id !== id || updated.status !== 'accepted') throw new Error();
      finish(order.number, false);
    } catch (reason) {
      if (reason.status === 409) finish(order.number, true);
      else {
        setFailed(true);
        retry();
        void detail.reload(true);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <aside className="pk-alert" data-online-alert="" data-admin-swipe-lock="true" aria-label={title} aria-busy={busy}>
      <header>
        <span className="pk-alert-icon">
          <PickupIcon />
        </span>
        <div role="alert">
          <small>
            {restaurant} · {t('За вкъщи', 'Pickup', 'Самовывоз')}
          </small>
          <h2>
            {title}
            {valid && ' #' + order.number}
          </h2>
        </div>
        <button
          className="pk-alert-snooze"
          type="button"
          disabled={busy}
          onClick={later}
          data-alert-later=""
          title={snooze}
          aria-label={snooze}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          1′
        </button>
      </header>
      {valid && (
        <div className="pk-alert-details">
          <div className="pk-alert-pair">
            <time dateTime={order.date + 'T' + order.time}>
              {order.time} <small>{order.date.split('-').reverse().join('.')}</small>
            </time>
            <strong>
              {pricing
                ? t('Цена по телефона', 'Confirm price by phone', 'Цена по телефону')
                : euros(order.totalMinor, language)}
            </strong>
          </div>
          <div className="pk-alert-pair">
            <b>{order.guestName}</b>
            <a href={'tel:' + order.phone.replace(/[^+0-9]/g, '')}>{order.phone}</a>
          </div>
          <ul>
            {order.items.map((item, i) => (
              <li key={i}>
                <b>{item.quantity} ×</b> {item.name}
              </li>
            ))}
          </ul>
          {order.group && <>
            <strong>{t('Групова поръчка','Group order','Групповой заказ')} · {order.group.title} · {order.group.people.length}</strong>
            {order.group.people.filter(p=>p.note).map(p=>
              <p className="pk-alert-note" key={p.name}>{p.name} · {p.items.map(i=>i.name).join(', ')} — {p.note}</p>)}
          </>}
          {order.note && <p className="pk-alert-note">{order.note}</p>}
          {order.email && <small>{t('Имейл след приемане', 'Email on acceptance', 'Письмо после принятия')}</small>}
        </div>
      )}
      {(stale || detail.error || !valid || failed) && (
        <p role="alert" className="pk-alert-problem">
          {t(
            'Проверете статуса в поръчките.',
            'Check the order status in the queue.',
            'Проверьте статус в очереди заказов.'
          )}
        </p>
      )}
      <footer>
        <button data-alert-open="" type="button" disabled={busy} onClick={view}>
          {t('Преглед', 'View order', 'Открыть')}
          {pending > 1 && ' · ' + pending}
        </button>
        {valid && !pricing && !failed && (
          <button type="button" data-alert-accept="" disabled={busy || stale || !!detail.error} onClick={accept}>
            {busy ? '…' : t('Приеми', 'Accept', 'Принять')}
          </button>
        )}
      </footer>
    </aside>
  );
}
