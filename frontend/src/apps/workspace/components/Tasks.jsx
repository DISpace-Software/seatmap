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
import { stages } from "../domain/workspace.js";
import { localDate } from "../data/seed.js";
export function TaskCard({ task, onClick, dragProps = {} }) {
  const late = task.due < localDate() && task.status !== "done";
  return (
    <button className="task-card" onClick={onClick} {...dragProps}>
      <div className="row between">
        <span
          className={`category ${task.department === "Кухня" ? "orange" : "purple"}`}
        >
          {task.department}
        </span>
        {task.priority === "high" && (
          <span className="priority" title="Высокий приоритет">
            ↑
          </span>
        )}
      </div>
      <h3>{task.title}</h3>
      {task.status === "blocked" && (
        <p className="block-reason">{task.reason}</p>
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
          {task.due === localDate()
            ? "Сегодня"
            : task.due.slice(5).split("-").reverse().join(".")}
        </span>
        <span>
          {task.checklist.length > 0 &&
            `${task.checklist.filter((x) => x.done).length}/${task.checklist.length}`}{" "}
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
      <span>Этап</span>
      <select
        aria-label={`Этап задачи: ${task.title}`}
        value={task.status}
        onChange={(e) => move(task, e.target.value)}
      >
        {Object.entries(stages).map(([key, title]) => (
          <option
            key={key}
            value={key}
            disabled={key === "done" && actor.role !== "manager"}
          >
            {title}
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
        {announcement}
      </div>
      {pending && (
        <Section title={`Заблокировать: ${pending.title}`}>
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
              label="Что мешает выполнению?"
              required
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="row">
              <Button type="submit">Подтвердить</Button>
              <Button onClick={() => setPending(null)}>Отмена</Button>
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
            Доска
          </button>
          <button
            aria-pressed={view === "list"}
            className={view === "list" ? "active" : ""}
            onClick={() => setView("list")}
          >
            Список
          </button>
        </div>
        <select
          aria-label="Отдел"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
        >
          {["Все отделы", "Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map(
            (x) => (
              <option key={x}>{x}</option>
            ),
          )}
        </select>
        <span className="muted">{list.length} задач</span>
        {actor.role === "manager" && (
          <Button onClick={() => open("template")} icon="calendar">
            Чек-листы смены
          </Button>
        )}
      </div>
      <p className="hint">
        Откройте карточку, чтобы изменить задачу. Для смены этапа перетащите
        карточку или выберите этап под ней.
      </p>
      {view === "board" ? (
        <div
          className="kanban"
          aria-label="Доска задач"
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
                {title}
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
                  {dragged ? "Отпустите карточку здесь" : "Нет задач"}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <Section title="Все задачи">
          {list.length ? (
            list.map((t) => (
              <div key={t.id} className="task-list-item">
                <button className="list-row" onClick={() => open("task", t.id)}>
                  <Avatar name={t.owner} />
                  <div className="grow">
                    <strong>{t.title}</strong>
                    <small>
                      {t.owner} · {t.department} · {t.due}
                    </small>
                  </div>
                  <Badge>{stages[t.status]}</Badge>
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
        <Badge tone="purple">{task.department}</Badge>
        <Badge>{stages[task.status]}</Badge>
        <p>
          Ответственный: <strong>{task.owner}</strong>
        </p>
        <p>
          Срок: <strong>{task.due}</strong>
        </p>
      </div>
      {actor.role === "manager" && (
        <details className="task-edit">
          <summary>Изменить задачу и ответственного</summary>
          <Form
            submit="Сохранить изменения"
            onSubmit={(p) => dispatch("task.update", { ...p, id: task.id })}
          >
            <Field
              label="Название"
              name="title"
              required
              defaultValue={task.title}
            />
            <Field label="Ответственный">
              <select name="owner" defaultValue={task.owner}>
                {people.map((person) => (
                  <option key={person.id}>{person.name}</option>
                ))}
              </select>
            </Field>
            <Field
              label="Срок"
              name="due"
              type="date"
              required
              defaultValue={task.due}
            />
            <Field label="Приоритет">
              <select name="priority" defaultValue={task.priority}>
                <option value="normal">Обычный</option>
                <option value="high">Высокий</option>
              </select>
            </Field>
          </Form>
        </details>
      )}
      <h3>Чек-лист</h3>
      {task.checklist.length ? (
        task.checklist.map((c, i) => (
          <label className="check-item" key={i}>
            <input
              type="checkbox"
              checked={c.done}
              disabled={task.status === "done"}
              onChange={() => dispatch("task.check", { id: task.id, index: i })}
            />
            <span>{c.text}</span>
          </label>
        ))
      ) : (
        <p className="muted">Обязательных пунктов нет.</p>
      )}
      <h3>Следующий этап</h3>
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
              {v}
            </Button>
          ))}
      </div>
      <Field
        label="Причина блокировки"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Например: ожидаем поставщика"
      />
      <p className="hint">
        Для передачи на проверку заполните чек-лист. Завершение подтверждает
        управляющий.
      </p>
      <h3>Обсуждение</h3>
      {task.comments.map((c, i) => (
        <div className="comment" key={i}>
          <strong>{c.author}</strong>
          <p>{c.text}</p>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dispatch("task.comment", { id: task.id, text: comment }))
            setComment("");
        }}
      >
        <Field label="Комментарий">
          <textarea
            required
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Добавьте детали для команды"
          />
        </Field>
        <Button type="submit">Добавить комментарий</Button>
      </form>
    </>
  );
}
export function NewTask({ state, dispatch, close }) {
  return (
    <Form
      submit="Создать задачу"
      onSubmit={(p) => {
        if (dispatch("task.create", p)) close();
      }}
    >
      <Field
        label="Название"
        name="title"
        required
        placeholder="Что нужно сделать?"
      />
      <div className="form-grid">
        <Field label="Ответственный">
          <select name="owner">
            {state.people.map((x) => (
              <option key={x.id}>{x.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Отдел">
          <select name="department">
            {["Зал", "Кухня", "Бар", "Техника", "Мероприятия"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Срок"
          name="due"
          type="date"
          required
          defaultValue={localDate()}
        />
        <Field label="Приоритет">
          <select name="priority">
            <option value="normal">Обычный</option>
            <option value="high">Высокий</option>
          </select>
        </Field>
      </div>
      <Field label="Чек-лист · один пункт на строку">
        <textarea
          name="checklist"
          rows={5}
          placeholder={"Проверить сервировку\nПодготовить меню"}
        />
      </Field>
      <p className="hint">
        Задача поступит ответственному. Завершение — после проверки управляющим.
      </p>
    </Form>
  );
}
