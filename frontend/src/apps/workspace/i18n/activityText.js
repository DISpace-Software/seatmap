import { tr } from "./messages.js";
import { money } from "./money.js";
import { stages, orderStages } from "./statusLabels.js";

/** Present typed audit facts in the current locale. Old snapshots retain their
 * source messages, so existing local data needs no destructive migration. */
export function activityText(record) {
  const event = record?.event;
  if (!event) return tr(record?.text || "");
  switch (event.kind) {
    case "task.stage":
      return `${event.title}: ${tr(stages[event.status])}`;
    case "order.advance":
      return tr("{0}: {1} (демо)", [
        event.number,
        tr(orderStages[event.status]),
      ]);
    case "invoice.pay":
      return tr("Учтена оплата {0} · {1}", [money(event.amount), event.number]);
    default:
      return tr(record.text || event.kind);
  }
}
