import { requireValue } from "../shared/rules.js";
import {
  validateShift,
  inScope,
  policy,
  monday,
  addDays,
} from "../schedule.js";

/** Publishing replaces one department/week only after validating the whole batch.
 * Other departments and adjacent-week rest constraints remain intact. */
export function scheduling(type, { s, p, actor, manage, manager }) {
  let message = "";
  switch (type) {
    case "schedule.save": {
      const limits = p.limits || policy;
      requireValue(
        limits.maxHours > 0 &&
          limits.maxHours <= 80 &&
          limits.minRest >= 0 &&
          limits.minRest <= 48,
        "Проверьте ограничения графика",
      );
      requireValue(
        inScope(actor, p.department),
        "Нет доступа к графику отдела",
      );
      requireValue(monday(p.week) === p.week, "Выберите начало недели");
      const existing = s.schedule || [];
      const outside = existing.filter(
        (x) => !(monday(x.date) === p.week && x.department === p.department),
      );
      requireValue(Array.isArray(p.shifts), "Не указан график");
      const checked = [...outside];
      for (const shift of p.shifts) {
        requireValue(
          shift.department === p.department && monday(shift.date) === p.week,
          "Смена вне выбранного отдела или недели",
        );
        requireValue(!checked.some((x) => x.id === shift.id), "Повтор смены");
        requireValue(!(s.leaveRequests || []).some(x => x.person === shift.person && x.status === "approved" && x.from <= shift.date && x.until >= shift.date), "Смена пересекается с подтверждённым отсутствием");
        const error = validateShift(
          shift,
          checked,
          s.people,
          s.unavailable || [],
          limits,
        );
        requireValue(!error, error);
        checked.push({ ...shift, published: true });
      }
      s.schedule = checked;
      s.schedulePolicies = {
        ...(s.schedulePolicies || {}),
        [p.department]: { ...limits },
      };
      message = `Опубликован график: ${p.department}, неделя ${p.week}`;
      break;
    }
    case "schedule.unavailable": {
      const person = s.people.find((x) => x.id === p.person);
      requireValue(
        person && (manager || person.name === actor.name),
        "Можно менять только свою доступность",
      );
      requireValue(
        /^\d{4}-\d{2}-\d{2}$/.test(p.date) && addDays(p.date, 0) === p.date,
        "Укажите дату",
      );
      requireValue(
        !(s.schedule || []).some(
          (x) => x.person === p.person && x.date === p.date,
        ),
        "На этот день уже опубликована смена. Сначала согласуйте изменение с руководителем.",
      );
      s.unavailable = (s.unavailable || []).filter(
        (x) => !(x.person === p.person && x.date === p.date),
      );
      if (p.unavailable) s.unavailable.push({ person: p.person, date: p.date });
      message = `Обновлена доступность: ${person.name}, ${p.date}`;
      break;
    }
    case "shift.edit":
      manage();
      {
        const person = s.people.find((x) => x.id === p.id);
        requireValue(person && p.shift?.trim(), "Укажите смену");
        person.shift = p.shift;
        message = `Изменена смена: ${person.name}`;
        break;
      }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
