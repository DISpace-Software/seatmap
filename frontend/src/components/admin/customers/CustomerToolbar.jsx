import React from "react";
import { adminLocalText } from "../../../i18n/adminText.js";
import { customerSummary } from "../../../domain/customers/customerActivity.js";
import "./customer-toolbar.css";

export default function CustomerToolbar({ customers, mode, period, changePeriod, sort, changeSort, language, status, onRefresh }) {
  const t = (...labels) => adminLocalText(language, ...labels);
  const [expanded, setExpanded] = React.useState(false);
  const summary = React.useMemo(() => customerSummary(customers), [customers]);
  const loading = status === "loading" || status === "idle";
  const metrics = [
    ["visits", t("Посещения", "Visits", "Визиты"), summary.visits],
    ["attendance", t("Посещаемост", "Attendance", "Явка"), summary.attendanceRate == null ? "—" : summary.attendanceRate + "%"],
    ["noShow", t("Неявявания", "No-shows", "Неявки"), summary.noShow],
    ["guestCancelled", t("Отказ от гост", "Guest cancelled", "Отменил гость"), summary.guestCancelled],
    ["adminCancelled", t("Отказ от екипа", "Staff cancelled", "Отменил сотрудник"), summary.adminCancelled],
    ["deleted", t("Изтрити", "Deleted", "Удалённые"), summary.deleted],
  ];
  return (
    <section className="customer-tools" aria-busy={loading}>
      <div className="customer-controls">
        {mode !== "birthdays" && (
          <label>{t("Период", "Period", "Период")}
            <select name="customerPeriod" value={period} onChange={event => changePeriod(event.target.value)}>
              <option value="all">{t("За цялото време", "All time", "За всё время")}</option>
              <option value="today">{t("Днес", "Today", "Сегодня")}</option>
              <option value="week">{t("7 дни", "7 days", "7 дней")}</option>
              <option value="month">{t("30 дни", "30 days", "30 дней")}</option>
            </select>
          </label>
        )}
        <label>{t("Подреждане", "Sort by", "Сортировка")}
          <select name="customerSort" value={sort} onChange={event => changeSort(event.target.value)}>
            <option value="visits">{t("Посещения", "Most visits", "По визитам")}</option>
            <option value="recent">{t("Скорошни", "Recent", "Недавние")}</option>
            <option value="new">{t("Нови", "Newest", "Новые")}</option>
            <option value="name">{t("По име", "Name", "По имени")}</option>
            <option value="birthday">{t("Рожден ден", "Birthdays", "Дни рождения")}</option>
          </select>
        </label>
        <button type="button" disabled={loading} onClick={onRefresh}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 6v6h-6M20 12a8 8 0 1 0-2 5"/></svg>
          <span className="sr-only">{loading ? t("Зареждане…", "Loading…", "Загрузка…") : t("Обнови", "Refresh", "Обновить")}</span>
        </button>
      </div>
      {status === "error" && <p role="alert">{t("Неуспешно обновяване. Опитайте отново.", "Could not refresh. Try again.", "Данные не обновились. Попробуйте ещё раз.")}</p>}
      {(status === "ready" || customers.length > 0) && <>
        <button type="button" className="customer-stats-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t("Гости", "Guests", "Гости")} · {customers.length}&emsp;{metrics[0][1]} · {summary.visits}&emsp;{metrics[1][1]} · {metrics[1][2]}
          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
        </button>
        <dl className="customer-metrics" data-expanded={expanded}>
          {metrics.map(([key, label, value]) => <div data-crm-metric={key} key={key}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <div className="customer-caption">
          <span>{t("Гости", "Guests", "Гости")} <b>{customers.length}</b>
            {period !== "all" && <> · {t("Нови", "New", "Новые")} <b>{summary.added}</b></>}
          </span>
          <span>{t("Посещаемостта включва само отбелязани посещения и неявявания.", "Attendance uses only recorded visits and no-shows.", "Явка — доля визитов среди отмеченных визитов и неявок.")}</span>
        </div>
      </>}
    </section>
  );
}
