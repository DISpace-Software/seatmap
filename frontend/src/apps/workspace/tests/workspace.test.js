import { test } from "node:test";
import assert from "node:assert/strict";
import { execute } from "../application/execute.js";
import { seed, localDate } from "../data/seed.js";
const manager = { name: "Елена", role: "manager" },
  staff = { name: "Мартин", role: "staff" };
const run = (s, type, payload, actor = manager) =>
  execute(s, { type, payload }, actor);
test("partial delivery updates actual stock only, then completes without duplication", () => {
  let s = seed("casa");
  s = run(s, "order.receive", {
    id: "o1",
    quantities: [8, 2],
    note: "Недопоставка",
  });
  assert.equal(s.products[0].stock, 12);
  assert.equal(s.products[1].stock, 4);
  assert.equal(s.orders[0].status, "partial");
  s = run(s, "order.receive", { id: "o1", quantities: [2, 2] });
  assert.equal(s.products[0].stock, 14);
  assert.equal(s.orders[0].status, "received");
  assert.throws(() =>
    run(s, "order.receive", { id: "o1", quantities: [1, 0] }),
  );
});
test("invalid receipt is atomic and never mutates the source", () => {
  const s = seed("casa");
  const before = JSON.stringify(s);
  assert.throws(() =>
    run(s, "order.receive", { id: "o1", quantities: [4, 100] }),
  );
  assert.equal(JSON.stringify(s), before);
  assert.throws(
    () => run(s, "order.receive", { id: "o1", quantities: [1, 1] }),
    /причину/,
  );
  assert.throws(() =>
    run(s, "order.receive", { id: "o1", quantities: [0, 0] }),
  );
});
test("request approval and ordering follow explicit stages", () => {
  let s = seed("casa");
  s = run(s, "order.advance", { id: "o2" });
  assert.equal(s.orders[1].status, "approved");
  s = run(s, "order.advance", { id: "o2" });
  assert.equal(s.orders[1].status, "ordered");
  assert.throws(() => run(s, "order.advance", { id: "o2" }));
});
test("full delivery, invoice approval and partial payments reconcile", () => {
  let s = run(seed("casa"), "order.receive", { id: "o1", quantities: [10, 4] });
  s = run(s, "invoice.create", {
    order: "o1",
    number: "TEST-1",
    amount: 90,
    due: localDate(),
  });
  let i = s.invoices[0];
  assert.throws(
    () => run(s, "invoice.pay", { id: i.id, amount: 20, reference: "test" }),
    /согласуйте/,
  );
  s = run(s, "invoice.approve", { id: i.id });
  s = run(s, "invoice.pay", { id: i.id, amount: 30, reference: "1" });
  s = run(s, "invoice.pay", { id: i.id, amount: 60, reference: "2" });
  assert.equal(s.invoices[0].status, "paid");
  assert.equal(s.invoices[0].paid, 90);
  assert.equal(s.invoices[0].payments.length, 2);
});
test("invoice mismatch needs explicit reason and duplicate number rejected", () => {
  let s = run(seed("casa"), "order.receive", {
    id: "o1",
    quantities: [2, 1],
    note: "Часть поставки",
  });
  s = run(s, "invoice.create", {
    order: "o1",
    number: "TEST",
    amount: 100,
    due: localDate(),
  });
  assert.throws(
    () => run(s, "invoice.approve", { id: s.invoices[0].id }),
    /расхождение/,
  );
  s = run(s, "invoice.approve", {
    id: s.invoices[0].id,
    reason: "Согласован аванс",
  });
  assert.equal(s.invoices[0].status, "approved");
  assert.throws(
    () =>
      run(s, "invoice.create", { order: "o1", number: "test", amount: 100 }),
    /уже существует/,
  );
});
test("negative, zero and excessive payments rejected", () => {
  for (const n of [-1, 0, 1000, NaN])
    assert.throws(() =>
      run(seed("casa"), "invoice.pay", { id: "i1", amount: n, reference: "x" }),
    );
  assert.throws(() =>
    run(seed("casa"), "invoice.pay", { id: "i1", amount: 10, reference: "" }),
  );
});
test("staff cannot approve purchases, invoices or pay", () => {
  for (const [type, payload] of [
    ["order.advance", { id: "o2" }],
    ["invoice.approve", { id: "i1" }],
    ["invoice.pay", { id: "i1", amount: 1, reference: "x" }],
    ["stock.writeoff", { product: "p1", qty: 1, reason: "x" }],
  ])
    assert.throws(
      () => run(seed("casa"), type, payload, staff),
      /управляющему/,
    );
});
test("task ownership, checklist and review are enforced", () => {
  let s = seed("casa");
  assert.throws(() => run(s, "task.check", { id: "t1", index: 0 }, staff));
  assert.throws(() =>
    run(s, "task.stage", { id: "t2", status: "review" }, staff),
  );
  s = run(s, "task.check", { id: "t2", index: 0 }, staff);
  s = run(s, "task.stage", { id: "t2", status: "review" }, staff);
  assert.throws(() =>
    run(s, "task.stage", { id: "t2", status: "done" }, staff),
  );
  s = run(s, "task.stage", { id: "t2", status: "done" });
  assert.equal(s.tasks[1].status, "done");
  assert.throws(() => run(s, "task.stage", { id: "t1", status: "blocked" }));
});
test("writeoffs cannot make stock negative and create ledger movement", () => {
  let s = seed("casa");
  assert.throws(() =>
    run(s, "stock.writeoff", { product: "p1", qty: 5, reason: "x" }),
  );
  s = run(s, "stock.writeoff", {
    product: "p1",
    qty: 1,
    reason: "Повреждение",
  });
  assert.equal(s.products[0].stock, 3);
  assert.equal(s.movements[0].qty, -1);
});
test("template instantiation is idempotent by date and template", () => {
  let s = run(seed("casa"), "template.run", {
    template: "opening",
    date: localDate(),
  });
  assert.throws(() =>
    run(s, "template.run", { template: "opening", date: localDate() }),
  );
  s = run(s, "template.run", { template: "opening", date: localDate(1) });
  assert.equal(s.tasks.length, 8);
});
test("event tasks cannot be generated twice", () => {
  const s = run(seed("casa"), "event.tasks", { id: "ev1" });
  assert.equal(s.tasks.length, 9);
  assert.throws(() => run(s, "event.tasks", { id: "ev1" }));
});
test("document version preserves history and invalidates acknowledgements", () => {
  let s = run(seed("casa"), "document.ack", { id: "d1" }, staff);
  s = run(s, "document.add", {
    id: "d1",
    name: "Стандарт открытия зала",
    category: "Инструкции",
    text: "Новая версия",
  });
  const d = s.documents.find((d) => d.id === "d1");
  assert.equal(d.version, 2);
  assert.equal(d.history.length, 1);
  assert.deepEqual(d.acks, []);
  assert.throws(() =>
    run(s, "document.add", { name: "X", file: "data:text/html;base64,abc" }),
  );
});
test("repair creates linked task and audit records", () => {
  const s = run(
    seed("casa"),
    "equipment.issue",
    { id: "e2", text: "Не охлаждает", due: localDate() },
    staff,
  );
  assert.equal(s.equipment[1].status, "attention");
  assert.equal(s.tasks[0].equipment, "e2");
  assert.equal(s.activity[0].actor, "Мартин");
  assert.equal(s.revision, 1);
});
test("demo tenant data do not share references", () => {
  const a = seed("casa"),
    b = seed("cofein");
  const changed = run(a, "stock.writeoff", {
    product: "p1",
    qty: 1,
    reason: "x",
  });
  assert.equal(changed.tenant, "casa");
  assert.equal(b.products[0].stock, 4);
  assert.equal(a.products[0].stock, 4);
});
test("repository prevents stale overwrites and isolates tenant keys", async () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (k) => storage.get(k) || null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  const { createLocalStorageRepository } = await import(
    "../infrastructure/localStorageRepository.js"
  );
  const { load, save } = createLocalStorageRepository({
    storage: globalThis.localStorage,
    seed,
  });
  const a = load("casa");
  const changed = run(a, "handover.add", { text: "Смена" });
  save(changed, 0);
  assert.equal(load("casa").revision, 1);
  assert.equal(load("cofein").revision, 0);
  assert.throws(() => save(changed, 0), /другой вкладке/);
});

test("blocked task needs a reason and reopening clears the old blocker", () => {
  const initial = seed("casa");
  const task = initial.tasks[0];
  assert.throws(
    () =>
      run(initial, "task.stage", {
        id: task.id,
        status: "blocked",
        reason: "  ",
      }),
    /причину/,
  );
  assert.notEqual(initial.tasks[0].status, "blocked");
  const blocked = run(initial, "task.stage", {
    id: task.id,
    status: "blocked",
    reason: "Ожидаем подтверждение",
  });
  assert.equal(blocked.tasks[0].reason, "Ожидаем подтверждение");
  const reopened = run(blocked, "task.stage", {
    id: task.id,
    status: "progress",
  });
  assert.equal(reopened.tasks[0].reason, "");
  assert.equal(reopened.tasks[0].status, "progress");
});
test("task editing persists owner and deadline without replacing checklist or comments", () => {
  const initial = seed("casa");
  const task = initial.tasks[0];
  const payload = {
    id: task.id,
    title: "Проверить зал",
    owner: initial.people[1].name,
    due: localDate(),
    priority: "high",
  };
  const edited = run(initial, "task.update", payload);
  assert.equal(edited.tasks[0].owner, payload.owner);
  assert.equal(edited.tasks[0].title, payload.title);
  assert.deepEqual(edited.tasks[0].checklist, task.checklist);
  assert.deepEqual(edited.tasks[0].comments, task.comments);
  assert.throws(
    () => run(initial, "task.update", payload, staff),
    /управляющему/,
  );
  assert.throws(
    () => run(initial, "task.stage", { id: task.id, status: "unknown" }),
    /Неизвестный/,
  );
});
