import { test } from "node:test";
import assert from "node:assert/strict";
import {
  suggestWeek,
  validateShift,
  policy,
  monday,
  addDays,
} from "../domain/schedule.js";
import { seed } from "../data/seed.js";
import { execute } from "../application/execute.js";
const people = seed("casa").people;
const week = "2026-12-07";
const shift = (overrides = {}) => ({
  id: "s1",
  person: "u2",
  department: "Кухня",
  date: week,
  start: "10:00",
  end: "18:00",
  ...overrides,
});
const run = (
  state,
  type,
  payload,
  actor = { name: "Елена", role: "manager" },
) => execute(state, { type, payload }, actor);
test("calendar handles Sunday, month and year boundaries", () => {
  assert.equal(monday("2026-12-13"), week);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(monday("2027-01-01"), "2026-12-28");
});
test("schedule rejects invalid dates, reversed hours, overlaps and unavailable employees", () => {
  assert.match(
    validateShift(shift({ date: "2026-02-31" }), [], people, []),
    /дату/,
  );
  assert.match(
    validateShift(shift({ start: "18:00", end: "10:00" }), [], people, []),
    /Смена/,
  );
  assert.match(
    validateShift(shift({ id: "other" }), [shift()], people, []),
    /пересекается/,
  );
  assert.match(
    validateShift(shift(), [], people, [{ person: "u2", date: week }]),
    /недоступен/,
  );
});
test("minimum rest is checked against adjacent weeks", () => {
  const previous = shift({
    id: "old",
    date: "2026-12-06",
    start: "15:00",
    end: "23:00",
  });
  assert.match(validateShift(shift(), [previous], people, []), /отдыха/);
  assert.equal(
    validateShift(shift({ start: "11:00" }), [previous], people, []),
    "",
  );
});
test("assistant respects weekly limit and explicitly reports staffing shortages", () => {
  const result = suggestWeek({
    week,
    department: "Кухня",
    start: "10:00",
    end: "18:00",
    count: 1,
    days: [0, 1, 2, 3, 4, 5, 6],
    people,
    shifts: [],
    unavailable: [],
    limits: policy,
  });
  assert.equal(result.added.length, 5);
  assert.equal(result.shortages.length, 2);
});
test("assistant balances hours, preserves assignments and is repeatable without duplicates", () => {
  const input = {
    week,
    department: "Зал",
    start: "10:00",
    end: "18:00",
    count: 1,
    days: [0, 1, 2, 3],
    people,
    shifts: [],
    unavailable: [],
    limits: policy,
  };
  const result = suggestWeek(input);
  assert.equal(result.added.filter((x) => x.person === "u1").length, 2);
  assert.equal(result.added.filter((x) => x.person === "u4").length, 2);
  assert.equal(suggestWeek({ ...input, shifts: result.added }).added.length, 0);
});
test("chef can publish kitchen only; staff cannot publish; bad batch is atomic", () => {
  const initial = seed("casa");
  const payload = {
    week,
    department: "Кухня",
    shifts: [shift()],
    limits: policy,
  };
  const chef = { name: "Мартин", role: "chef" };
  const result = run(initial, "schedule.save", payload, chef);
  assert.equal(result.schedule[0].published, true);
  assert.equal(initial.schedule, undefined);
  assert.throws(
    () =>
      run(initial, "schedule.save", { ...payload, department: "Зал" }, chef),
    /доступа/,
  );
  assert.throws(
    () =>
      run(initial, "schedule.save", payload, { name: "Мартин", role: "staff" }),
    /доступа/,
  );
  assert.throws(
    () =>
      run(initial, "schedule.save", {
        ...payload,
        shifts: [shift(), shift({ id: "s2" })],
      }),
    /пересекается/,
  );
  assert.equal(initial.schedule, undefined);
});
test("published shifts prevent conflicting unavailability and other employees cannot edit it", () => {
  const s = run(seed("casa"), "schedule.save", {
    week,
    department: "Кухня",
    shifts: [shift()],
    limits: policy,
  });
  assert.throws(
    () =>
      run(
        s,
        "schedule.unavailable",
        { person: "u2", date: week, unavailable: true },
        { name: "Мартин", role: "staff" },
      ),
    /опубликована/,
  );
  assert.throws(
    () =>
      run(
        s,
        "schedule.unavailable",
        { person: "u1", date: week, unavailable: true },
        { name: "Мартин", role: "staff" },
      ),
    /свою/,
  );
  const result = run(
    s,
    "schedule.unavailable",
    { person: "u2", date: addDays(week, 1), unavailable: true },
    { name: "Мартин", role: "staff" },
  );
  assert.equal(result.unavailable.length, 1);
});
test("republishing one department preserves other departments and weeks", () => {
  let s = run(seed("casa"), "schedule.save", {
    week,
    department: "Кухня",
    shifts: [shift()],
    limits: policy,
  });
  s = run(s, "schedule.save", {
    week,
    department: "Зал",
    shifts: [shift({ id: "s2", person: "u1", department: "Зал" })],
    limits: policy,
  });
  s = run(s, "schedule.save", {
    week,
    department: "Кухня",
    shifts: [],
    limits: policy,
  });
  assert.equal(s.schedule.length, 1);
  assert.equal(s.schedule[0].department, "Зал");
});
