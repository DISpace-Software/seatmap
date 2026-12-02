import { locale } from "../i18n/messages.js";
import { applyTimeCommand } from "./timekeeping.js";
import { validateShift, inScope, policy, monday, addDays } from "./schedule.js";
export const stages = {
  new: "Новая",
  progress: "В работе",
  blocked: "Заблокирована",
  review: "На проверке",
  done: "Готово",
};
export const orderStages = {
  draft: "Заявка",
  approved: "Согласован",
  ordered: "Заказан",
  partial: "Частично принят",
  received: "Принят",
};
export const money = (n) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "EUR",
  }).format(n);
export const orderTotal = (o) =>
  Math.round(
    (o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.delivery) * 100,
  ) / 100;
const id = () => crypto.randomUUID();
const requireValue = (condition, message) => {
  if (!condition) throw Error(message);
};
const number = (n, min = 0) => Number.isFinite(Number(n)) && Number(n) >= min;
const cents = (n) => Math.round(Number(n) * 100) / 100;
/** Pure commands are the demo's single mutation boundary. Stock, payments and tasks
 * cannot be changed through generic object patches. Production must enforce these
 * same invariants server-side with authenticated tenant/actor and transactions. */
export function execute(state, command, actor, now = new Date().toISOString()) {
  const s = structuredClone(state);
  const p = command.payload || {};
  const manager = actor.role === "manager";
  const manage = () =>
    requireValue(manager, "Это действие доступно управляющему.");
  const task = () => {
    const t = s.tasks.find((t) => t.id === p.id);
    requireValue(t, "Задача не найдена");
    requireValue(
      manager || t.owner === actor.name,
      "Задача назначена другому сотруднику",
    );
    return t;
  };
  let message = "";
  switch (command.type) {
    case "rate.set":
    case "time.start":
    case "time.break":
    case "time.resume":
    case "time.stop":
    case "time.correct":
    case "time.approve":
      message = applyTimeCommand(s, command.type, p, actor, now);
      break;
    case "task.update": {
      manage();
      const t = task();
      requireValue(
        p.title?.trim() && s.people.some((person) => person.name === p.owner),
        "Укажите название и ответственного",
      );
      requireValue(/^\d{4}-\d{2}-\d{2}$/.test(p.due), "Укажите срок");
      t.title = p.title.trim();
      t.owner = p.owner;
      t.due = p.due;
      t.priority = p.priority;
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
      s.tasks.unshift({
        id: id(),
        title: p.title.trim(),
        owner: p.owner,
        department: p.department,
        due: p.due,
        priority: p.priority || "normal",
        status: "new",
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
      requireValue(stages[p.status], "Неизвестный статус");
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
      message = `${t.title}: ${stages[p.status]}`;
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
        at: new Date().toISOString(),
      });
      message = `Комментарий: ${t.title}`;
      break;
    }
    case "order.create":
      manage();
      requireValue(
        s.suppliers.some((x) => x.id === p.supplier),
        "Выберите поставщика",
      );
      requireValue(p.lines?.length, "Добавьте товар");
      for (const l of p.lines)
        requireValue(
          s.products.some((x) => x.id === l.product) &&
            number(l.qty, 0.01) &&
            number(l.price),
          "Проверьте количество и цену",
        );
      requireValue(number(p.delivery), "Стоимость доставки некорректна");
      s.orders.unshift({
        id: id(),
        number: `PO-${1044 + s.orders.length}`,
        supplier: p.supplier,
        due: p.due,
        status: "draft",
        delivery: cents(p.delivery),
        lines: p.lines.map((l) => ({
          ...l,
          qty: Number(l.qty),
          price: cents(l.price),
          received: 0,
        })),
        receipts: [],
      });
      message = "Создана заявка на закупку";
      break;
    case "order.advance": {
      manage();
      const o = s.orders.find((x) => x.id === p.id);
      requireValue(o, "Заказ не найден");
      const next = { draft: "approved", approved: "ordered" }[o.status];
      requireValue(next, "Этот этап уже завершён");
      o.status = next;
      message = `${o.number}: ${orderStages[next]} (демо)`;
      break;
    }
    case "order.receive": {
      manage();
      const o = s.orders.find((x) => x.id === p.id);
      requireValue(
        o && ["ordered", "partial"].includes(o.status),
        "Заказ не ожидает поставку",
      );
      requireValue(
        p.quantities?.length === o.lines.length,
        "Проверьте строки приёмки",
      );
      let any = false;
      for (let i = 0; i < o.lines.length; i++) {
        const l = o.lines[i],
          n = Number(p.quantities[i]);
        requireValue(
          number(n) && n <= l.qty - l.received,
          "Нельзя принять больше остатка заказа",
        );
        if (n) {
          any = true;
          l.received += n;
          const product = s.products.find((x) => x.id === l.product);
          product.stock = cents(product.stock + n);
          s.movements.unshift({
            id: id(),
            product: product.id,
            qty: n,
            reason: `Приёмка ${o.number}`,
            at: new Date().toISOString(),
          });
        }
      }
      requireValue(any, "Укажите хотя бы один принятый товар");
      const complete = o.lines.every((l) => l.received === l.qty);
      requireValue(
        complete || p.note?.trim(),
        "Для частичной приёмки укажите причину",
      );
      o.status = complete ? "received" : "partial";
      o.receipts.push({
        id: id(),
        quantities: p.quantities.map(Number),
        note: p.note || "",
        at: new Date().toISOString(),
      });
      message = `${o.number}: ${complete ? "поставка принята" : "частичная приёмка"}`;
      break;
    }
    case "invoice.create": {
      manage();
      const o = s.orders.find((x) => x.id === p.order);
      requireValue(
        o && ["partial", "received"].includes(o.status),
        "Сначала примите поставку",
      );
      requireValue(p.number?.trim(), "Укажите номер счёта");
      requireValue(
        !s.invoices.some(
          (x) =>
            x.supplier === o.supplier &&
            x.number.toLowerCase() === p.number.trim().toLowerCase(),
        ),
        "Такой счёт поставщика уже существует",
      );
      requireValue(
        !s.invoices.some((x) => x.order === o.id),
        "Счёт к этому заказу уже создан в демо",
      );
      requireValue(number(p.amount, 0.01), "Укажите сумму");
      s.invoices.unshift({
        id: id(),
        number: p.number.trim(),
        supplier: o.supplier,
        order: o.id,
        amount: cents(p.amount),
        paid: 0,
        due: p.due,
        status: "review",
        payments: [],
      });
      message = `Счёт ${p.number} добавлен на проверку`;
      break;
    }
    case "invoice.approve": {
      manage();
      const i = s.invoices.find((x) => x.id === p.id);
      requireValue(i?.status === "review", "Счёт уже проверен");
      if (i.order) {
        const o = s.orders.find((x) => x.id === i.order);
        const actual = cents(
          o.lines.reduce((a, l) => a + l.received * l.price, 0) + o.delivery,
        );
        requireValue(
          (o.status === "received" && Math.abs(actual - i.amount) < 0.01) ||
            p.reason?.trim(),
          "Есть расхождение с приёмкой. Укажите основание согласования",
        );
      }
      i.status = "approved";
      i.approvalReason = p.reason || "";
      message = `Счёт ${i.number} согласован`;
      break;
    }
    case "invoice.pay": {
      manage();
      const i = s.invoices.find((x) => x.id === p.id);
      requireValue(i?.status === "approved", "Сначала согласуйте счёт");
      const n = cents(p.amount);
      requireValue(
        number(n, 0.01) && n <= cents(i.amount - i.paid),
        "Сумма должна быть больше нуля и не превышать остаток",
      );
      requireValue(p.reference?.trim(), "Укажите подтверждение платежа");
      i.paid = cents(i.paid + n);
      i.payments.push({
        amount: n,
        reference: p.reference.trim(),
        at: new Date().toISOString(),
      });
      if (i.paid === i.amount) i.status = "paid";
      message = `Учтена оплата ${money(n)} · ${i.number}`;
      break;
    }
    case "stock.writeoff": {
      manage();
      const product = s.products.find((x) => x.id === p.product);
      requireValue(
        product && number(p.qty, 0.01) && Number(p.qty) <= product.stock,
        "Проверьте количество списания",
      );
      requireValue(p.reason?.trim(), "Укажите причину");
      product.stock = cents(product.stock - Number(p.qty));
      s.movements.unshift({
        id: id(),
        product: product.id,
        qty: -Number(p.qty),
        reason: p.reason.trim(),
        at: new Date().toISOString(),
      });
      message = `Списание: ${product.name}`;
      break;
    }
    case "document.add": {
      manage();
      requireValue(p.name?.trim(), "Укажите название");
      requireValue(p.text?.trim() || p.file, "Добавьте текст или файл");
      requireValue(
        !p.file ||
          /^data:(application\/pdf|image\/(png|jpeg));base64,/.test(p.file),
        "Поддерживаются PDF, PNG и JPEG",
      );
      const existing = p.id ? s.documents.find((x) => x.id === p.id) : null;
      if (p.id) requireValue(existing, "Документ не найден");
      if (existing) {
        existing.history = [
          ...(existing.history || []),
          {
            version: existing.version,
            text: existing.text,
            file: existing.file,
            fileName: existing.fileName,
          },
        ];
        existing.version++;
        existing.text = p.text;
        existing.file = p.file;
        existing.fileName = p.fileName;
        existing.acks = [];
        existing.at = new Date().toISOString();
      } else {
        s.documents.unshift({
          ...p,
          id: id(),
          version: 1,
          acks: [],
          at: new Date().toISOString(),
        });
      }
      message = `Сохранён документ «${p.name}»`;
      break;
    }
    case "document.ack": {
      const d = s.documents.find((x) => x.id === p.id);
      requireValue(d, "Документ не найден");
      if (!d.acks.includes(actor.name)) d.acks.push(actor.name);
      message = `${actor.name}: ознакомление с «${d.name}»`;
      break;
    }
    case "handover.add":
      requireValue(p.text?.trim(), "Напишите сообщение");
      s.handover.unshift({
        id: id(),
        text: p.text.trim(),
        author: actor.name,
        at: new Date().toISOString(),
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
  s.revision++;
  s.activity.unshift({
    id: id(),
    text: message,
    actor: actor.name,
    at: new Date().toISOString(),
  });
  s.activity = s.activity.slice(0, 200);
  return s;
}
