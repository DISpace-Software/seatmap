import { requireValue } from "./rules.js";

/** Shared demo actor policies. These business checks are not authentication:
 * a production API must derive the actor from its trusted session. */
export function createCommandContext(s, p, actor, now, id) {
  const manager = actor.role === "manager";
  const manage = () =>
    requireValue(manager, "Это действие доступно управляющему.");
  const task = () => {
    const found = s.tasks.find((t) => t.id === p.id);
    requireValue(found, "Задача не найдена");
    requireValue(
      manager || found.owner === actor.name,
      "Задача назначена другому сотруднику",
    );
    return found;
  };
  return { s, p, actor, now, id, manage, manager, task };
}
