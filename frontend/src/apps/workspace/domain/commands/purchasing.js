import { requireValue, number, cents } from "../shared/rules.js";

/** Purchasing workflow. Receiving adjusts only actual quantities and writes
 * inventory movements together with the order; failure discards the entire working copy. */
export function purchasing(type, { s, p, now, id, manage }) {
  let message = "";
  switch (type) {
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
      message = {
        kind: "order.advance",
        entityId: o.id,
        number: o.number,
        status: next,
      };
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
            at: now,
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
        at: now,
      });
      message = `${o.number}: ${complete ? "поставка принята" : "частичная приёмка"}`;
      break;
    }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
