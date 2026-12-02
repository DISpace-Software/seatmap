import { clockTime } from "../i18n/dateTime.js";
import { demoText } from "../i18n/demoText.js";
import { tr, locale, formatNumber } from "../i18n/messages.js";
import React, { useEffect, useState } from "react";
import { Button, Badge, Field, Form, Section, Metric, Empty } from "./ui.jsx";
import {
  civilDate,
  minutesWorked,
  monthTotals,
  localStamp,
} from "../domain/timekeeping.js";
const amount = (cents) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "EUR",
  }).format(cents / 100);
const duration = (minutes) =>
  tr("{0} ч {1} мин", [Math.floor(minutes / 60), Math.floor(minutes % 60)]);
export function Timekeeping({ state, actor, dispatch }) {
  const [now, setNow] = useState(new Date().toISOString());
  const [month, setMonth] = useState(civilDate(now).slice(0, 7));
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => clearInterval(timer);
  }, []);
  const self = state.people.find((p) => p.name === actor.name);
  const entries = state.timeEntries || [],
    rates = state.payRates || [];
  const active = entries.find((x) => x.person === self.id && !x.end);
  const onBreak = active?.breaks.some((b) => !b.end);
  const personal = entries.filter((x) => x.person === self.id);
  const total = monthTotals(entries, self.id, month);
  const planned = (state.schedule || [])
    .filter((s) => s.person === self.id && s.date.startsWith(month))
    .reduce(
      (n, s) =>
        n +
        (Number(s.end.slice(0, 2)) * 60 +
          Number(s.end.slice(3)) -
          Number(s.start.slice(0, 2)) * 60 -
          Number(s.start.slice(3))) /
          60,
      0,
    );
  const currentRate = rates
    .filter((r) => r.person === self.id && r.from <= civilDate(now))
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  const monthEntries = entries.filter(
    (e) =>
      (actor.isOwner || e.person === self.id) &&
      (civilDate(e.start).slice(0, 7) === month ||
        (e.end && civilDate(e.end).slice(0, 7) === month)),
  );
  const reviewing = entries.find((e) => e.id === selected);
  return (
    <>
      <Section
        title={tr("Моя работа сегодня")}
        aside={
          <Badge tone={active ? "green" : "purple"}>
            {tr(active ? (onBreak ? "Перерыв" : "Смена идёт") : "Не на смене")}
          </Badge>
        }
      >
        <div className="clock-panel">
          <div>
            <strong>
              {tr(
                active
                  ? duration(minutesWorked(active, now))
                  : "Готовы начать?",
              )}
            </strong>
            <p className="muted">
              {tr(
                active
                  ? `Начало ${clockTime(active.start)} · ${civilDate(active.start)}`
                  : "Отметьте фактическое начало работы. График сам не запускает таймер.",
              )}
            </p>
          </div>
          <div className="stage-actions">
            {!active ? (
              <Button
                variant="primary"
                onClick={() => dispatch("time.start", {})}
              >
                {tr("Начать работу")}
              </Button>
            ) : (
              <>
                <Button
                  onClick={() =>
                    dispatch(onBreak ? "time.resume" : "time.break", {})
                  }
                >
                  {tr(onBreak ? "Вернуться к работе" : "Начать перерыв")}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (
                      window.confirm(
                        tr(
                          "Завершить текущую смену и передать часы на проверку?",
                        ),
                      )
                    )
                      dispatch("time.stop", {});
                  }}
                >
                  {tr("Закончить работу")}
                </Button>
              </>
            )}
          </div>
        </div>
        <p className="hint">
          {tr(
            "Перерывы не оплачиваются. Время ресторана: София. После завершения часы проверяет владелец.",
          )}
        </p>
        {active && minutesWorked(active, now) > 16 * 60 && (
          <p className="notice">
            {tr(
              "Смена открыта больше 16 рабочих часов. Проверьте, не забыта ли отметка окончания.",
            )}
          </p>
        )}
      </Section>
      <div className="toolbar">
        <Field
          label={tr("Месяц расчёта")}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <Badge>{tr("Предварительные начисления · EUR")}</Badge>
      </div>
      <div className="metrics">
        <Metric
          label={tr("Мои часы по графику")}
          value={formatNumber(planned, 1)}
          detail={tr("План, не основание для начисления")}
          icon="calendar"
        />
        <Metric
          label={tr("Подтверждённые часы")}
          value={formatNumber(total.hours, 2)}
          detail={tr("{0} смен ожидают проверки", [
            personal.filter(
              (e) =>
                e.status === "pending" && civilDate(e.start).startsWith(month),
            ).length,
          ])}
          icon="check"
        />
        <Metric
          label={tr("Мои начисления")}
          value={amount(total.amount)}
          detail={tr(
            currentRate
              ? `Текущая ставка ${amount(currentRate.cents)}/ч`
              : "Ставка ещё не задана",
          )}
          icon="wallet"
        />
      </div>
      <p className="notice">
        {tr(
          "Это расчёт по подтверждённому времени × ставке. Сумма не означает выплату или зарплату на руки: налоги, удержания, сверхурочные коэффициенты, отпуска и премии здесь пока не рассчитываются.",
        )}
      </p>
      {actor.isOwner && (
        <>
          <Section title={tr("Начисления команды")}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{tr("Сотрудник")}</th>
                    <th>{tr("Ставка сейчас")}</th>
                    <th>{tr("Часы подтверждены")}</th>
                    <th>{tr("Начислено")}</th>
                    <th>{tr("Ожидает проверки")}</th>
                  </tr>
                </thead>
                <tbody>
                  {state.people.map((p) => {
                    const t = monthTotals(entries, p.id, month);
                    return (
                      <tr key={p.id}>
                        <td>{demoText(p, "name")}</td>
                        <td>
                          {tr(
                            (() => {
                              const rate = rates
                                .filter(
                                  (r) =>
                                    r.person === p.id &&
                                    r.from <= civilDate(now),
                                )
                                .sort((a, b) =>
                                  b.from.localeCompare(a.from),
                                )[0];
                              return rate
                                ? `${amount(rate.cents)}/ч`
                                : "Не задана";
                            })(),
                          )}
                        </td>
                        <td>{formatNumber(t.hours, 2)}</td>
                        <td>{amount(t.amount)}</td>
                        <td>
                          {
                            entries.filter(
                              (e) =>
                                e.person === p.id &&
                                e.status === "pending" &&
                                civilDate(e.start).startsWith(month),
                            ).length
                          }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
          <details className="panel">
            <summary>{tr("Часовые ставки сотрудников")}</summary>
            <p className="hint">
              {tr(
                "Новая ставка действует с выбранной даты. Уже подтверждённые начисления сохраняют свою ставку. Для пересчёта запись нужно исправить и подтвердить заново.",
              )}
            </p>
            <Form
              submit={tr("Добавить ставку")}
              onSubmit={(p) => dispatch("rate.set", p)}
            >
              <div className="form-grid">
                <Field label={tr("Сотрудник")}>
                  <select name="person">
                    {state.people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {demoText(p, "name")}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label={tr("EUR в час")}
                  name="rate"
                  type="number"
                  min="0.01"
                  max="10000"
                  step="0.01"
                  required
                />
                <Field
                  label={tr("Действует с")}
                  name="from"
                  type="date"
                  defaultValue={`${month}-01`}
                  required
                />
              </div>
            </Form>
            {rates.map((r) => (
              <p key={r.id}>
                {state.people.find((p) => p.id === r.person)?.name} ·{" "}
                {amount(r.cents)}
                {tr("/ч · с")} {tr(r.from)}
              </p>
            ))}
          </details>
        </>
      )}
      <Section title={tr(actor.isOwner ? "Табель команды" : "Мой табель")}>
        {!monthEntries.length && <Empty />}
        {monthEntries
          .slice()
          .reverse()
          .map((e) => (
            <article className="time-entry" key={e.id}>
              <div>
                <strong>
                  {state.people.find((p) => p.id === e.person)?.name} ·{" "}
                  {civilDate(e.start)}
                </strong>
                <p>
                  {clockTime(e.start)} — {tr(e.end ? clockTime(e.end) : "идёт")}{" "}
                  · {duration(minutesWorked(e, now))}
                </p>
                <small>
                  {tr("План:")}{" "}
                  {tr(
                    e.planned
                      ? `${e.planned.start}–${e.planned.end}`
                      : "вне графика",
                  )}{" "}
                  {tr("· Перерыв:")} {(e.breaks || []).length}
                </small>
              </div>
              <Badge tone={e.status === "approved" ? "green" : "orange"}>
                {tr(
                  e.status === "approved"
                    ? "Подтверждено"
                    : e.status === "pending"
                      ? "На проверке"
                      : "Открыта",
                )}
              </Badge>
              {actor.isOwner && (
                <Button
                  onClick={() => setSelected(selected === e.id ? null : e.id)}
                >
                  {tr("Проверить")}
                </Button>
              )}
            </article>
          ))}
      </Section>
      {actor.isOwner && reviewing && (
        <Section key={reviewing.id} title={tr("Проверка записи")}>
          <p>
            {state.people.find((p) => p.id === reviewing.person)?.name} ·{" "}
            {civilDate(reviewing.start)} ·{" "}
            {duration(minutesWorked(reviewing, now))}
          </p>
          {reviewing.status === "pending" && (
            <Form
              submit={tr("Подтвердить часы и начисление")}
              onSubmit={(p) => {
                if (dispatch("time.approve", { ...p, id: reviewing.id }))
                  setSelected(null);
              }}
            >
              <Field
                label={tr("Пояснение при расхождении с графиком")}
                name="reason"
                placeholder={tr("Например: согласована дополнительная работа")}
              />
            </Form>
          )}
          <details>
            <summary>{tr("Исправить время с указанием причины")}</summary>
            <p className="hint">
              {tr(
                "Время ресторана — София. Исходная запись останется в истории. Открытый перерыв нужно сначала завершить.",
              )}
            </p>
            <Form
              submit={tr("Сохранить исправление")}
              onSubmit={(p) => {
                if (dispatch("time.correct", { ...p, id: reviewing.id }))
                  setSelected(null);
              }}
            >
              <Field
                label={tr("Начало")}
                name="start"
                type="datetime-local"
                defaultValue={localStamp(reviewing.start)}
                required
              />
              <Field
                label={tr("Окончание")}
                name="end"
                type="datetime-local"
                defaultValue={localStamp(reviewing.end || now)}
                required
              />
              <Field label={tr("Причина исправления")} name="reason" required />
            </Form>
          </details>
          {!!reviewing.history?.length && (
            <p className="hint">
              {tr("Исправлений в истории:")} {reviewing.history.length}
              {tr(". Предыдущие значения сохранены в экспорте данных.")}
            </p>
          )}
        </Section>
      )}
    </>
  );
}
