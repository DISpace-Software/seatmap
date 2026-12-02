import { requireValue, number, cents } from "../shared/rules.js";

/** Invoice approval and payment records. No bank transfer occurs here.
 * Amounts are numeric EUR values; currency formatting belongs to presentation. */
export function finance(type, { s, p, now, id, manage }) {
  let message = "";
  switch (type) {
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
        at: now,
      });
      if (i.paid === i.amount) i.status = "paid";
      message = {
        kind: "invoice.pay",
        entityId: i.id,
        number: i.number,
        amount: n,
      };
      break;
    }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
