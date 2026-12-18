import { usePickupData } from './api.js';
import { adminLocalText } from '../../../i18n/adminText.js';

export function PickupBadge({ adminFetch, language, refresh }) {
  const { data, error } = usePickupData(adminFetch, 'orders?summary=true', { interval: 30000, refresh });
  if (error || !(data?.pending > 0)) return null;
  return <b data-pickup-pending="" className="ml-2 inline-flex min-w-6 justify-center rounded-full bg-[#94e6c6] px-1.5 py-0.5 text-xs font-bold text-[#103b2e]" aria-live="polite">
    <span className="sr-only">{adminLocalText(language, 'Нови поръчки', 'New orders', 'Новые заказы')} </span>
    {data.pending}
  </b>;
}

export function PickupIcon() {
  return <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="M5 8h14l1.5 11.5A1.5 1.5 0 0 1 19 21H5a1.5 1.5 0 0 1-1.5-1.5L5 8Z"/>
    <path d="M8.5 10V6.5a3.5 3.5 0 1 1 7 0V10M9 15l2 2 4-4"/>
  </svg>;
}
