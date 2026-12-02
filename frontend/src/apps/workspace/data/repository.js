import { seed } from "./seed.js";
const key = (tenant) => `seatmap.workspace.preview.v1.${tenant}`;
export function load(tenant) {
  const raw = localStorage.getItem(key(tenant));
  if (!raw) return seed(tenant);
  const data = JSON.parse(raw);
  if (
    data.version !== 1 ||
    data.tenant !== tenant ||
    !Array.isArray(data.tasks)
  )
    throw Error("Локальные данные повреждены. Экспортируйте их перед сбросом.");
  return data;
}
// Persist before rendering success. A stale browser tab must reload rather than
// overwrite a colleague's simulated changes. This is not a production database.
export function save(state, previousRevision) {
  const raw = localStorage.getItem(key(state.tenant));
  if (raw && JSON.parse(raw).revision !== previousRevision)
    throw Error("Данные изменились в другой вкладке. Обновите страницу.");
  try {
    localStorage.setItem(key(state.tenant), JSON.stringify(state));
  } catch {
    throw Error(
      "Не удалось сохранить: хранилище браузера заполнено или недоступно. Уменьшите вложение.",
    );
  }
}
export function reset(tenant) {
  localStorage.removeItem(key(tenant));
  return seed(tenant);
}
