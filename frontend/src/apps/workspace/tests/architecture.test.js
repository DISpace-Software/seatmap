import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execute, commandTypes } from "../application/execute.js";
import { createWorkspaceService } from "../application/workspaceService.js";
import { createLocalStorageRepository } from "../infrastructure/localStorageRepository.js";
import { seed } from "../data/seed.js";
import { activityText } from "../i18n/activityText.js";
import { setLanguage } from "../i18n/messages.js";
const root = fileURLToPath(new URL("../", import.meta.url));
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory()
      ? files(resolve(dir, f.name))
      : f.name.endsWith(".js")
        ? [resolve(dir, f.name)]
        : [],
  );
}
test("domain and application dependencies point inward and contain no browser I/O", () => {
  for (const layer of ["domain", "application"])
    for (const file of files(resolve(root, layer))) {
      const source = readFileSync(file, "utf8");
      for (const [, specifier] of source.matchAll(
        /(?:from\s+|import\s*\()['"]([^'"]+)['"]/g,
      )) {
        assert.ok(
          specifier.startsWith("."),
          `${file}: unexpected external dependency ${specifier}`,
        );
        const target = relative(root, resolve(dirname(file), specifier));
        assert.ok(
          target.startsWith("domain/") ||
            (layer === "application" && target.startsWith("application/")),
          `${file} -> ${target}`,
        );
      }
      assert.doesNotMatch(
        source,
        /\b(localStorage|sessionStorage|window|fetch)\s*[.(]|\bdocument\.(createElement|querySelector|getElementById|body)/,
        file,
      );
      if (layer === "domain")
        assert.doesNotMatch(source, /crypto\.|new Date\(\)/, file);
    }
});
const actor = { name: "Елена", role: "manager" };
const now = "2026-12-02T10:00:00.000Z";
const ids = () => {
  let n = 0;
  return () => `test-${++n}`;
};
test("clock and identity sources make command replay deterministic including nested timestamps", () => {
  const state = seed("casa"),
    command = { type: "task.comment", payload: { id: "t1", text: "Note" } };
  const first = execute(state, command, actor, now, ids());
  assert.deepEqual(first, execute(state, command, actor, now, ids()));
  assert.equal(first.tasks[0].comments[0].at, now);
  assert.equal(first.activity[0].at, now);
  assert.equal(state.tasks[0].comments.length, 0);
});
test("failed persistence never returns a successful command or mutates caller state", () => {
  const state = seed("casa"),
    original = structuredClone(state);
  const service = createWorkspaceService({
    repository: {
      save() {
        throw Error("quota");
      },
    },
    clock: () => now,
    createId: ids(),
  });
  assert.throws(
    () =>
      service.dispatch(
        state,
        {
          type: "stock.writeoff",
          payload: { product: "p1", qty: 1, reason: "demo" },
        },
        actor,
      ),
    /quota/,
  );
  assert.deepEqual(state, original);
});
test("command registry rejects prototype names; task statuses cannot bypass the enum", () => {
  assert.equal(new Set(commandTypes).size, commandTypes.length);
  for (const type of ["__proto__", "constructor", "toString", "unknown"])
    assert.throws(
      () => execute(seed("casa"), { type }, actor),
      /Неизвестная операция/,
    );
  for (const status of ["__proto__", "constructor", "toString"])
    assert.throws(
      () =>
        execute(
          seed("casa"),
          { type: "task.stage", payload: { id: "t1", status } },
          actor,
        ),
      /Неизвестный статус/,
    );
});
test("repository rejects corrupt snapshots and a stale write after storage reset", () => {
  const data = new Map(),
    storage = {
      getItem: (k) => data.get(k) || null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    };
  const repo = createLocalStorageRepository({ storage, seed });
  const first = execute(
    repo.load("casa"),
    { type: "handover.add", payload: { text: "note" } },
    actor,
    now,
    ids(),
  );
  repo.save(first, 0);
  const second = execute(
    first,
    { type: "handover.add", payload: { text: "note2" } },
    actor,
    now,
    ids(),
  );
  repo.reset("casa");
  assert.throws(() => repo.save(second, 1), /другой вкладке/);
  storage.setItem(
    "seatmap.workspace.preview.v1.casa",
    JSON.stringify({ ...seed("casa"), invoices: null }),
  );
  assert.throws(() => repo.load("casa"), /повреждены/);
  assert.equal(repo.load("cofein").tenant, "cofein");
});
test("audit retains facts and renders in the selected language without changing employee content", () => {
  const state = execute(
    seed("casa"),
    { type: "task.stage", payload: { id: "t1", status: "new" } },
    actor,
    now,
    ids(),
  );
  const record = state.activity[0];
  assert.equal(record.event.status, "new");
  try {
    setLanguage("en");
    assert.match(activityText(record), /: New$/);
    setLanguage("bg");
    assert.match(activityText(record), /: Нова$/);
  } finally {
    setLanguage("bg");
  }
});

test("application service commits, reloads and rejects a stale snapshot through the repository port", () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) || null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const repository = createLocalStorageRepository({ storage, seed });
  const service = createWorkspaceService({
    repository,
    clock: () => now,
    createId: ids(),
  });
  const initial = service.load("casa");
  const next = service.dispatch(
    initial,
    { type: "handover.add", payload: { text: "Ready" } },
    actor,
  );
  assert.deepEqual(service.load("casa"), next);
  assert.equal(next.handover[0].at, now);
  assert.throws(
    () =>
      service.dispatch(
        initial,
        { type: "handover.add", payload: { text: "Stale" } },
        actor,
      ),
    /другой вкладке/,
  );
  assert.deepEqual(service.load("casa"), next);
  assert.equal(service.load("cofein").revision, 0);
});
