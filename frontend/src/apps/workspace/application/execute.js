import { training } from "../domain/training.js";
import { leave } from "../domain/leave.js";
import { chat } from "../domain/chat.js";
import { createCommandContext } from "../domain/shared/commandContext.js";
import { tasks } from "../domain/commands/tasks.js";
import { purchasing } from "../domain/commands/purchasing.js";
import { finance } from "../domain/commands/finance.js";
import { inventory } from "../domain/commands/inventory.js";
import { documents } from "../domain/commands/documents.js";
import { operations } from "../domain/commands/operations.js";
import { scheduling } from "../domain/commands/scheduling.js";
import { applyTimeCommand } from "../domain/timekeeping.js";
import { requireValue } from "../domain/shared/rules.js";
const timekeeping = (type, { s, p, actor, now, id }) =>
  applyTimeCommand(s, type, p, actor, now, id);
const handlers = new Map([
  ...["training.save", "training.complete", "training.review", "training.resubmit"].map(type => [type, training]),
  ...["leave.request", "leave.decision", "leave.policy"].map(type => [type, leave]),
  ...["chat.channel", "chat.send", "chat.react", "chat.pin", "chat.edit", "chat.delete"].map(type => [type, chat]),
  ["task.update", tasks],
  ["task.create", tasks],
  ["task.stage", tasks],
  ["task.check", tasks],
  ["task.comment", tasks],
  ["template.run", tasks],
  ["order.create", purchasing],
  ["order.advance", purchasing],
  ["order.receive", purchasing],
  ["invoice.create", finance],
  ["invoice.approve", finance],
  ["invoice.pay", finance],
  ["stock.writeoff", inventory],
  ["document.add", documents],
  ["document.ack", documents],
  ["handover.add", operations],
  ["handover.ack", operations],
  ["equipment.issue", operations],
  ["event.tasks", operations],
  ["event.create", operations],
  ["schedule.save", scheduling],
  ["schedule.unavailable", scheduling],
  ["shift.edit", scheduling],
  ["rate.set", timekeeping],
  ["time.start", timekeeping],
  ["time.break", timekeeping],
  ["time.resume", timekeeping],
  ["time.stop", timekeeping],
  ["time.correct", timekeeping],
  ["time.approve", timekeeping],
]);
export const commandTypes = Object.freeze([...handlers.keys()]);
/** Application transaction: validate one command on a clone, then return one new
 * revision and audit record. Persistence is the application's responsibility.
 * Clock and ID dependencies can be supplied for deterministic replay/tests. */
export function execute(
  state,
  command,
  actor,
  now = new Date().toISOString(),
  createId = () => crypto.randomUUID(),
) {
  const handler = handlers.get(command?.type);
  requireValue(handler, "Неизвестная операция");
  const s = structuredClone(state),
    p = command.payload || {};
  const context = createCommandContext(s, p, actor, now, createId);
  const text = handler(command.type, context);
  s.revision++;
  s.activity.unshift({
    id: createId(),
    ...(typeof text === "string" ? { text } : { event: text }),
    actor: actor.name,
    at: now,
  });
  s.activity = s.activity.slice(0, 200);
  return s;
}
