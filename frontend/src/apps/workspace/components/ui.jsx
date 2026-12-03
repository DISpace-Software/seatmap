import { tr } from "../i18n/messages.js";
import React, { useEffect, useRef } from "react";
const paths = {
  urgent: "M12 3 2 21h20L12 3z M12 9v5 M12 18h.01",
  high: "m6 13 6-6 6 6 M12 7v14 M6 7l6-5 6 5",
  normal: "M5 9h14 M5 15h14",
  low: "M12 3v16 M6 13l6 6 6-6",
  message: "M3 3h18v14H8l-5 4V3z M7 7h10 M7 11h7",
  kitchen: "M5 10a4 4 0 0 1 1-8 5 5 0 0 1 8 0 4 4 0 1 1 5 8v10H5z M5 15h14",
  bar: "M3 3h18L12 12 3 3z M12 12v9 M7 21h10",
  blocked: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M5 5l14 14",

  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3z",
  board: "M3 4h5v16H3z M10 4h5v10h-5z M17 4h4v13h-4z",
  cart: "M3 3h2l3 12h10l3-9H6 M9 21h.01 M18 21h.01",
  box: "m3 7 9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",
  wallet: "M3 6h18v14H3z M3 6V3h14 M15 10h6v6h-6z",
  team: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4",
  doc: "M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6",
  tool: "m14 6 4 4 3-3a7 7 0 0 1-9 9l-7 6-3-3 7-7A7 7 0 0 1 18 3z",
  calendar: "M3 5h18v16H3z M7 2v6 M17 2v6 M3 11h18",
  chart: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  search: "M21 21l-6-6 M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14",
  plus: "M12 5v14 M5 12h14",
  arrow: "M5 12h14 M14 7l5 5-5 5",
  check: "m5 12 4 4L19 6",
  clock: "M12 8v5l3 2 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20",
  close: "m6 6 12 12 M18 6 6 18",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M9 21h6",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1",
  chevron: "m9 5 7 7-7 7",
  settings: "M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 15v6h16v-6",
};
export function Icon({ name, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.doc} />
    </svg>
  );
}
export function Button({ children, variant = "", icon, ...props }) {
  return (
    <button className={`button ${variant}`} {...props}>
      {icon && <Icon name={icon} size={17} />}
      {children}
    </button>
  );
}
export function Badge({ children, tone = "neutral" }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Avatar({ name }) {
  return (
    <span className="avatar" title={name}>
      {name.slice(0, 1)}
    </span>
  );
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <Icon name="check" size={28} />
      <h3>{tr("Здесь всё спокойно")}</h3>
      <p>{tr(children || "Нет записей по выбранным условиям.")}</p>
    </div>
  );
}
export function Field({ label, children, ...props }) {
  return (
    <label className="field">
      <span>{tr(label)}</span>
      {children || <input {...props} />}
    </label>
  );
}
export function Form({ onSubmit, children, submit = "Сохранить", disabled = false }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) onSubmit(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {children}
      <div className="form-footer">
        <Button variant="primary" type="submit" icon="check" disabled={disabled}>
          {tr(submit)}
        </Button>
      </div>
    </form>
  );
}
export function Drawer({ title, subtitle, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const old = document.activeElement;
    ref.current.showModal();
    return () => {
      old?.focus?.();
    };
  }, []);
  return (
    <dialog
      className="drawer"
      aria-label={tr(title)}
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="drawer-inner">
        <header>
          <div>
            <span className="eyebrow">EKIPO</span>
            <h2>{tr(title)}</h2>
            {subtitle && <p>{tr(subtitle)}</p>}
          </div>
          <button
            className="icon-button"
            aria-label={tr("Закрыть")}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="drawer-body">{children}</div>
      </div>
    </dialog>
  );
}
export function Section({ title, aside, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      <div className="section-head">
        <h2>{tr(title)}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
export function Metric({ label, value, detail, icon, tone = "" }) {
  return (
    <div className={`metric ${tone}`}>
      <div className="metric-label">
        {tr(label)}
        <Icon name={icon} />
      </div>
      <strong>{value}</strong>
      <span>{tr(detail)}</span>
    </div>
  );
}
