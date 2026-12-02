import { test } from "node:test";
import assert from "node:assert/strict";
import { execute } from "../application/execute.js";
import { seed } from "../data/seed.js";
import {
  minutesWorked,
  calculateSegments,
  monthTotals,
  fromLocal,
  localStamp,
} from "../domain/timekeeping.js";
const employee = { name: "Мартин", role: "staff" },
  owner = { name: "Елена", role: "manager", isOwner: true };
const run = (s, type, p, actor = employee, now = "2026-12-02T08:00:00Z") =>
  execute(s, { type, payload: p }, actor, now);
function completed() {
  let s = run(seed("casa"), "time.start", {});
  s = run(s, "time.break", {}, employee, "2026-12-02T12:00:00Z");
  s = run(s, "time.resume", {}, employee, "2026-12-02T12:30:00Z");
  return run(s, "time.stop", {}, employee, "2026-12-02T16:00:00Z");
}
test("clock cannot start twice; breaks deduct time and stop closes a break", () => {
  let s = run(seed("casa"), "time.start", {});
  assert.throws(() => run(s, "time.start", {}), /уже открыта/);
  s = run(s, "time.break", {}, employee, "2026-12-02T12:00:00Z");
  assert.throws(
    () => run(s, "time.break", {}, employee, "2026-12-02T13:00:00Z"),
    /уже начат/,
  );
  s = run(s, "time.stop", {}, employee, "2026-12-02T16:00:00Z");
  assert.equal(minutesWorked(s.timeEntries[0]), 240);
  assert.equal(s.timeEntries[0].status, "pending");
  assert.throws(() => run(s, "time.stop", {}), /Нет открытой/);
});
test("completed time is excluded until owner approval with a rate and mismatch reason", () => {
  let s = completed();
  const id = s.timeEntries[0].id;
  assert.equal(minutesWorked(s.timeEntries[0]), 450);
  assert.equal(monthTotals(s.timeEntries, "u2", "2026-12").amount, 0);
  assert.throws(() => run(s, "time.approve", { id }, employee), /владельцу/);
  assert.throws(() => run(s, "time.approve", { id }, owner), /расхождение/);
  assert.throws(
    () => run(s, "time.approve", { id, reason: "Вне графика" }, owner),
    /ставка/,
  );
  s = run(
    s,
    "rate.set",
    { person: "u2", rate: "10", from: "2026-12-01" },
    owner,
  );
  s = run(s, "time.approve", { id, reason: "Дополнительная смена" }, owner);
  assert.deepEqual(monthTotals(s.timeEntries, "u2", "2026-12"), {
    hours: 7.5,
    amount: 7500,
  });
  assert.throws(
    () => run(s, "time.approve", { id, reason: "test" }, owner),
    /непроверенную/,
  );
  const later = run(
    s,
    "rate.set",
    { person: "u2", rate: "20", from: "2026-12-02" },
    owner,
  );
  assert.equal(monthTotals(later.timeEntries, "u2", "2026-12").amount, 7500);
});
test("rate permissions, duplicate dates and invalid rates are enforced", () => {
  const s = seed("casa"),
    p = { person: "u2", rate: "10", from: "2026-12-01" };
  assert.throws(() => run(s, "rate.set", p), /владельцу/);
  assert.throws(() => run(s, "rate.set", { ...p, rate: -1 }, owner), /ставку/);
  const saved = run(s, "rate.set", p, owner);
  assert.throws(() => run(saved, "rate.set", p, owner), /уже задана/);
});
test("work crossing months splits minutes and effective rates at Sofia midnight", () => {
  const e = {
    person: "u2",
    start: "2026-11-30T21:00:00Z",
    end: "2026-12-01T01:00:00Z",
    breaks: [],
  };
  const segments = calculateSegments(e, [
    { person: "u2", from: "2026-11-01", cents: 1000 },
    { person: "u2", from: "2026-12-01", cents: 1200 },
  ]);
  assert.deepEqual(
    segments.map((s) => [s.date, s.minutes, s.amount]),
    [
      ["2026-11-30", 60, 1000],
      ["2026-12-01", 180, 3600],
    ],
  );
});
test("Sofia DST midnight and nonexistent local time handled", () => {
  assert.equal(fromLocal("2026-03-29T00:00"), "2026-03-28T22:00:00.000Z");
  assert.equal(fromLocal("2026-03-29T05:00"), "2026-03-29T02:00:00.000Z");
  assert.throws(() => fromLocal("2026-03-29T03:30"), /перевода/);
  assert.equal(localStamp("2026-12-02T08:00:00Z"), "2026-12-02T10:00");
});
test("correction preserves history and requires reapproval", () => {
  let s = completed();
  const id = s.timeEntries[0].id;
  s = run(s, "rate.set", { person: "u2", rate: 10, from: "2026-12-01" }, owner);
  s = run(s, "time.approve", { id, reason: "Вне графика" }, owner);
  s = run(
    s,
    "time.correct",
    {
      id,
      start: "2026-12-02T09:00",
      end: "2026-12-02T18:00",
      reason: "Пропущена отметка",
    },
    owner,
    "2026-12-02T18:00:00Z",
  );
  assert.equal(s.timeEntries[0].history.length, 1);
  assert.equal(s.timeEntries[0].status, "pending");
  assert.equal(monthTotals(s.timeEntries, "u2", "2026-12").amount, 0);
});
