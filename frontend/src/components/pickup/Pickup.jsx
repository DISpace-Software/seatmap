import { Component, lazy, Suspense } from "react";
import "./entry.css";

const PickupDialog = lazy(() => import("./PickupDialog.jsx"));

function Icon({ lunch }) {
  return <svg viewBox="0 0 32 32" width="31" height="31" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.55" aria-hidden="true">
    {lunch ? <path d="M3 24h26M5 21a11 11 0 0 1 22 0H5ZM16 10V7M14 7h4M10 17q1-3 5-4M7 27h18" />
      : <path d="M6 11h20l2 17H4l2-17Zm5 3V9a5 5 0 0 1 10 0v5M12 19v4m4-4v4m4-4v4" />}
  </svg>;
}

const labels = {
  bg: ["Обедно меню", "Вземи от ресторанта", "Моята поръчка", "Днес", "Виж менюто", "Няма свободен час"],
  en: ["Lunch menu", "Restaurant pickup", "My order", "Today", "View menu", "No times available"],
  ru: ["Обеденное меню", "Забрать в ресторане", "Мой заказ", "Сегодня", "Смотреть меню", "Нет доступного времени"],
};

export function PickupEntry({ pickup, placement }) {
  const { catalog, language, endpoint, order, open } = pickup;
  const [lunch, title, status, today, see, closed] = labels[language] || labels.bg;
  const showLunch = placement !== "hero" && placement !== "delivery" && catalog?.lunch;
  if (!endpoint || (!showLunch && !catalog?.pickupEnabled && !order)) return null;
  const discount = catalog?.discountPercent;
  return <div data-pickup-entry={placement} className={"pk-entry pk-" + pickup.tenant}>
    {showLunch && <button type="button" className="pk-entry-lunch" data-pickup-open="lunch" onClick={() => open("lunch")}>
      <span className="pk-thumb"><img alt="" decoding="async" src={catalog.lunch.photo} /></span>
      <span><strong>{lunch}</strong><small>{today} · {catalog.lunchStart} – {catalog.lunchEnd}</small></span>
      <span aria-hidden="true">↗</span>
    </button>}
    {catalog?.pickupEnabled && <button type="button" data-pickup-open="menu" onClick={() => open("menu")}>
      <Icon /><span><strong>{title}</strong><small>{catalog.slots.length ? see : closed} · {catalog.pickupStart} – {catalog.pickupEnd}</small></span>
      {discount > 0 ? <b>−{discount}%</b> : <span aria-hidden="true">→</span>}
    </button>}
    {order && <button type="button" data-pickup-open="status" onClick={() => open("status")}>
      <Icon lunch /><strong>{status}</strong><span aria-hidden="true">→</span>
    </button>}
  </div>;
}

class OrderBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <a className="pk-loading" href={"tel:" + this.props.phone}>{this.props.phone}</a>;
  }
}

export function PickupLayer({ pickup }) {
  if (!pickup.seen || !pickup.endpoint) return null;
  return <OrderBoundary phone={pickup.phone}>
    <Suspense fallback={<button type="button" className="pk-loading" onClick={pickup.close}>… ×</button>}>
      <PickupDialog pickup={pickup} />
    </Suspense>
  </OrderBoundary>;
}
