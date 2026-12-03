import { demoText, demoChecklist } from "../i18n/demoText.js";
import { tr } from "../i18n/messages.js";
import React, { useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  Field,
  Form,
  Icon,
  Section,
} from "./ui.jsx";
import { stages } from "../i18n/statusLabels.js";
import { localDate } from "../data/seed.js";
export function TaskCard({ task, onClick, dragProps = {} }) {
  const late = task.due < localDate() && task.status !== "done";
  return (
    <button className="task-card" onClick={onClick} {...dragProps}>
      <div className="row between">
        <span
          className={`category ${task.department === "Кухня" ? "orange" : "purple"}`}
        >
          {tr(task.department)}
        </span>
        {task.priority === "high" && (
          <span className="priority" title={tr("Высокий приоритет")}>
            ↑
          </span>
        )}
      </div>
      <h3>{demoText(task, "title")}</h3>
      {task.status === "blocked" && (
        <p className="block-reason">{demoText(task, "reason")}</p>
      )}
      {task.checklist.length > 0 && (
        <div className="check-progress">
          <span
            style={{
              width: `${(task.checklist.filter((x) => x.done).length / task.checklist.length) * 100}%`,
            }}
          />
        </div>
      )}
      <div className="row between card-bottom">
        <span className={late ? "late" : ""}>
          <Icon name="calendar" size={14} />
          {tr(
            task.due === localDate()
              ? "Сегодня"
              : task.due.slice(5).split("-").reverse().join("."),
          )}
        </span>
        <span>
          {tr(
            task.checklist.length > 0 &&
              `${task.checklist.filter((x) => x.done).length}/${task.checklist.length}`,
          )}{" "}
          <Avatar name={task.owner} />
        </span>
      </div>
    </button>
  );
}
export function Tasks({ state, actor, open, query, dispatch }) {
  const [department, setDepartment] = useState("Все отделы");
  const [view, setView] = useState(() =>
    window.matchMedia("(max-width: 760px)").matches ? "list" : "board",
  );
  const [dragged, setDragged] = useState(null);
  const [over, setOver] = useState(null);
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const move = (task, status) => {
    if (!task || task.status === status) return;
    if (status === "blocked") {
      setPending(task);
      setReason("");
      return;
    }
    if (dispatch("task.stage", { id: task.id, status })) {
      setAnnouncement(`${task.title}: ${stages[status]}`);
    }
  };
  const stageControl = (task) => (
    <label className="task-stage-control">
      <span>{tr("Этап")}</span>
      <select
        aria-label={tr("Этап задачи: {0}", [task.title])}
        value={task.status}
        onChange={(e) => move(task, e.target.value)}
      >
        {Object.entries(stages).map(([key, title]) => (
          <option
            key={key}
            value={key}
            disabled={key === "done" && actor.role !== "manager"}
          >
            {tr(title)}
          </option>
        ))}
      </select>
    </label>
  );
  const list = state.tasks.filter(
    (t) =>
      (actor.role === "manager" || t.owner === actor.name) &&
      (department === "Все отделы" || department === t.department) &&
      `${t.title} ${t.owner}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {tr(announcement)}
      </div>
      {pending && (
        <Section title={tr("Заблокировать: {0}", [pending.title])}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                dispatch("task.stage", {
                  id: pending.id,
                  status: "blocked",
                  reason,
                })
              ) {
                setAnnouncement("Задача заблокирована");
                setPending(null);
              }
            }}
          >
            <Field
              label={tr("Что мешает выполнению?")}
              required
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="row">
              <Button type="submit">{tr("Подтвердить")}</Button>
              <Button onClick={() => setPending(null)}>{tr("Отмена")}</Button>
            </div>
          </form>
        </Section>
      )}
      <div className="toolbar">
        <div className="segmented">
          <button
            aria-pressed={view === "board"}
            className={view === "board" ? "active" : ""}
            onClick={() => setView("board")}
          >
            {tr("Доска")}
          </button>
          <button
            aria-pressed={view === "list"}
            className={view === "list" ? "active" : ""}
            onClick={() => setView("list")}
          >
            {tr("Список")}
          </button>
        </div>
        <select
          aria-label={tr("Отдел")}
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
        >
          {["Все отделы", "Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map(
            (x) => (
              <option key={x} value={x}>
                {tr(x)}
              </option>
            ),
          )}
        </select>
        <span className="muted">
          {list.length} {tr("задач")}
        </span>
        {actor.role === "manager" && (
          <Button onClick={() => open("template")} icon="calendar">
            {tr("Чек-листы смены")}
          </Button>
        )}
      </div>
      <p className="hint">
        {tr(
          "Откройте карточку, чтобы изменить задачу. Для смены этапа перетащите карточку или выберите этап под ней.",
        )}
      </p>
      {view === "board" ? (
        <div
          className="kanban"
          aria-label={tr("Доска задач")}
          onDragOver={(e) => {
            if (!dragged) return;
            const box = e.currentTarget.getBoundingClientRect();
            if (e.clientX > box.right - 60) e.currentTarget.scrollLeft += 20;
            else if (e.clientX < box.left + 60)
              e.currentTarget.scrollLeft -= 20;
          }}
        >
          {Object.entries(stages).map(([key, title]) => (
            <section
              className={`kanban-column ${key} ${over === key ? "drop-target" : ""}`}
              key={key}
              onDragOver={(e) => {
                if (!dragged) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                move(
                  list.find((t) => t.id === dragged),
                  key,
                );
                setDragged(null);
                setOver(null);
              }}
            >
              <h2>
                <i />
                {tr(title)}
                <span>{list.filter((x) => x.status === key).length}</span>
              </h2>
              {list
                .filter((x) => x.status === key)
                .map((t) => (
                  <div
                    key={t.id}
                    className={`board-task ${dragged === t.id ? "dragging" : ""}`}
                  >
                    <TaskCard
                      task={t}
                      onClick={() => open("task", t.id)}
                      dragProps={{
                        draggable: true,
                        onDragStart: (e) => {
                          setDragged(t.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", t.id);
                        },
                        onDragEnd: () => {
                          setDragged(null);
                          setOver(null);
                        },
                      }}
                    />
                    {stageControl(t)}
                  </div>
                ))}
              {!list.some((x) => x.status === key) && (
                <div className="column-empty">
                  {tr(dragged ? "Отпустите карточку здесь" : "Нет задач")}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <Section title={tr("Все задачи")}>
          {list.length ? (
            list.map((t) => (
              <div key={t.id} className="task-list-item">
                <button className="list-row" onClick={() => open("task", t.id)}>
                  <Avatar name={t.owner} />
                  <div className="grow">
                    <strong>{demoText(t, "title")}</strong>
                    <small>
                      {t.owner} · {tr(t.department)} · {t.due}
                    </small>
                  </div>
                  <Badge>{tr(stages[t.status])}</Badge>
                  <Icon name="chevron" />
                </button>
                {stageControl(t)}
              </div>
            ))
          ) : (
            <Empty />
          )}
        </Section>
      )}
    </>
  );
}
export function TaskDetail({ task, actor, dispatch, people }) {
  const [comment, setComment] = useState("");
  const [reason, setReason] = useState(task.reason || "");
  return (
    <>
      <div className="detail-summary">
        <Badge tone="purple">{tr(task.department)}</Badge>
        <Badge>{tr(stages[task.status])}</Badge>
        <p>
          {tr("Ответственный:")} <strong>{task.owner}</strong>
        </p>
        <p>
          {tr("Срок:")} <strong>{task.due}</strong>
        </p>
      </div>
      {actor.role === "manager" && (
        <details className="task-edit">
          <summary>{tr("Изменить задачу и ответственного")}</summary>
          <Form
            submit={tr("Сохранить изменения")}
            onSubmit={(p) => dispatch("task.update", { ...p, id: task.id })}
          >
            <Field
              label={tr("Название")}
              name="title"
              required
              defaultValue={task.title}
            />
            <Field label={tr("Ответственный")}>
              <select name="owner" defaultValue={task.owner}>
                {people.map((person) => (
                  <option key={person.id}>{demoText(person, "name")}</option>
                ))}
              </select>
            </Field>
            <Field
              label={tr("Срок")}
              name="due"
              type="date"
              required
              defaultValue={task.due}
            />
            <Field label={tr("Приоритет")}>
              <select name="priority" defaultValue={task.priority}>
                <option value="normal">{tr("Обычный")}</option>
                <option value="high">{tr("Высокий")}</option>
              </select>
            </Field>
          </Form>
        </details>
      )}
      <h3>{tr("Чек-лист")}</h3>
      {task.checklist.length ? (
        task.checklist.map((c, i) => (
          <label className="check-item" key={i}>
            <input
              type="checkbox"
              checked={c.done}
              disabled={task.status === "done"}
              onChange={() => dispatch("task.check", { id: task.id, index: i })}
            />
            <span>{demoChecklist(task, c)}</span>
          </label>
        ))
      ) : (
        <p className="muted">{tr("Обязательных пунктов нет.")}</p>
      )}
      <h3>{tr("Следующий этап")}</h3>
      <div className="stage-actions">
        {Object.entries(stages)
          .filter(
            ([k]) =>
              k !== task.status && (actor.role === "manager" || k !== "done"),
          )
          .map(([k, v]) => (
            <Button
              key={k}
              onClick={() =>
                dispatch("task.stage", { id: task.id, status: k, reason })
              }
            >
              {tr(v)}
            </Button>
          ))}
      </div>
      <Field
        label={tr("Причина блокировки")}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={tr("Например: ожидаем поставщика")}
      />
      <p className="hint">
        {tr(
          "Для передачи на проверку заполните чек-лист. Завершение подтверждает управляющий.",
        )}
      </p>
      <h3>{tr("Обсуждение")}</h3>
      {task.comments.map((c, i) => (
        <div className="comment" key={i}>
          <strong>{c.author}</strong>
          <p>{demoText(c, "text")}</p>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dispatch("task.comment", { id: task.id, text: comment }))
            setComment("");
        }}
      >
        <Field label={tr("Комментарий")}>
          <textarea
            required
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={tr("Добавьте детали для команды")}
          />
        </Field>
        <Button type="submit">{tr("Добавить комментарий")}</Button>
      </form>
    </>
  );
}
export function NewTask({ state, dispatch, close }) {
  return (
    <Form
      submit={tr("Создать задачу")}
      onSubmit={(p) => {
        if (dispatch("task.create", p)) close();
      }}
    >
      <Field
        label={tr("Название")}
        name="title"
        required
        placeholder={tr("Что нужно сделать?")}
      />
      <div className="form-grid">
        <Field label={tr("Ответственный")}>
          <select name="owner">
            {state.people.map((x) => (
              <option key={x.id}>{demoText(x, "name")}</option>
            ))}
          </select>
        </Field>
        <Field label={tr("Отдел")}>
          <select name="department">
            {["Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map((x) => (
              <option key={x} value={x}>
                {tr(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={tr("Срок")}
          name="due"
          type="date"
          required
          defaultValue={localDate()}
        />
        <Field label={tr("Приоритет")}>
          <select name="priority">
            <option value="normal">{tr("Обычный")}</option>
            <option value="high">{tr("Высокий")}</option>
          </select>
        </Field>
      </div>
      <Field label={tr("Чек-лист · один пункт на строку")}>
        <textarea
          name="checklist"
          rows={5}
          placeholder={tr("Проверить сервировку\nПодготовить меню")}
        />
      </Field>
      <p className="hint">
        {tr(
          "Задача поступит ответственному. Завершение — после проверки управляющим.",
        )}
      </p>
    </Form>
  );
}
