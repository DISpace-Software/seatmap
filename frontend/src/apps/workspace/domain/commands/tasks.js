import { validateTaskFiles } from '../taskFiles.js';
import { taskPriorities } from "../taskPriority.js";
import { requireValue } from "../shared/rules.js";
import { taskStatuses } from "../taskStatuses.js";

/** Task ownership, completion review and checklist invariants. Templates create
 * tasks in the same transaction, so retrying the date/template cannot duplicate them. */
export function tasks(type, { s, p, actor, now, id, manage, manager, task }) {
  let message = "";
  switch (type) {
    case "task.update": {
      manage();
      const t = task();
      requireValue(
        p.title?.trim() && s.people.some((person) => person.name === p.owner),
        "Укажите название и ответственного",
      );
      requireValue(/^\d{4}-\d{2}-\d{2}$/.test(p.due), "Укажите срок");
      requireValue(taskPriorities.includes(p.priority ?? t.priority), "Неизвестный приоритет");
      requireValue((p.description || '').length <= 4000, 'Описание слишком длинное');
      if (p.attachments !== undefined) t.attachments = validateTaskFiles(p.attachments);
      if (p.description !== undefined) t.description = p.description.trim();
      t.title = p.title.trim();
      t.owner = p.owner;
      t.due = p.due;
      t.priority = p.priority ?? t.priority;
      message = `Изменена задача «${t.title}»`;
      break;
    }
    case "task.create":
      manage();
      requireValue(p.title?.trim(), "Укажите название");
      requireValue(
        s.people.some((x) => x.name === p.owner),
        "Выберите ответственного",
      );
      requireValue(taskPriorities.includes(p.priority || "normal"), "Неизвестный приоритет");
      requireValue((p.description || '').length <= 4000, 'Описание слишком длинное');
      s.tasks.unshift({
        id: id(),
        title: p.title.trim(),
        owner: p.owner,
        department: p.department,
        due: p.due,
        priority: p.priority || "normal",
        status: "new",
        description: (p.description || "").trim(),
        attachments: validateTaskFiles(p.attachments || []),
        review: true,
        checklist: (p.checklist || "")
          .split("\n")
          .filter(Boolean)
          .map((text) => ({ text, done: false })),
        comments: [],
      });
      message = `Создана задача «${p.title}»`;
      break;
    case "task.stage": {
      const t = task();
      requireValue(taskStatuses.includes(p.status), "Неизвестный статус");
      requireValue(
        p.status !== "done" || manager,
        "Завершение подтверждает управляющий",
      );
      requireValue(
        !["review", "done"].includes(p.status) ||
          t.checklist.every((x) => x.done),
        "Сначала выполните обязательный чек-лист",
      );
      requireValue(
        p.status !== "blocked" || p.reason?.trim(),
        "Укажите причину блокировки",
      );
      t.status = p.status;
      t.reason = p.status === "blocked" ? p.reason : "";
      message = {
        kind: "task.stage",
        entityId: t.id,
        title: t.title,
        status: p.status,
      };
      break;
    }
    case "task.check": {
      const t = task();
      requireValue(t.status !== "done", "Сначала верните задачу в работу");
      requireValue(t.checklist[p.index], "Пункт не найден");
      t.checklist[p.index].done = !t.checklist[p.index].done;
      message = `Обновлён чек-лист: ${t.title}`;
      break;
    }
    case "task.comment": {
      const t = task();
      requireValue(p.text?.trim(), "Введите комментарий");
      t.comments.push({
        text: p.text.trim(),
        author: actor.name,
        at: now,
      });
      message = `Комментарий: ${t.title}`;
      break;
    }
    case "template.run": {
      manage();
      const key = `${p.template}:${p.date}`;
      requireValue(
        !s.tasks.some((t) => t.templateKey === key),
        "Этот чек-лист на выбранную дату уже создан",
      );
      const opening = p.template === "opening";
      s.tasks.unshift({
        id: id(),
        templateKey: key,
        title: opening ? "Открытие ресторана" : "Закрытие ресторана",
        owner: "Елена",
        department: "Зал",
        due: p.date,
        priority: "normal",
        status: "new",
        review: true,
        checklist: (opening
          ? [
              "Проверить чистоту",
              "Подготовить сервировку",
              "Проверить план бронирований",
              "Провести брифинг",
            ]
          : [
              "Проверить оборудование",
              "Провести уборку",
              "Передать смену",
              "Проверить закрытие помещений",
            ]
        ).map((text) => ({ text, done: false })),
        comments: [],
      });
      message = "Создан чек-лист смены";
      break;
    }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
