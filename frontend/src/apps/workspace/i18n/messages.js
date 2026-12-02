import { catalog } from "./catalog.js";
export const languages = ["bg", "en", "ru"];
export const languageKey = "seatmap-workspace-language";
export function readLanguage(storage) {
  try {
    const saved = storage?.getItem(languageKey);
    return languages.includes(saved) ? saved : "bg";
  } catch {
    return "bg";
  }
}
let language = (() => {
  try {
    return readLanguage(globalThis.localStorage);
  } catch {
    return "bg";
  }
})();
export const getLanguage = () => language;
export const locale = () =>
  ({ bg: "bg-BG", en: "en-GB", ru: "ru-RU" })[language];
export function setLanguage(next) {
  if (!languages.includes(next)) return;
  language = next;
  try {
    localStorage.setItem(languageKey, next);
  } catch {
    /* Selection still works without storage. */
  }
}
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Old demo activity records contain rendered messages. Match only known, anchored
// system templates; arbitrary task/document content is never passed through here.
const templates = Object.entries(catalog)
  .filter(([key]) => /\{\d+\}/.test(key))
  .map(([key, value]) => ({
    key,
    value,
    pattern: new RegExp(
      "^" +
        key
          .split(/\{\d+\}/)
          .map(escape)
          .join("([\\s\\S]*?)") +
        "$",
    ),
  }));
export function translate(message, lang = language, values) {
  if (typeof message !== "string") return message;
  const entry = catalog[message];
  if (entry) {
    const result = lang === "ru" ? message : entry[lang] || entry.bg;
    return values
      ? result.replace(/\{(\d+)\}/g, (_, i) => String(values[i] ?? ""))
      : result;
  }
  if (lang === "ru") return message;
  for (const { key, pattern, value } of templates) {
    const match = pattern.exec(message);
    if (match)
      return (value[lang] || value.bg).replace(/\{(\d+)\}/g, (_, i) => {
        const captured = match[Number(i) + 1];
        // Only these parameters are system labels; names and user text remain verbatim.
        const isLabel =
          (key === "Опубликован график: {0}, неделя {1}" && i === "0") ||
          (key === "{0}: {1} (демо)" && i === "1");
        return isLabel ? translate(captured, lang) : captured;
      });
  }
  return message;
}
export const tr = (message, values) => translate(message, language, values);

export const formatNumber = (value, digits = 0) =>
  new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
