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
import { money, stages } from "../domain/workspace.js";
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
          <span className="eyebrow">РАБОЧИЙ ДЕНЬ ПОД КОНТРОЛЕМ</span>
          <h2>
            {actor.role === "manager" ? "Большие планы." : "Хорошая смена."}
            <br />
            <em>
              {actor.role === "manager" ? "Спокойная смена." : "Всё под рукой."}
            </em>
          </h2>
          <p>
            {actor.name}, сегодня{" "}
            {tasks.filter((t) => t.due <= localDate()).length} актуальных задач
            {actor.role === "manager"
              ? ` и ${deliveries.length} ожидаемых поставок`
              : ""}
            .<br />
            Начнём с самого важного.
          </p>
          <Button variant="dark" icon="arrow" onClick={() => navigate("tasks")}>
            Открыть задачи
          </Button>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="orbit o1" />
          <div className="orbit o2" />
          <div className="art-card">
            <span>МОЯ СМЕНА</span>
            <strong>Всё складывается</strong>
            <div>
              <i />
              Команда на месте
            </div>
            <div>
              <i />
              План на день готов
            </div>
            <div>
              <i className="pending" />
              Последние приготовления
            </div>
          </div>
          <span className="floating-check">
            <Icon name="check" size={30} />
          </span>
        </div>
      </div>
      <div className="metrics">
        <Metric
          label="Задачи на сегодня"
          value={tasks.filter((t) => t.due <= localDate()).length}
          detail={`${tasks.filter((t) => t.due < localDate()).length} требуют внимания по сроку`}
          icon="board"
        />
        {actor.role === "manager" ? (
          <>
            <Metric
              label="Поставки в работе"
              value={deliveries.length}
              detail="Контроль заказа и приёмки"
              icon="box"
            />
            <Metric
              label="На проверке"
              value={review.length}
              detail="Команда ждёт вашего решения"
              icon="check"
            />
            <Metric
              label="Низкий остаток"
              value={state.products.filter((p) => p.stock < p.min).length}
              detail="Позиции для пополнения"
              icon="cart"
              tone="warning"
            />
          </>
        ) : (
          <Metric
            label="Выполнено мной"
            value={
              state.tasks.filter(
                (t) => t.owner === actor.name && t.status === "done",
              ).length
            }
            detail="Подтверждённые задачи"
            icon="check"
          />
        )}
      </div>
      <div className="dashboard-grid">
        <Section
          title="В фокусе сегодня"
          aside={
            <button className="text-button" onClick={() => navigate("tasks")}>
              Все задачи <Icon name="arrow" size={15} />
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
          title="Команда на смене"
          aside={<Badge tone="green">{state.people.length} в демоплане</Badge>}
        >
          {state.people.map((p) => (
            <div className="person-row" key={p.id}>
              <Avatar name={p.name} />
              <div className="grow">
                <strong>{p.name}</strong>
                <small>{p.role}</small>
              </div>
              <span>{p.shift}</span>
            </div>
          ))}
          <Button variant="wide" onClick={() => navigate("team")}>
            Открыть смену <Icon name="arrow" size={16} />
          </Button>
        </Section>
        <Section
          title="Передача смены"
          aside={
            <Button icon="plus" onClick={() => open("handover")}>
              Запись
            </Button>
          }
        >
          {state.handover.slice(0, 2).map((h) => (
            <div className="handover" key={h.id}>
              <Badge tone={h.ack ? "green" : "orange"}>
                {h.ack ? "Принято" : "Нужно прочитать"}
              </Badge>
              <p>{h.text}</p>
              <small>
                {h.author} ·{" "}
                {new Date(h.at).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </div>
          ))}
        </Section>
        <Section title="Последние действия">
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
            <strong>{a.text}</strong>
            <small>
              {a.actor} ·{" "}
              {new Date(a.at).toLocaleTimeString("ru-RU", {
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
        Остатки меняются только через приёмку и списание. Все движения
        сохраняются в журнале.
      </div>
      <Section title="Остатки продуктов">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Продукт</th>
                <th>На складе</th>
                <th>Минимум</th>
                <th>Состояние</th>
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
                      <strong>{p.name}</strong>
                      <small>{p.category}</small>
                    </td>
                    <td>
                      <strong>
                        {p.stock} {p.unit}
                      </strong>
                    </td>
                    <td>
                      {p.min} {p.unit}
                    </td>
                    <td>
                      <Badge tone={p.stock < p.min ? "orange" : "green"}>
                        {p.stock < p.min ? "Нужно пополнить" : "В норме"}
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
                          Закупить
                        </Button>
                        <Button onClick={() => open("writeoff", p.id)}>
                          Списать
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Журнал движений">
        {state.movements.length ? (
          state.movements.map((m) => (
            <div className="list-row" key={m.id}>
              <Icon name="box" />
              <div className="grow">
                <strong>
                  {state.products.find((p) => p.id === m.product).name}
                </strong>
                <small>
                  {m.reason} · {new Date(m.at).toLocaleString("ru-RU")}
                </small>
              </div>
              <Badge tone={m.qty > 0 ? "green" : "orange"}>
                {m.qty > 0 ? "+" : ""}
                {m.qty}
              </Badge>
            </div>
          ))
        ) : (
          <Empty>
            Примите поставку или зарегистрируйте списание — здесь появится
            движение.
          </Empty>
        )}
      </Section>
    </>
  );
}
export function Team({ state, actor, open, dispatch }) {
  return (
    <>
      <Section
        title="Команда и расписание"
        aside={<Badge>Демонстрационная смена</Badge>}
      >
        <div className="team-grid">
          {state.people.map((p) => (
            <article className="team-card" key={p.id}>
              <Avatar name={p.name} />
              <h3>{p.name}</h3>
              <p>{p.role}</p>
              <Badge tone="green">{p.shift}</Badge>
              <small>
                {
                  state.tasks.filter(
                    (t) => t.owner === p.name && t.status !== "done",
                  ).length
                }{" "}
                открытых задач
              </small>
              {actor.role === "manager" && (
                <Button onClick={() => open("shift", p.id)}>
                  Изменить смену
                </Button>
              )}
            </article>
          ))}
        </div>
      </Section>
      <Section
        title="Передача смены"
        aside={
          <Button icon="plus" onClick={() => open("handover")}>
            Добавить запись
          </Button>
        }
      >
        {state.handover.map((h) => (
          <div className="handover" key={h.id}>
            <div className="row between">
              <strong>{h.author}</strong>
              <Badge tone={h.ack ? "green" : "orange"}>
                {h.ack ? "Принято" : "Ожидает подтверждения"}
              </Badge>
            </div>
            <p>{h.text}</p>
            {!h.ack && (
              <Button onClick={() => dispatch("handover.ack", { id: h.id })}>
                Принял смену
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
        Локальная библиотека: PDF, PNG, JPEG до 1 МБ. Для проверки используйте
        только демонстрационные файлы.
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
              <Badge>{d.category}</Badge>
              <h3>{d.name}</h3>
              <p>
                Версия {d.version} ·{" "}
                {new Date(d.at).toLocaleDateString("ru-RU")}
              </p>
              <div className="row between">
                <span>
                  {d.acks.includes(actor.name)
                    ? "✓ Вы ознакомились"
                    : "Открыть документ"}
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
      submit={reading ? "Чтение файла…" : "Сохранить документ"}
      onSubmit={(p) => {
        if (reading || error) return;
        if (
          dispatch("document.add", { ...p, id: document?.id, file, fileName })
        )
          close();
      }}
    >
      <Field
        label="Название"
        name="name"
        required
        defaultValue={document?.name}
      />
      <Field label="Категория">
        <select
          name="category"
          defaultValue={document?.category || "Инструкции"}
        >
          {["Инструкции", "Кухня", "Обучение", "Договоры", "Поставки"].map(
            (x) => (
              <option key={x}>{x}</option>
            ),
          )}
        </select>
      </Field>
      <Field label="Содержание">
        <textarea name="text" rows={8} defaultValue={document?.text} />
      </Field>
      <Field label="Файл · PDF, PNG, JPEG">
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={select}
        />
      </Field>
      {fileName && <p>{fileName}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {document && (
        <p className="hint">
          Предыдущая версия останется в истории. Отметки ознакомления будут
          сброшены.
        </p>
      )}
    </Form>
  );
}
export function Equipment({ state, open }) {
  return (
    <div className="card-grid">
      {state.equipment.map((e) => (
        <Section key={e.id} title={e.name} aside={<Icon name="tool" />}>
          <Badge tone={e.status === "ok" ? "green" : "orange"}>
            {e.status === "ok" ? "Работает" : "Требует внимания"}
          </Badge>
          <dl className="definition">
            <dt>Расположение</dt>
            <dd>{e.zone}</dd>
            <dt>Плановый сервис</dt>
            <dd>{e.service}</dd>
            <dt>Заявки</dt>
            <dd>{state.tasks.filter((t) => t.equipment === e.id).length}</dd>
          </dl>
          <Button onClick={() => open("issue", e.id)}>
            Сообщить о проблеме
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
        <Section key={e.id} title={e.name} aside={<Icon name="calendar" />}>
          <Badge tone="purple">
            {e.date} · {e.time}
          </Badge>
          <div className="event-numbers">
            <div>
              <strong>{e.guests}</strong>
              <small>гостей</small>
            </div>
            <div>
              <strong>{money(e.budget)}</strong>
              <small>плановый бюджет</small>
            </div>
          </div>
          <p>Предоплата по демоплану: {money(e.deposit)}</p>
          {e.tasksCreated ? (
            <>
              <Badge tone="green">Подготовка запущена</Badge>
              {state.tasks
                .filter((t) => t.event === e.id)
                .map((t) => (
                  <button
                    className="list-row"
                    key={t.id}
                    onClick={() => open("task", t.id)}
                  >
                    <span className="grow">{t.title}</span>
                    <Badge>{stages[t.status]}</Badge>
                  </button>
                ))}
            </>
          ) : (
            <Button
              variant="primary"
              onClick={() => dispatch("event.tasks", { id: e.id })}
            >
              Создать план подготовки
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
          label="Задач выполнено"
          value={`${complete} / ${state.tasks.length}`}
          detail="Текущее состояние демопространства"
          icon="check"
        />
        <Metric
          label="Поставок с расхождениями"
          value={
            state.orders.filter((o) => o.receipts.some((r) => r.note)).length
          }
          detail="По комментариям при приёмке"
          icon="box"
        />
        <Metric
          label="Учтено оплат"
          value={money(state.invoices.reduce((a, i) => a + i.paid, 0))}
          detail="По локальному журналу платежей"
          icon="wallet"
        />
      </div>
      <div className="dashboard-grid">
        <Section title="Задачи по отделам">
          {["Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map((d) => {
            const all = state.tasks.filter((t) => t.department === d);
            const done = all.filter((t) => t.status === "done").length;
            return (
              <div className="report-bar" key={d}>
                <div className="row between">
                  <strong>{d}</strong>
                  <span>
                    {done} / {all.length}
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
        <Section title="Журнал действий">
          <Activity state={state} />
        </Section>
      </div>
    </>
  );
}
