import { activityText } from "../i18n/activityText.js";
import { demoText } from "../i18n/demoText.js";
import { tr, locale } from "../i18n/messages.js";
import React, { useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  Field,
  Form,
  Icon,
  Metric,
  Section,
} from "./ui.jsx";
import { money } from "../i18n/money.js";
import { stages } from "../i18n/statusLabels.js";
import { localDate } from "../data/seed.js";
import { TaskCard } from "./Tasks.jsx";
export function Today({ state, actor, open, navigate }) {
  const tasks = state.tasks.filter(
    (t) =>
      t.status !== "done" &&
      (actor.role === "manager" || t.owner === actor.name),
  );
  const review = tasks.filter((t) => t.status === "review");
  const deliveries = state.orders.filter((o) =>
    ["ordered", "partial"].includes(o.status),
  );
  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">{tr("ОБЗОР СМЕНЫ")}</span>
          <h2>
            {tr(actor.role === "manager" ? "Работа ресторана" : "Мои задачи")}
            <br />
            <em>{tr(actor.role === "manager" ? "Сегодня" : "На сегодня")}</em>
          </h2>
          <p>
            {tr("Задачи на сегодня: {0}", [
              tasks.filter((t) => t.due <= localDate()).length,
            ])}
            {actor.role === "manager" && (
              <> · {tr("Ожидаемые поставки: {0}", [deliveries.length])}</>
            )}
            <br />
            {" "}{tr("Задачи, поставки и ответственные.")}
          </p>
          <Button variant="dark" icon="arrow" onClick={() => navigate("tasks")}>
            {tr("Открыть задачи")}
          </Button>
        </div>
      </div>
      <div className="metrics">
        <Metric
          label={tr("Задачи на сегодня")}
          value={tasks.filter((t) => t.due <= localDate()).length}
          detail={tr("{0} требуют внимания по сроку", [
            tasks.filter((t) => t.due < localDate()).length,
          ])}
          icon="board"
        />
        {actor.role === "manager" ? (
          <>
            <Metric
              label={tr("Поставки в работе")}
              value={deliveries.length}
              detail={tr("Контроль заказа и приёмки")}
              icon="box"
            />
            <Metric
              label={tr("На проверке")}
              value={review.length}
              detail={tr("Команда ждёт вашего решения")}
              icon="check"
            />
            <Metric
              label={tr("Низкий остаток")}
              value={state.products.filter((p) => p.stock < p.min).length}
              detail={tr("Позиции для пополнения")}
              icon="cart"
              tone="warning"
            />
          </>
        ) : (
          <Metric
            label={tr("Выполнено мной")}
            value={
              state.tasks.filter(
                (t) => t.owner === actor.name && t.status === "done",
              ).length
            }
            detail={tr("Подтверждённые задачи")}
            icon="check"
          />
        )}
      </div>
      <div className="dashboard-grid">
        <Section
          title={tr("В фокусе сегодня")}
          aside={
            <button className="text-button" onClick={() => navigate("tasks")}>
              {tr("Все задачи")} <Icon name="arrow" size={15} />
            </button>
          }
        >
          <div className="focus-grid">
            {tasks.slice(0, 4).map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                onClick={() => open("task", t.id)}
              />
            ))}
          </div>
          {!tasks.length && <Empty />}
        </Section>
        <Section
          title={tr("Команда и смены сегодня")}
          aside={
            <Badge tone="green">
              {
                new Set(
                  (state.schedule || [])
                    .filter((s) => s.date === localDate())
                    .map((s) => s.person),
                ).size
              }{" "}
              {tr("на смене")}
            </Badge>
          }
        >
          {state.people.map((p) => (
            <div className="person-row" key={p.id}>
              <Avatar name={p.name} />
              <div className="grow">
                <strong>{demoText(p, "name")}</strong>
                <small>{tr(p.role)}</small>
              </div>
              <span>
                {tr(
                  (state.schedule || [])
                    .filter((s) => s.person === p.id && s.date === localDate())
                    .map((s) => `${s.start}–${s.end}`)
                    .join(", ") || "Смена не назначена",
                )}
              </span>
            </div>
          ))}
          <Button variant="wide" onClick={() => navigate("team")}>
            {tr("Открыть смену")} <Icon name="arrow" size={16} />
          </Button>
        </Section>
        <Section
          title={tr("Передача смены")}
          aside={
            <Button icon="plus" onClick={() => open("handover")}>
              {tr("Запись")}
            </Button>
          }
        >
          {state.handover.slice(0, 2).map((h) => (
            <div className="handover" key={h.id}>
              <Badge tone={h.ack ? "green" : "orange"}>
                {tr(h.ack ? "Принято" : "Нужно прочитать")}
              </Badge>
              <p>{demoText(h, "text")}</p>
              <small>
                {h.author} ·{" "}
                {new Date(h.at).toLocaleTimeString(locale(), {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </div>
          ))}
        </Section>
        <Section title={tr("Последние действия")}>
          <Activity state={state} limit={4} />
        </Section>
      </div>
    </>
  );
}
export function Activity({ state, limit = 20 }) {
  return (
    <div className="activity">
      {state.activity.slice(0, limit).map((a) => (
        <div key={a.id}>
          <i />
          <div>
            <strong>{activityText(a)}</strong>
            <small>
              {a.actor} ·{" "}
              {new Date(a.at).toLocaleTimeString(locale(), {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          </div>
        </div>
      ))}
    </div>
  );
}
export function Stock({ state, open, query }) {
  return (
    <>
      <div className="notice">
        <Icon name="box" />
        {tr(
          "Остатки меняются только через приёмку и списание. Все движения сохраняются в журнале.",
        )}
      </div>
      <Section title={tr("Остатки продуктов")}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{tr("Продукт")}</th>
                <th>{tr("На складе")}</th>
                <th>{tr("Минимум")}</th>
                <th>{tr("Состояние")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.products
                .filter((p) =>
                  p.name.toLowerCase().includes(query.toLowerCase()),
                )
                .map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{demoText(p, "name")}</strong>
                      <small>{tr(p.category)}</small>
                    </td>
                    <td>
                      <strong>
                        {p.stock} {tr(p.unit)}
                      </strong>
                    </td>
                    <td>
                      {p.min} {tr(p.unit)}
                    </td>
                    <td>
                      <Badge tone={p.stock < p.min ? "orange" : "green"}>
                        {tr(p.stock < p.min ? "Нужно пополнить" : "В норме")}
                      </Badge>
                    </td>
                    <td>
                      <div className="row">
                        <Button
                          onClick={() =>
                            open("newOrder", null, {
                              product: p.id,
                              qty: Math.max(p.min - p.stock, 1),
                            })
                          }
                        >
                          {tr("Закупить")}
                        </Button>
                        <Button onClick={() => open("writeoff", p.id)}>
                          {tr("Списать")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title={tr("Журнал движений")}>
        {state.movements.length ? (
          state.movements.map((m) => (
            <div className="list-row" key={m.id}>
              <Icon name="box" />
              <div className="grow">
                <strong>
                  {state.products.find((p) => p.id === m.product).name}
                </strong>
                <small>
                  {demoText(m, "reason")} ·{" "}
                  {new Date(m.at).toLocaleString(locale())}
                </small>
              </div>
              <Badge tone={m.qty > 0 ? "green" : "orange"}>
                {tr(m.qty > 0 ? "+" : "")}
                {m.qty}
              </Badge>
            </div>
          ))
        ) : (
          <Empty>
            {tr(
              "Примите поставку или зарегистрируйте списание — здесь появится движение.",
            )}
          </Empty>
        )}
      </Section>
    </>
  );
}
export function Team({ state, actor, open, dispatch, navigate }) {
  return (
    <>
      <Section
        title={tr("Команда и расписание")}
        aside={
          <Button onClick={() => navigate("schedule")}>
            {tr("Открыть календарь смен")}
          </Button>
        }
      >
        <div className="team-grid">
          {state.people.map((p) => (
            <article className="team-card" key={p.id}>
              <Avatar name={p.name} />
              <h3>{demoText(p, "name")}</h3>
              <p>{tr(p.role)}</p>
              <Badge>{tr(p.department)}</Badge>
              <small>
                {
                  state.tasks.filter(
                    (t) => t.owner === p.name && t.status !== "done",
                  ).length
                }{" "}
                {tr("открытых задач")}
              </small>
              {actor.role === "manager" && (
                <Button onClick={() => navigate("schedule")}>
                  {tr("Планировать смены")}
                </Button>
              )}
            </article>
          ))}
        </div>
      </Section>
      <Section
        title={tr("Передача смены")}
        aside={
          <Button icon="plus" onClick={() => open("handover")}>
            {tr("Добавить запись")}
          </Button>
        }
      >
        {state.handover.map((h) => (
          <div className="handover" key={h.id}>
            <div className="row between">
              <strong>{h.author}</strong>
              <Badge tone={h.ack ? "green" : "orange"}>
                {tr(h.ack ? "Принято" : "Ожидает подтверждения")}
              </Badge>
            </div>
            <p>{demoText(h, "text")}</p>
            {!h.ack && (
              <Button onClick={() => dispatch("handover.ack", { id: h.id })}>
                {tr("Принял смену")}
              </Button>
            )}
          </div>
        ))}
      </Section>
    </>
  );
}
export function Documents({ state, open, query, actor }) {
  return (
    <>
      <div className="notice">
        <Icon name="doc" />
        {tr(
          "Локальная библиотека: PDF, PNG, JPEG до 1 МБ. Для проверки используйте только демонстрационные файлы.",
        )}
      </div>
      <div className="card-grid">
        {state.documents
          .filter((d) => d.name.toLowerCase().includes(query.toLowerCase()))
          .map((d) => (
            <button
              className="document-card"
              onClick={() => open("document", d.id)}
              key={d.id}
            >
              <span className="document-icon">
                <Icon name="doc" size={30} />
              </span>
              <Badge>{tr(d.category)}</Badge>
              <h3>{demoText(d, "name")}</h3>
              <p>
                {tr("Версия")} {d.version} ·{" "}
                {new Date(d.at).toLocaleDateString(locale())}
              </p>
              <div className="row between">
                <span>
                  {tr(
                    d.acks.includes(actor.name)
                      ? "✓ Вы ознакомились"
                      : "Открыть документ",
                  )}
                </span>
                <Icon name="arrow" />
              </div>
            </button>
          ))}
      </div>
    </>
  );
}
export function DocumentForm({ document, dispatch, close }) {
  const [file, setFile] = useState(document?.file || null);
  const [fileName, setFileName] = useState(document?.fileName || "");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  async function select(e) {
    const f = e.target.files[0];
    if (!f) return;
    if (
      f.size > 1024 * 1024 ||
      !["application/pdf", "image/png", "image/jpeg"].includes(f.type)
    ) {
      setError("Выберите PDF, PNG или JPEG размером до 1 МБ");
      return;
    }
    setReading(true);
    setError("");
    try {
      const result = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error("Не удалось прочитать файл"));
        reader.readAsDataURL(f);
      });
      setFile(result);
      setFileName(f.name);
    } catch (e) {
      setError(e.message);
    } finally {
      setReading(false);
    }
  }
  return (
    <Form
      submit={tr(reading ? "Чтение файла…" : "Сохранить документ")}
      onSubmit={(p) => {
        if (reading || error) return;
        if (
          dispatch("document.add", { ...p, id: document?.id, file, fileName })
        )
          close();
      }}
    >
      <Field
        label={tr("Название")}
        name="name"
        required
        defaultValue={document?.name}
      />
      <Field label={tr("Категория")}>
        <select
          name="category"
          defaultValue={document?.category || "Инструкции"}
        >
          {["Инструкции", "Кухня", "Обучение", "Договоры", "Поставки"].map(
            (x) => (
              <option key={x} value={x}>
                {tr(x)}
              </option>
            ),
          )}
        </select>
      </Field>
      <Field label={tr("Содержание")}>
        <textarea name="text" rows={8} defaultValue={document?.text} />
      </Field>
      <Field label={tr("Файл · PDF, PNG, JPEG")}>
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={select}
        />
      </Field>
      {fileName && <p>{tr(fileName)}</p>}
      {error && (
        <p className="error" role="alert">
          {tr(error)}
        </p>
      )}
      {document && (
        <p className="hint">
          {tr(
            "Предыдущая версия останется в истории. Отметки ознакомления будут сброшены.",
          )}
        </p>
      )}
    </Form>
  );
}
export function Equipment({ state, open }) {
  return (
    <div className="card-grid">
      {state.equipment.map((e) => (
        <Section key={e.id} title={tr(e.name)} aside={<Icon name="tool" />}>
          <Badge tone={e.status === "ok" ? "green" : "orange"}>
            {tr(e.status === "ok" ? "Работает" : "Требует внимания")}
          </Badge>
          <dl className="definition">
            <dt>{tr("Расположение")}</dt>
            <dd>{tr(e.zone)}</dd>
            <dt>{tr("Плановый сервис")}</dt>
            <dd>{tr(e.service)}</dd>
            <dt>{tr("Заявки")}</dt>
            <dd>{state.tasks.filter((t) => t.equipment === e.id).length}</dd>
          </dl>
          <Button onClick={() => open("issue", e.id)}>
            {tr("Сообщить о проблеме")}
          </Button>
        </Section>
      ))}
    </div>
  );
}
export function Events({ state, dispatch, open }) {
  return (
    <div className="card-grid">
      {state.events.map((e) => (
        <Section key={e.id} title={tr(e.name)} aside={<Icon name="calendar" />}>
          <Badge tone="purple">
            {e.date} · {e.time}
          </Badge>
          <div className="event-numbers">
            <div>
              <strong>{e.guests}</strong>
              <small>{tr("гостей")}</small>
            </div>
            <div>
              <strong>{money(e.budget)}</strong>
              <small>{tr("плановый бюджет")}</small>
            </div>
          </div>
          <p>
            {tr("Предоплата по демоплану:")} {money(e.deposit)}
          </p>
          {e.tasksCreated ? (
            <>
              <Badge tone="green">{tr("Подготовка запущена")}</Badge>
              {state.tasks
                .filter((t) => t.event === e.id)
                .map((t) => (
                  <button
                    className="list-row"
                    key={t.id}
                    onClick={() => open("task", t.id)}
                  >
                    <span className="grow">{demoText(t, "title")}</span>
                    <Badge>{tr(stages[t.status])}</Badge>
                  </button>
                ))}
            </>
          ) : (
            <Button
              variant="primary"
              onClick={() => dispatch("event.tasks", { id: e.id })}
            >
              {tr("Создать план подготовки")}
            </Button>
          )}
        </Section>
      ))}
    </div>
  );
}
export function Reports({ state }) {
  const complete = state.tasks.filter((t) => t.status === "done").length;
  return (
    <>
      <div className="metrics">
        <Metric
          label={tr("Задач выполнено")}
          value={`${complete} / ${state.tasks.length}`}
          detail={tr("Текущее состояние демопространства")}
          icon="check"
        />
        <Metric
          label={tr("Поставок с расхождениями")}
          value={
            state.orders.filter((o) => o.receipts.some((r) => r.note)).length
          }
          detail={tr("По комментариям при приёмке")}
          icon="box"
        />
        <Metric
          label={tr("Учтено оплат")}
          value={money(state.invoices.reduce((a, i) => a + i.paid, 0))}
          detail={tr("По локальному журналу платежей")}
          icon="wallet"
        />
      </div>
      <div className="dashboard-grid">
        <Section title={tr("Задачи по отделам")}>
          {["Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map((d) => {
            const all = state.tasks.filter((t) => t.department === d);
            const done = all.filter((t) => t.status === "done").length;
            return (
              <div className="report-bar" key={d}>
                <div className="row between">
                  <strong>{tr(d)}</strong>
                  <span>
                    {tr(done)} / {all.length}
                  </span>
                </div>
                <div className="check-progress">
                  <span
                    style={{
                      width: `${all.length ? (done / all.length) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </Section>
        <Section title={tr("Журнал действий")}>
          <Activity state={state} />
        </Section>
      </div>
    </>
  );
}
