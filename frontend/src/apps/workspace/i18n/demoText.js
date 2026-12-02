import { seed } from "../data/seed.js";
import { tr } from "./messages.js";

// Translate only untouched, known demo fixtures. User-authored content and edited
// fixtures remain verbatim, even when their text resembles an interface label.
const originals = new Map(
  Object.values(seed("casa"))
    .filter(Array.isArray)
    .flat()
    .filter((record) => record?.id)
    .map((record) => [record.id, record]),
);
export function demoText(record, field) {
  const value = record?.[field];
  if (
    record?.templateKey &&
    field === "title" &&
    ["Открытие ресторана", "Закрытие ресторана"].includes(value)
  )
    return tr(value);
  return originals.get(record?.id)?.[field] === value ? tr(value) : value;
}
export function demoChecklist(task, item) {
  const templateItems = [
    "Проверить чистоту",
    "Подготовить сервировку",
    "Проверить план бронирований",
    "Провести брифинг",
    "Проверить оборудование",
    "Провести уборку",
    "Передать смену",
    "Проверить закрытие помещений",
  ];
  if (task.templateKey && templateItems.includes(item.text))
    return tr(item.text);
  return originals
    .get(task.id)
    ?.checklist?.some((original) => original.text === item.text)
    ? tr(item.text)
    : item.text;
}
