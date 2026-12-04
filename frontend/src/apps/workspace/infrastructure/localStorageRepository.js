import { trainingSeed } from "../data/trainingSeed.js";
const withTraining = data => ({...data, trainingCourses: data.trainingCourses ?? trainingSeed(), trainingProgress: data.trainingProgress ?? []});
const key = (tenant) => `seatmap.workspace.preview.v1.${tenant}`;
const collections = [
  "tasks",
  "products",
  "suppliers",
  "orders",
  "invoices",
  "people",
  "documents",
  "equipment",
  "events",
  "handover",
  "movements",
  "activity",
];
function validate(data, tenant) {
  if (
    !data ||
    data.version !== 1 ||
    data.tenant !== tenant ||
    !Number.isInteger(data.revision) ||
    data.revision < 0 ||
    collections.some((name) => !Array.isArray(data[name]))
  ) {
    throw Error("Локальные данные повреждены. Экспортируйте их перед сбросом.");
  }
  return data;
}
/** Local persistence adapter. Revision checks detect stale sequential writes;
 * localStorage does NOT provide atomic multi-tab compare-and-swap. A server
 * repository must enforce revision checks within its database transaction. */
export function createLocalStorageRepository({ storage, seed }) {
  function readRaw(tenant) {
    return storage.getItem(key(tenant));
  }
  function load(tenant) {
    const raw = readRaw(tenant);
    if (!raw) return withTraining(seed(tenant));
    try {
      return withTraining(validate(JSON.parse(raw), tenant));
    } catch {
      throw Error(
        "Локальные данные повреждены. Экспортируйте их перед сбросом.",
      );
    }
  }
  function save(next, expectedRevision) {
    validate(next, next.tenant);
    const current = load(next.tenant);
    if (
      current.revision !== expectedRevision ||
      next.revision !== expectedRevision + 1
    ) {
      throw Error("Данные изменились в другой вкладке. Обновите страницу.");
    }
    try {
      storage.setItem(key(next.tenant), JSON.stringify(next));
    } catch {
      throw Error(
        "Не удалось сохранить: хранилище браузера заполнено или недоступно. Уменьшите вложение.",
      );
    }
  }
  return {
    load,
    save,
    readRaw,
    reset(tenant) {
      storage.removeItem(key(tenant));
      return withTraining(seed(tenant));
    },
  };
}
