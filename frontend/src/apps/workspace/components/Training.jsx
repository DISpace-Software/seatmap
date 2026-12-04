import React, { useState } from "react";
import { getLanguage } from "../i18n/messages.js";
import { trainingDepartments } from "../domain/training.js";
import { Button, Drawer, Field, Form, Icon } from "./ui.jsx";
import "./training.css";
const labels = {
  kitchen: ["Кухня", "Kitchen"],
  service: ["Сервитьори", "Waiters"],
  bar: ["Бар", "Bar"],
  management: ["Управление", "Management"],
  general: ["Общо", "General"],
};
export function Training({ state, actor, dispatch }) {
  const en = getLanguage() === "en",
    t = (bg, eng) => (en ? eng : bg),
    text = (o, k) => (en && o[k + "En"] ? o[k + "En"] : o[k]);
  const [filter, setFilter] = useState("all"),
    [selected, setSelected] = useState(null),
    [editing, setEditing] = useState(null),
    [feedback, setFeedback] = useState("");
  const courses = state.trainingCourses || [],
    progress = state.trainingProgress || [],
    manager = actor.role === "manager";
  const course = courses.find((x) => x.id === selected),
    mine = (c) =>
      progress.find(
        (x) =>
          x.courseId === c.id &&
          x.revision === c.revision &&
          x.userId === actor.personId,
      );
  const status = (p) =>
    ({
      approved: t("Потвърдено", "Approved"),
      review: t("За проверка", "Awaiting review"),
      returned: t("За доработка", "Changes requested"),
      progress: t("В процес", "In progress"),
    })[p?.status] || t("Не е започнато", "Not started");
  return (
    <div className="training-page">
      <div className="training-toolbar">
        <div>
          <h2>{t("Академия на екипа", "Team academy")}</h2>
          <p>
            {t(
              "Практически умения, ясни етапи и потвърждение от ръководител.",
              "Practical skills, clear stages and supervisor sign-off.",
            )}
          </p>
        </div>
        {manager && (
          <Button
            icon="plus"
            variant="primary"
            onClick={() =>
              setEditing({
                title: "",
                description: "",
                department: "general",
                steps: [{ title: "", body: "", url: "" }],
              })
            }
          >
            {t("Нова програма", "New programme")}
          </Button>
        )}
      </div>
      <div
        className="training-filters"
        aria-label={t("Категории", "Categories")}
      >
        {["all", ...trainingDepartments].map((x) => (
          <Button
            key={x}
            aria-pressed={filter === x}
            variant={filter === x ? "primary" : ""}
            onClick={() => setFilter(x)}
          >
            {x === "all" ? t("Всички", "All") : labels[x][en ? 1 : 0]}
          </Button>
        ))}
      </div>
      <div className="training-grid">
        {courses
          .filter((c) => filter === "all" || c.department === filter)
          .map((c) => {
            const p = mine(c),
              done = p?.completedStepIds.length || 0;
            return (
              <button
                key={c.id}
                className="training-card"
                onClick={() => {
                  setSelected(c.id);
                  setFeedback("");
                }}
              >
                <span className="training-card-icon">
                  <Icon
                    name={
                      c.department === "kitchen"
                        ? "kitchen"
                        : c.department === "bar"
                          ? "bar"
                          : "doc"
                    }
                    size={26}
                  />
                </span>
                <span className="training-category">
                  {labels[c.department]?.[en ? 1 : 0]} · v{c.revision}
                </span>
                <h3>{text(c, "title")}</h3>
                <p>{text(c, "description")}</p>
                <progress
                  max={c.steps.length}
                  value={done}
                  aria-label={t("Прогрес", "Progress")}
                />
                <span className="training-meta">
                  {done}/{c.steps.length} {t("етапа", "stages")}
                  <strong>{status(p)}</strong>
                </span>
              </button>
            );
          })}
      </div>
      {!courses.filter((c) => filter === "all" || c.department === filter)
        .length && (
        <p>
          {t(
            "Все още няма програми в тази категория.",
            "No programmes in this category yet.",
          )}
        </p>
      )}
      {manager && (
        <section className="training-reviews">
          <h3>{t("Очакват потвърждение", "Awaiting sign-off")}</h3>
          {!progress.some(
            (p) =>
              p.status === "review" &&
              courses.some(
                (c) => c.id === p.courseId && c.revision === p.revision,
              ),
          ) && (
            <p>
              {t("Няма обучения за проверка.", "No training awaiting review.")}
            </p>
          )}
          {progress
            .filter((p) => p.status === "review")
            .map((p) => {
              const c = courses.find(
                (c) => c.id === p.courseId && c.revision === p.revision,
              );
              return (
                c && (
                  <Button
                    key={p.courseId + p.userId}
                    onClick={() => setSelected(c.id)}
                  >
                    {state.people.find((x) => x.id === p.userId)?.name ||
                      p.userId}{" "}
                    · {text(c, "title")}
                  </Button>
                )
              );
            })}
        </section>
      )}
      {course && !editing && (
        <Drawer title={text(course, "title")} onClose={() => setSelected(null)}>
          <p>{text(course, "description")}</p>
          <p>
            <strong>{status(mine(course))}</strong> · {t("Версия", "Version")}{" "}
            {course.revision}
          </p>
          {manager && (
            <Button onClick={() => setEditing(structuredClone(course))}>
              {t("Редактирай програмата", "Edit programme")}
            </Button>
          )}
          {course.steps.map((step, i) => {
            const p = mine(course),
              done = p?.completedStepIds.includes(step.id),
              next = (p?.completedStepIds.length || 0) === i;
            return (
              <details
                className="training-stage"
                key={step.id}
                open={next || undefined}
              >
                <summary>
                  <span className="training-step-number">
                    {done ? "✓" : i + 1}
                  </span>
                  {text(step, "title")}
                </summary>
                <p className="training-instructions">{text(step, "body")}</p>
                {step.url && (
                  <a href={step.url} target="_blank" rel="noopener noreferrer">
                    {t("Отвори материала", "Open material")} ↗
                  </a>
                )}
                <div>
                  <Button
                    disabled={!next || (!!p && p.status !== "progress")}
                    onClick={() =>
                      dispatch("training.complete", {
                        courseId: course.id,
                        revision: course.revision,
                        stepId: step.id,
                      })
                    }
                  >
                    {done
                      ? t("Етапът е преминат", "Stage completed")
                      : t(
                          "Прегледах и изпълних етапа",
                          "I have reviewed and practised this stage",
                        )}
                  </Button>
                </div>
              </details>
            );
          })}
          {mine(course)?.feedback && (
            <blockquote>{mine(course).feedback}</blockquote>
          )}
          {mine(course)?.status === "returned" && (
            <Button
              onClick={() =>
                dispatch("training.resubmit", {
                  courseId: course.id,
                  revision: course.revision,
                })
              }
            >
              {t("Изпрати отново за проверка", "Resubmit for review")}
            </Button>
          )}
          {manager &&
            progress
              .filter(
                (p) =>
                  p.courseId === course.id &&
                  p.revision === course.revision &&
                  p.status === "review",
              )
              .map((p) => (
                <section className="training-stage" key={p.userId}>
                  <h3>
                    {state.people.find((x) => x.id === p.userId)?.name ||
                      p.userId}
                  </h3>
                  {p.userId === actor.personId ? (
                    <p>
                      {t(
                        "Друг ръководител трябва да потвърди вашето обучение.",
                        "Another manager must sign off your training.",
                      )}
                    </p>
                  ) : (
                    <>
                      <Field label={t("Обратна връзка", "Feedback")}>
                        <textarea
                          value={feedback}
                          maxLength={2000}
                          onChange={(e) => setFeedback(e.target.value)}
                        />
                      </Field>
                      <Button
                        onClick={() =>
                          dispatch("training.review", {
                            courseId: course.id,
                            revision: course.revision,
                            userId: p.userId,
                            decision: "approved",
                            feedback,
                          })
                        }
                      >
                        {t("Потвърди", "Approve")}
                      </Button>
                      <Button
                        disabled={!feedback.trim()}
                        onClick={() =>
                          dispatch("training.review", {
                            courseId: course.id,
                            revision: course.revision,
                            userId: p.userId,
                            decision: "returned",
                            feedback,
                          })
                        }
                      >
                        {t("Върни за доработка", "Request changes")}
                      </Button>
                    </>
                  )}
                </section>
              ))}
        </Drawer>
      )}
      {editing && (
        <TrainingEditor
          course={editing}
          t={t}
          en={en}
          onClose={() => setEditing(null)}
          onSave={(payload) => {
            if (dispatch("training.save", payload)) {
              setEditing(null);
              setSelected(null);
            }
          }}
        />
      )}
    </div>
  );
}
function TrainingEditor({ course, t, en, onClose, onSave }) {
  const [steps, setSteps] = useState(course.steps.map((s) => ({ ...s })));
  const change = (i, k, v) =>
    setSteps((a) => a.map((s, n) => (n === i ? { ...s, [k]: v } : s)));
  return (
    <Drawer
      title={t("Програма за обучение", "Training programme")}
      onClose={() => {
        if (
          window.confirm(
            t(
              "Да затворя редактора? Незапазените промени ще се загубят.",
              "Close editor and discard unsaved changes?",
            ),
          )
        )
          onClose();
      }}
    >
      <Form
        submit={t("Запази програмата", "Save programme")}
        onSubmit={(p) =>
          onSave({ ...p, id: course.id, revision: course.revision, steps })
        }
      >
        <Field label={t("Наименование", "Title")}>
          <input
            name="title"
            defaultValue={course.title}
            maxLength={160}
            required
          />
        </Field>
        <Field label={t("Категория", "Category")}>
          <select name="department" defaultValue={course.department}>
            {trainingDepartments.map((d) => (
              <option key={d} value={d}>
                {labels[d][en ? 1 : 0]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Описание", "Description")}>
          <textarea
            name="description"
            defaultValue={course.description}
            maxLength={2000}
          />
        </Field>
        {course.id && (
          <p>
            {t(
              "Запазването създава нова версия. Служителите преминават актуализираните етапи отначало.",
              "Saving creates a new version. Employees restart the updated stages.",
            )}
          </p>
        )}
        {steps.map((s, i) => (
          <fieldset className="training-stage" key={i}>
            <legend>
              {t("Етап", "Stage")} {i + 1}
            </legend>
            <Field label={t("Заглавие на етапа", "Stage title")}>
              <input
                value={s.title}
                onChange={(e) => change(i, "title", e.target.value)}
                maxLength={160}
                required
              />
            </Field>
            <Field
              label={t(
                "Инструкции и практическа задача",
                "Instructions and practical exercise",
              )}
            >
              <textarea
                rows={5}
                value={s.body}
                onChange={(e) => change(i, "body", e.target.value)}
                maxLength={10000}
                required
              />
            </Field>
            <Field
              label={t(
                "Линк към документ или видео (HTTPS)",
                "Document or video link (HTTPS)",
              )}
            >
              <input
                type="url"
                pattern="https://.*"
                value={s.url}
                onChange={(e) => change(i, "url", e.target.value)}
              />
            </Field>
            <Button
              type="button"
              disabled={steps.length === 1}
              onClick={() => setSteps((a) => a.filter((_, n) => n !== i))}
            >
              {t("Премахни етапа", "Remove stage")}
            </Button>
          </fieldset>
        ))}
        <Button
          type="button"
          disabled={steps.length >= 20}
          onClick={() =>
            setSteps((a) => [...a, { title: "", body: "", url: "" }])
          }
        >
          {t("Добави етап", "Add stage")}
        </Button>
      </Form>
    </Drawer>
  );
}
