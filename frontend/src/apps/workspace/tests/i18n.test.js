import test from "node:test";
import assert from "node:assert/strict";
import { catalog } from "../i18n/catalog.js";
import {
  readLanguage,
  translate,
  setLanguage,
  getLanguage,
  locale,
  formatNumber,
  languageKey,
} from "../i18n/messages.js";
import { demoText, demoChecklist } from "../i18n/demoText.js";
import { seed } from "../data/seed.js";

test("Bulgarian is the default even when storage is empty, invalid or blocked", () => {
  assert.equal(readLanguage(), "bg");
  assert.equal(readLanguage({ getItem: () => "de" }), "bg");
  assert.equal(
    readLanguage({
      getItem: () => {
        throw Error("blocked");
      },
    }),
    "bg",
  );
  for (const language of ["bg", "en", "ru"])
    assert.equal(readLanguage({ getItem: () => language }), language);
});
test("every message has Bulgarian and English with matching interpolation parameters", () => {
  const placeholders = (s) =>
    [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
  for (const [source, translations] of Object.entries(catalog)) {
    for (const language of ["bg", "en"]) {
      assert.ok(translations[language]?.trim(), `${source}: ${language}`);
      assert.deepEqual(
        placeholders(translations[language]),
        placeholders(source),
        source,
      );
    }
    assert.equal(translate(source, "ru"), source);
  }
});
test("language selection persists, validates input and changes date/number locale", () => {
  const previous = globalThis.localStorage;
  const storage = new Map();
  globalThis.localStorage = {
    setItem: (key, value) => storage.set(key, value),
  };
  try {
    setLanguage("en");
    assert.equal(storage.get(languageKey), "en");
    assert.equal(locale(), "en-GB");
    assert.equal(formatNumber(12.5, 1), "12.5");
    setLanguage("unsupported");
    assert.equal(getLanguage(), "en");
    setLanguage("bg");
    assert.equal(locale(), "bg-BG");
    assert.equal(formatNumber(12.5, 1), "12,5");
  } finally {
    globalThis.localStorage = previous;
    setLanguage("bg");
  }
});
test("messages interpolate safely and legacy activity keeps user content verbatim", () => {
  assert.equal(translate("{0} ч {1} мин", "en", [2, 15]), "2 h 15 min");
  assert.equal(
    translate("Не указана ставка на 2026-12-02", "en"),
    "No rate set for 2026-12-02",
  );
  assert.equal(
    translate("Создана задача «Кухня»", "en"),
    "Task created: “Кухня”",
  );
  assert.equal(
    translate("Опубликован график: Зал, неделя 2026-12-07", "en"),
    "Schedule published: Dining room, week 2026-12-07",
  );
  assert.equal(translate("Custom task: Привет", "en"), "Custom task: Привет");
  assert.equal(
    translate("{0} ч {1} мин", "en", ["<script>", 0]),
    "<script> h 0 min",
  );
});
test("only untouched demo content is translated; employee names and edited content are preserved", () => {
  setLanguage("en");
  try {
    const data = seed("casa"),
      task = data.tasks[0];
    assert.equal(
      demoText(task, "title"),
      "Prepare dining room for dinner service",
    );
    assert.equal(
      demoChecklist(task, task.checklist[0]),
      "Check table settings",
    );
    assert.equal(demoText({ ...task, title: "Кухня" }, "title"), "Кухня");
    assert.equal(
      demoText({ id: "custom", title: "Сегодня" }, "title"),
      "Сегодня",
    );
    assert.equal(demoText(data.people[0], "name"), "Елена");
    assert.equal(task.title, "Подготовить зал к вечерней посадке");
  } finally {
    setLanguage("bg");
  }
});

test("legacy task activity translates the status without translating the task title", () => {
  assert.equal(translate("Кухня: В работе", "en"), "Кухня: In progress");
  assert.equal(
    translate("PO-1: поставка принята", "bg"),
    "PO-1: доставката е приета",
  );
});
