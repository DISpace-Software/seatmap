import assert from "node:assert/strict";
import test from "node:test";
import { reopeningForDate } from "./restaurantClosure.js";

const first = { enabled: true, isActive: false, startDate: "2026-12-24", endDate: "2026-12-25", reopenDate: "2026-12-26" };
const second = { startDate: "2026-12-31", endDate: "2027-01-01", reopenDate: "2027-01-02" };
const calendar = { ...first, additionalPeriods: [second] };

test("Both inclusive holiday ranges use their own reopening date, even before the first closure", () => {
  for (const day of ["2026-12-24", "2026-12-25"]) {
    assert.equal(reopeningForDate(calendar, day), first.reopenDate);
  }
  for (const day of ["2026-12-31", "2027-01-01"]) {
    assert.equal(reopeningForDate(calendar, day), second.reopenDate);
  }
  for (const day of ["", "2026-12-23", "2026-12-26", "2026-12-27", "2026-12-30", "2027-01-02"]) {
    assert.equal(reopeningForDate(calendar, day), null);
  }
});

test("Older single-period responses and the global off switch still work", () => {
  assert.equal(reopeningForDate(first, first.startDate), first.reopenDate);
  assert.equal(reopeningForDate(first, second.startDate), null);
  assert.equal(reopeningForDate({ ...calendar, enabled: false }, second.endDate), null);
  assert.equal(reopeningForDate(null, second.startDate), null);
});

test("Neighbouring periods never advertise a closed reopening day", () => {
  const extra = { startDate: first.reopenDate, endDate: "2026-12-30" };
  assert.equal(reopeningForDate({ ...first, additionalPeriods: [second, extra] }, first.endDate), second.reopenDate);
});
