// Stable IDs are persisted; presentation labels and colors belong to the UI.
export const taskPriorities = Object.freeze(["urgent", "high", "normal", "low"]);
export const priorityRank = (value) => {
  const rank = taskPriorities.indexOf(value);
  return rank < 0 ? 2 : rank;
};
// Completed work must never remain in the overdue/urgent action queues.
export const isOverdue = (task, today) => Boolean(task.due && task.due < today && task.status !== "done");
export function sortTasks(tasks, order = "priority") {
  return [...tasks].sort((a, b) => {
    const completed = Number(a.status === "done") - Number(b.status === "done");
    const importance = priorityRank(a.priority) - priorityRank(b.priority);
    const deadline = (a.due || "9999").localeCompare(b.due || "9999");
    return completed || (order === "due" ? deadline || importance : importance || deadline);
  });
}
