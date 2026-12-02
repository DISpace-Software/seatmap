import { requireValue, number, cents } from "../shared/rules.js";

/** Inventory write-offs require a reason and cannot make stock negative.
 * Every adjustment creates a corresponding movement in the same transaction. */
export function inventory(type, { s, p, now, id, manage }) {
  let message = "";
  switch (type) {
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
        at: now,
      });
      message = `Списание: ${product.name}`;
      break;
    }
    default:
      throw Error("Неизвестная операция");
  }
  return message;
}
