import { GoogleCalendar } from "./GoogleCalendar.jsx";
import { Leave } from "./Leave.jsx";
import { demoText } from "../i18n/demoText.js";
import { tr, locale } from "../i18n/messages.js";
import React, { useState, useEffect } from "react";
import { Button, Field, Badge, Section, Empty } from "./ui.jsx";
import { localDate } from "../data/seed.js";
import {
  addDays,
  monday,
  hours,
  policy,
  canPlan,
  suggestWeek,
  validateShift,
} from "../domain/schedule.js";
const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export function Schedule(props) {
  const [view, setView] = useState("month");
  const [selectedDate, setSelectedDate] = useState(localDate());
  const [week, setWeek] = useState(monday(localDate()));
  const [dirty, setDirty] = useState(false);
  const changeWeek = (next) => {
    if (!dirty || window.confirm(tr("Отменить неопубликованный черновик?"))) {
      setDirty(false);
      setWeek(next);
    }
  };
  const [department, setDepartment] = useState(
    props.actor.role === "chef" ? "Кухня" : "Зал",
  );
  return (
    <>
      <Leave {...props} />
      <GoogleCalendar />
      <div
        className="segmented calendar-view-toggle"
        aria-label={tr("Вид календаря")}
      >
        {[
          ["month", "Месяц"],
          ["week", "Неделя"],
          ["day", "День"],
        ].map(([key, label]) => (
          <button
            key={key}
            aria-pressed={view === key}
            className={view === key ? "active" : ""}
            onClick={() => {
              if (
                !dirty ||
                window.confirm(tr("Отменить неопубликованный черновик?"))
              ) {
                setDirty(false);
                props.setScheduleDirty(false);
                setView(key);
              }
            }}
          >
            {tr(label)}
          </button>
        ))}
      </div>
      {view === "month" && props.actor.role === "manager" && (
        <div className="department-tabs month-departments">
          {["Зал", "Кухня", "Бар"].map((name) => (
            <button
              key={name}
              className={department === name ? "active" : ""}
              aria-pressed={department === name}
              onClick={() => setDepartment(name)}
            >
              {tr(name)}
            </button>
          ))}
        </div>
      )}
      {view === "month" ? (
        <MonthCalendar
          {...props}
          department={department}
          onSelect={(date) => {
            setSelectedDate(date);
            setWeek(monday(date));
            setView("day");
          }}
        />
      ) : (
        <>
          <div className="schedule-navigation">
            <div
              className="week-switcher"
              role="group"
              aria-label={tr("Выбор недели")}
            >
              <button
                className="week-arrow"
                aria-label={tr("Предыдущая неделя")}
                onClick={() => changeWeek(addDays(week, -7))}
              >
                ‹
              </button>
              <details className="week-picker">
                <summary>
                  <span className="week-caption">
                    {tr(week === monday(localDate()) ? "Эта неделя" : "Неделя")}
                  </span>
                  <strong>
                    {new Date(`${week}T12:00:00`).toLocaleDateString(locale(), {
                      day: "numeric",
                      month: "short",
                    })}{" "}
                    —{" "}
                    {new Date(
                      `${addDays(week, 6)}T12:00:00`,
                    ).toLocaleDateString(locale(), {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </strong>
                  <span className="week-picker-hint">{tr("Выбрать дату")}</span>
                </summary>
                <div className="week-popover">
                  <label>
                    {tr("Перейти к дате")}
                    <input
                      aria-label={tr("Перейти к дате")}
                      type="date"
                      value={week}
                      onChange={(e) => {
                        if (e.target.value) changeWeek(monday(e.target.value));
                      }}
                    />
                  </label>
                </div>
              </details>
              <button
                className="week-arrow"
                aria-label={tr("Следующая неделя")}
                onClick={() => changeWeek(addDays(week, 7))}
              >
                ›
              </button>
            </div>
            <button
              className="week-today"
              disabled={week === monday(localDate())}
              onClick={() => changeWeek(monday(localDate()))}
            >
              {tr("Текущая неделя")}
            </button>
            {props.actor.role === "manager" && (
              <div
                className="department-tabs"
                role="group"
                aria-label={tr("Отдел графика")}
              >
                {["Зал", "Кухня", "Бар"].map((name) => (
                  <button
                    key={name}
                    aria-pressed={department === name}
                    className={department === name ? "active" : ""}
                    onClick={() => {
                      if (
                        department !== name &&
                        (!dirty ||
                          window.confirm(
                            tr("Отменить неопубликованный черновик?"),
                          ))
                      ) {
                        setDirty(false);
                        setDepartment(name);
                      }
                    }}
                  >
                    {tr(name)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <WeekSchedule
            key={`${week}-${department}-${props.actor.role}`}
            {...props}
            setDirty={setDirty}
            view={view}
            selectedDate={selectedDate}
            week={week}
            department={department}
          />
        </>
      )}
    </>
  );
}
function WeekSchedule({
  state,
  actor,
  dispatch,
  week,
  department,
  setDirty,
  setScheduleDirty,
  view,
  selectedDate,
}) {
  const planning = canPlan(actor);
  const [draft, setDraft] = useState(null);
  useEffect(() => {
    setDirty(draft !== null);
    setScheduleDirty(draft !== null);
  }, [draft, setDirty, setScheduleDirty]);
  useEffect(() => {
    if (draft === null) return;
    const protect = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [draft]);
  const [shortages, setShortages] = useState([]);
  const [feedback, setFeedback] = useState("");
  const [limits, setLimits] = useState(
    state.schedulePolicies?.[department] || policy,
  );
  const [start, setStart] = useState("10:00"),
    [end, setEnd] = useState("18:00");
  const [count, setCount] = useState(1),
    [days, setDays] = useState([0, 1, 2, 3, 4]);
  const [edit, setEdit] = useState(null);
  const [selectedDay, setSelectedDay] = useState(
    selectedDate && monday(selectedDate) === week
      ? selectedDate
      : monday(localDate()) === week
        ? localDate()
        : week,
  );
  const all = state.schedule || [],
    unavailable = [...(state.unavailable || []), ...(state.leaveRequests || []).filter(r => r.status === "approved").flatMap(r => {
      const days=[]; for(let date=r.from; date<=r.until; date=addDays(date,1)) days.push({person:r.person,date}); return days;
    })];
  const published = all.filter(
    (s) => monday(s.date) === week && s.department === department,
  );
  const displayed = planning
    ? (draft ?? published)
    : all.filter(
        (s) =>
          monday(s.date) === week &&
          state.people.find((p) => p.id === s.person)?.name === actor.name,
      );
  const people = state.people.filter((p) =>
    planning ? p.department === department : p.name === actor.name,
  );
  const outside = all.filter(
    (s) => !(monday(s.date) === week && s.department === department),
  );
  const dates = weekdays.map((_, i) => addDays(week, i));
  const changeDraft = (next) => {
    setDraft(next);
    setShortages([]);
    setFeedback(
      "Черновик изменён. Сотрудники увидят изменения после публикации.",
    );
  };
  const propose = () => {
    try {
      const base = draft ?? published;
      const result = suggestWeek({
        week,
        department,
        start,
        end,
        count,
        days,
        people: state.people,
        shifts: [...outside, ...base],
        unavailable,
        limits,
      });
      setDraft([...base, ...result.added]);
      setShortages(result.shortages);
      setFeedback(
        `Добавлено смен: ${result.added.length}. Проверьте предложение перед публикацией.`,
      );
    } catch (e) {
      setFeedback(e.message);
    }
  };
  return (
    <>
      <div className="notice">
        {tr(
          planning
            ? "Вы составляете график отдела. Изменения становятся видны сотрудникам только после публикации. Перед уходом с неопубликованным черновиком появится подтверждение."
            : "Здесь показаны только ваши опубликованные смены. Недоступность можно отметить, пока на день не назначена смена.",
        )}
      </div>
      <div className="row between schedule-summary">
        <strong>
          {tr(week)} — {addDays(week, 6)}
        </strong>
        <Badge tone={draft ? "orange" : "green"}>
          {tr(draft ? "Не опубликован" : "Опубликованные смены")}
        </Badge>
        <span>
          {displayed.length} {tr("смен ·")}{" "}
          {displayed.reduce((n, s) => n + hours(s), 0)}
          {tr("ч")}
        </span>
      </div>
      {planning && (
        <details className="panel schedule-assistant">
          <summary>{tr("Помощник составления графика")}</summary>
          <p className="hint">
            {tr(
              "Распределяет смены среди сотрудников отдела с меньшей недельной нагрузкой. Учитывает недоступность, пересечения и отдых. Если людей не хватает, показывает незакрытые места.",
            )}
          </p>
          <div className="form-grid">
            <Field
              label={tr("Начало смены")}
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
            <Field
              label={tr("Окончание смены")}
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
            <Field
              label={tr("Сотрудников на смену")}
              type="number"
              min="1"
              max="10"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            />
            <Field
              label={tr("Лимит часов в неделю")}
              type="number"
              min="1"
              max="80"
              value={limits.maxHours}
              onChange={(e) =>
                setLimits({ ...limits, maxHours: Number(e.target.value) })
              }
            />
            <Field
              label={tr("Отдых между сменами, часов")}
              type="number"
              min="0"
              max="48"
              value={limits.minRest}
              onChange={(e) =>
                setLimits({ ...limits, minRest: Number(e.target.value) })
              }
            />
          </div>
          <div className="schedule-days">
            {weekdays.map((d, i) => (
              <label key={d}>
                <input
                  type="checkbox"
                  checked={days.includes(i)}
                  onChange={() =>
                    setDays(
                      days.includes(i)
                        ? days.filter((x) => x !== i)
                        : [...days, i].sort(),
                    )
                  }
                />
                {tr(d)}
              </label>
            ))}
          </div>
          <p className="hint">
            {tr(
              "40 часов и 12 часов отдыха — настройки этой демонстрации, а не проверка трудового законодательства. Время указано по местному времени ресторана. Перерывы пока не вычитаются.",
            )}
          </p>
          <Button variant="primary" onClick={propose}>
            {tr("Предложить график")}
          </Button>
        </details>
      )}
      {feedback && (
        <p role="status" className="notice">
          {tr(feedback)}
        </p>
      )}
      {!!shortages.length && (
        <Section title={tr("Не хватает сотрудников")}>
          {shortages.map((x) => (
            <p key={x.date}>
              {x.date}
              {tr(": не закрыто мест —")} {tr(x.missing)}
            </p>
          ))}
        </Section>
      )}
      {planning && (
        <div className="toolbar">
          <Button
            onClick={() =>
              setEdit({
                id: crypto.randomUUID(),
                person: people[0]?.id || "",
                department,
                date: week,
                start,
                end,
              })
            }
          >
            {tr("+ Добавить смену")}
          </Button>
          {draft !== null && (
            <>
              <Button
                variant="primary"
                onClick={() => {
                  if (
                    dispatch("schedule.save", {
                      week,
                      department,
                      shifts: draft,
                      limits,
                    })
                  ) {
                    setDraft(null);
                    setShortages([]);
                    setFeedback("График опубликован.");
                  }
                }}
              >
                {tr("Опубликовать график")}
              </Button>
              <Button
                onClick={() => {
                  setDraft(null);
                  setShortages([]);
                  setFeedback("Черновик отменён.");
                }}
              >
                {tr("Отменить черновик")}
              </Button>
            </>
          )}
        </div>
      )}
      {edit && (
        <Section title={tr("Смена")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const base = (draft ?? published).filter((s) => s.id !== edit.id);
              const error = validateShift(
                edit,
                [...outside, ...base],
                state.people,
                unavailable,
                limits,
              );
              if (error) {
                setFeedback(error);
                return;
              }
              changeDraft([...base, edit]);
              setEdit(null);
            }}
          >
            <div className="form-grid">
              <Field label={tr("Сотрудник")}>
                <select
                  required
                  value={edit.person}
                  onChange={(e) => setEdit({ ...edit, person: e.target.value })}
                >
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {demoText(p, "name")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={tr("Дата")}
                type="date"
                required
                min={week}
                max={addDays(week, 6)}
                value={edit.date}
                onChange={(e) => setEdit({ ...edit, date: e.target.value })}
              />
              <Field
                label={tr("С")}
                type="time"
                required
                value={edit.start}
                onChange={(e) => setEdit({ ...edit, start: e.target.value })}
              />
              <Field
                label={tr("До")}
                type="time"
                required
                value={edit.end}
                onChange={(e) => setEdit({ ...edit, end: e.target.value })}
              />
            </div>
            <div className="stage-actions">
              <Button type="submit" variant="primary">
                {tr("Сохранить в черновик")}
              </Button>
              <Button onClick={() => setEdit(null)}>{tr("Закрыть")}</Button>
              {displayed.some((s) => s.id === edit.id) && (
                <Button
                  onClick={() => {
                    changeDraft(displayed.filter((s) => s.id !== edit.id));
                    setEdit(null);
                  }}
                >
                  {tr("Убрать смену из графика")}
                </Button>
              )}
            </div>
          </form>
        </Section>
      )}
      <div
        className={`mobile-week-strip ${view === "day" ? "show-day-strip" : ""}`}
        role="group"
        aria-label={tr("Дни недели")}
      >
        {dates.map((date, i) => (
          <button
            key={date}
            aria-pressed={selectedDay === date}
            aria-label={tr(`${weekdays[i]}, ${date}`)}
            className={selectedDay === date ? "active" : ""}
            onClick={() => setSelectedDay(date)}
          >
            <span>{tr(weekdays[i])}</span>
            <strong>{Number(date.slice(8))}</strong>
            <i
              className={
                displayed.some((s) => s.date === date) ? "has-shifts" : ""
              }
            />
          </button>
        ))}
      </div>
      {planning && view === "week" && (
        <div className="table-wrap employee-week">
          <table>
            <thead>
              <tr>
                <th>{tr("Сотрудник")}</th>
                {dates.map((date, i) => (
                  <th key={date}>
                    {tr(weekdays[i])} · {date.slice(8)}
                  </th>
                ))}
                <th>{tr("Часы")}</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <td>
                    <strong>{demoText(person, "name")}</strong>
                  </td>
                  {dates.map((date) => (
                    <td key={date}>
                      {displayed
                        .filter(
                          (s) => s.person === person.id && s.date === date,
                        )
                        .map((shift) => (
                          <button
                            className="schedule-shift"
                            key={shift.id}
                            onClick={() => setEdit({ ...shift })}
                          >
                            {shift.start}–{shift.end}
                          </button>
                        ))}
                      <button
                        className="text-button"
                        aria-label={tr("Добавить смену: {0}, {1}", [
                          person.name,
                          date,
                        ])}
                        onClick={() =>
                          setEdit({
                            id: crypto.randomUUID(),
                            person: person.id,
                            department,
                            date,
                            start,
                            end,
                          })
                        }
                      >
                        {tr("+ Смена")}
                      </button>
                    </td>
                  ))}
                  <td>
                    {displayed
                      .filter((s) => s.person === person.id)
                      .reduce((n, s) => n + hours(s), 0)}{" "}
                    {tr("ч")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div
        className={`schedule-calendar ${planning && view === "week" ? "has-employee-grid" : ""} ${view === "day" ? "calendar-day-only" : ""}`}
      >
        {dates.map((date, i) => (
          <section
            className={`schedule-day ${date === localDate() ? "is-today" : ""} ${selectedDay === date ? "selected-day" : ""}`}
            key={date}
          >
            <h2>
              {tr(weekdays[i])}{" "}
              <span>
                {date.slice(8)}.{date.slice(5, 7)}
              </span>
            </h2>
            {displayed
              .filter((s) => s.date === date)
              .sort((a, b) => a.start.localeCompare(b.start))
              .map((s) =>
                planning ? (
                  <button
                    className="schedule-shift"
                    key={s.id}
                    onClick={() => setEdit({ ...s })}
                  >
                    <strong>
                      {s.start}–{s.end}
                    </strong>
                    <span>
                      {state.people.find((p) => p.id === s.person)?.name}
                    </span>
                    <small>
                      {hours(s)} {tr("ч · Изменить")}
                    </small>
                  </button>
                ) : (
                  <article className="schedule-shift" key={s.id}>
                    <strong>
                      {s.start}–{s.end}
                    </strong>
                    <span>{tr(s.department)}</span>
                    <small>
                      {hours(s)}
                      {tr("ч")}
                    </small>
                  </article>
                ),
              )}
            {!displayed.some((s) => s.date === date) && (
              <p className="muted">{tr("Нет назначенных смен")}</p>
            )}
            {planning && (
              <Button
                onClick={() =>
                  setEdit({
                    id: crypto.randomUUID(),
                    person: people[0]?.id || "",
                    department,
                    date,
                    start,
                    end,
                  })
                }
              >
                {tr("+ Смена")}
              </Button>
            )}
          </section>
        ))}
      </div>
      {!people.length && <Empty />}
      <Section
        title={tr(planning ? "Нагрузка и доступность" : "Моя доступность")}
      >
        {people.map((p) => (
          <div className="schedule-person" key={p.id}>
            <strong>
              {demoText(p, "name")} ·{" "}
              {displayed
                .filter((s) => s.person === p.id)
                .reduce((n, s) => n + hours(s), 0)}{" "}
              {tr("ч")}
            </strong>
            <div className="schedule-days">
              {dates.map((date, i) => {
                const off = unavailable.some(
                  (x) => x.person === p.id && x.date === date,
                );
                return (
                  <label key={date}>
                    <input
                      type="checkbox"
                      checked={off}
                      disabled={
                        actor.role !== "manager" && p.name !== actor.name
                      }
                      onChange={() =>
                        dispatch("schedule.unavailable", {
                          person: p.id,
                          date,
                          unavailable: !off,
                        })
                      }
                    />
                    {tr(weekdays[i])} {tr("· недоступен")}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </Section>
    </>
  );
}

function MonthCalendar({ state, actor, onSelect, department }) {
  const [month, setMonth] = useState(localDate().slice(0, 7));
  const first = `${month}-01`,
    start = monday(first);
  const move = (offset) => {
    const date = new Date(`${first}T12:00:00`);
    date.setMonth(date.getMonth() + offset);
    setMonth(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
    );
  };
  const shifts = (state.schedule || []).filter(
    (s) =>
      (actor.role === "manager" && s.department === department) ||
      (actor.role === "chef"
        ? s.department === "Кухня"
        : state.people.find((p) => p.id === s.person)?.name === actor.name),
  );
  return (
    <>
      <div className="month-heading">
        <button
          className="week-arrow"
          aria-label={tr("Предыдущий месяц")}
          onClick={() => move(-1)}
        >
          ‹
        </button>
        <h2>
          {new Date(`${first}T12:00:00`).toLocaleDateString(locale(), {
            month: "long",
            year: "numeric",
          })}
        </h2>
        <button
          className="week-arrow"
          aria-label={tr("Следующий месяц")}
          onClick={() => move(1)}
        >
          ›
        </button>
      </div>
      <p className="hint">
        {tr(
          "Нажмите на дату, чтобы открыть смены. Здесь показан опубликованный график.",
        )}
      </p>
      <div className="month-grid">
        {weekdays.map((d) => (
          <div className="month-weekday" key={d}>
            {tr(d)}
          </div>
        ))}
        {Array.from({ length: 42 }, (_, i) => addDays(start, i)).map((date) => {
          const list = shifts.filter((s) => s.date === date);
          const absences=(state.leaveRequests || []).filter(r=>r.status==='approved' && r.from<=date && r.until>=date && (actor.isOwner || ['owner','developer'].includes(actor.role) || r.person===actor.personId));
          return (
            <button
              key={date}
              className={`month-cell ${date.startsWith(month) ? "" : "outside-month"} ${date === localDate() ? "today" : ""}`}
              aria-label={tr("{0}, смен: {1}", [date, list.length])}
              onClick={() => onSelect(date)}
            >
              <strong>{Number(date.slice(8))}</strong>
              <div className="month-shifts">
                {absences.map(r=><span className="calendar-absence" key={r.id}>{r.name} · {tr("Отсъствие")}</span>)}
                {list.slice(0, 2).map((s) => (
                  <span key={s.id}>
                    {s.start} ·{" "}
                    {state.people.find((p) => p.id === s.person)?.name}
                  </span>
                ))}
                {list.length > 2 && (
                  <small>
                    {tr("Ещё")} {list.length - 2}
                  </small>
                )}
              </div>
              {!!list.length && (
                <span className="month-count">
                  {list.length} {tr("смен")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
