import { useEffect, useState } from 'react';
import { adminLocalText } from '../../../i18n/adminText.js';
import { usePickupData } from './api.js';
import { clock } from './logic.js';
import History from './History.jsx';
import Orders from './Orders.jsx';
import Settings from './Settings.jsx';
import Lunch from './Lunch.jsx';
import { Loading, Problem } from './shared.jsx';
import { PickupBadge } from './PickupBadge.jsx';
import './pickup.css';

const sections = ['orders', 'history', 'statistics', 'lunch', 'settings'];

export default function PickupModule({ adminFetch, language, canEdit, refresh, leaveRef, timeZone, pending, focusOrder, onOrderChanged }) {
  const t = (...labels) => adminLocalText(language, ...labels);
  const focusKey = focusOrder?.id ? focusOrder.id + ':' + focusOrder.seq : '';
  const [navigation, setNavigation] = useState(() => {
    const section = canEdit && !focusKey && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('section') : null;
    return { tab: sections.includes(section) ? section : 'orders', focusKey };
  });
  // An alert changes the visible panel without remounting an unfinished lunch or settings form.
  if (focusKey && focusKey !== navigation.focusKey) setNavigation({ tab: 'orders', focusKey });
  const { tab } = navigation;
  const [lunchOpened, setLunchOpened] = useState(tab === 'lunch');
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== 'pickup') return;
    if (tab === 'orders') url.searchParams.delete('section');
    else url.searchParams.set('section', tab);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [tab]);
  const [drafts] = useState(() => new Set());
  const [instant, setInstant] = useState(Date.now);
  const settings = usePickupData(adminFetch, canEdit ? 'settings' : null);
  const config = settings.data;
  const zone = config?.timeZoneId || timeZone;
  const now = clock(zone, config, settings.updated, instant);
  const discard = t('Изгубвате незапазените промени. Продължавате ли?', 'Discard your unsaved changes?', 'Отменить несохранённые изменения?');

  useEffect(() => {
    leaveRef.current = () => !drafts.size || window.confirm(discard);
    return () => { leaveRef.current = null; };
  }, [leaveRef, drafts, discard]);
  useEffect(() => {
    const tick = () => setInstant(Date.now());
    const timer = window.setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const switchTab = key => {
    setNavigation({ ...navigation, tab: key });
    if (key === 'lunch') setLunchOpened(true);
  };
  const labels = {
    orders: t('Поръчки', 'Orders', 'Заказы'),
    history: t('История','History','История'),
    statistics: t('Статистика','Statistics','Статистика'),
    lunch: t('Обедно меню', 'Lunch menu', 'Обеденное меню'),
    settings: t('Настройки', 'Settings', 'Настройки'),
    pickup: t('За вкъщи', 'Pickup', 'Самовывоз'),
    off: t('Изключено', 'Off', 'Выключено'),
  };
  const shared = { t, adminFetch, drafts, discard, now, language };
  return <section className="pk-admin" data-admin-swipe-lock="true" aria-label={labels.pickup}>
    {canEdit && <nav aria-label={labels.pickup} className="pk-tabs">
      {sections.map(key =>
        <button key={key} type="button" aria-pressed={tab === key} data-pickup-tab={key} onClick={() => switchTab(key)}>
          {labels[key]}
          {key === 'orders' && tab !== key && <PickupBadge pending={pending} language={language} />}
        </button>
      )}
    </nav>}
    {canEdit && settings.error && <Problem t={t} error={settings.error} retry={settings.reload} />}
    {canEdit && !config && !settings.error && <Loading t={t} />}
    {tab === 'orders' && config && <div className="pk-services">
      {['pickup', 'lunch'].map(key => (
        <button type="button" key={key} onClick={() => switchTab('settings')} data-enabled={config[key+'Enabled']}>
          <span>{labels[key]}</span>
          <strong>{config[key+'Enabled'] ? config[key+'Start']+' – '+config[key+'End'] : labels.off}</strong>
          <span aria-hidden="true">›</span>
        </button>
      ))}
    </div>}
    <div hidden={tab !== 'orders'}>
      <Orders {...shared} active={tab === 'orders'} refresh={refresh} focusKey={focusKey}
        focusId={focusOrder?.id} onOrderChanged={onOrderChanged} />
    </div>
    {canEdit && (tab === 'history' || tab === 'statistics') &&
      <History {...shared} zone={zone} stats={tab === 'statistics'} />}
    {canEdit && config && <>
      <div hidden={tab !== 'lunch'}>
        {lunchOpened && <Lunch {...shared} config={config} onSettings={() => switchTab('settings')} />}
      </div>
      <div hidden={tab !== 'settings'}>
        <Settings {...shared} settings={settings} zone={zone} />
      </div>
    </>}
  </section>;
}
