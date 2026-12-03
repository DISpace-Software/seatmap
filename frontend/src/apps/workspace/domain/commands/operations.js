import { requireValue, number, cents } from "../shared/rules.js";

/** Restaurant operations coordinate handovers, equipment issues and event tasks.
 * These workflows intentionally update linked records atomically in the local snapshot. */
export function operations(type, { s, p, actor, now, id, manage }) {
  let message = "";
  switch (type) {
    case "handover.add":
      requireValue(p.text?.trim(), "Напишите сообщение");
      s.handover.unshift({
        id: id(),
        text: p.text.trim(),
        author: actor.name,
        at: now,
        ack: false,
      });
      message = "Добавлена передача смены";
      break;
    case "handover.ack": {
      const h = s.handover.find((x) => x.id === p.id);
      requireValue(h, "Запись не найдена");
      h.ack = true;
      message = "Передача смены подтверждена";
      break;
    }
    case "equipment.issue": {
      const e = s.equipment.find((x) => x.id === p.id);
      requireValue(e && p.text?.trim(), "Опишите неисправность");
      e.status = "attention";
      s.tasks.unshift({
        id: id(),
        title: `${e.name}: ${p.text}`,
        owner: "Елена",
        department: "Техника",
        due: p.due,
        priority: "high",
        status: "new",
        checklist: [],
        comments: [],
        equipment: e.id,
      });
      message = `Заявка на ремонт: ${e.name}`;
      break;
    }
    case "event.tasks": {
      manage();
      const e = s.events.find((x) => x.id === p.id);
      requireValue(e && !e.tasksCreated, "Подготовка уже запущена");
      for (const [title, owner, department] of [
        ["Согласовать меню", "Мартин", "Кухня"],
        ["Подготовить зал", "Елена", "Зал"],
        ["Проверить напитки", "Николай", "Бар"],
      ])
        s.tasks.push({
          id: id(),
          title: `${title} · ${e.name}`,
          owner,
          department,
          due: e.date,
          priority: "normal",
          status: "new",
          checklist: [],
          comments: [],
          event: e.id,
        });
      e.tasksCreated = true;
      message = `Запущена подготовка: ${e.name}`;
      break;
    }
    case "event.create":
      manage();
      requireValue(
        p.name?.trim() &&
          number(p.guests, 1) &&
          number(p.budget) &&
          number(p.deposit) &&
          Number(p.deposit) <= Number(p.budget),
        "Проверьте название, гостей и суммы",
      );
      s.events.unshift({
        ...p,
        id: id(),
        guests: Number(p.guests),
        budget: cents(p.budget),
        deposit: cents(p.deposit),
        tasksCreated: false,
      });
      message = `Создано мероприятие «${p.name}»`;
      break;
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
