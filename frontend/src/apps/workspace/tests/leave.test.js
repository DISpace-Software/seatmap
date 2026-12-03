import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../data/seed.js";
import { execute } from "../application/execute.js";
import {
  leaveDates,
  leavePolicy,
  usedLeave,
  leaveDocuments,
} from "../domain/leave.js";
const owner = { name: "Елена", role: "manager", isOwner: true, personId: "u1" },
  staff = { name: "София", role: "staff", personId: "u4" };
const run = (s, type, p, actor = staff) =>
  execute(s, { type, payload: p }, actor);
const base = () => ({ ...seed("casa"), schedule: [] });
const request = (s, kind = "paid", from = "2027-01-04", until = "2027-01-08") =>
  run(s, "leave.request", { kind, from, until });
test("working days, holidays, leap days and invalid dates", () => {
  const p = { ...leavePolicy({}, "u4", 2027), holidays: ["2027-01-04"] };
  assert.equal(leaveDates("2027-01-01", "2027-01-10", "paid", p).length, 5);
  assert.equal(leaveDates("2027-01-01", "2027-01-10", "sick", p).length, 10);
  assert.equal(leaveDates("2028-02-28", "2028-02-29", "sick", p).length, 2);
  for (const range of [
    ["2027-02-29", "2027-03-01"],
    ["2027-12-31", "2028-01-01"],
    ["2027-01-09", "2027-01-04"],
  ])
    assert.throws(() => leaveDates(...range, "paid", p));
});
test("pending does not debit; approval once; cancellation restores; owner only", () => {
  let s = request(base()),
    id = s.leaveRequests[0].id;
  assert.equal(usedLeave(s, "u4", 2027, "paid"), 0);
  assert.throws(() => run(s, "leave.decision", { id, action: "approve" }));
  s = run(s, "leave.decision", { id, action: "approve" }, owner);
  assert.equal(usedLeave(s, "u4", 2027, "paid"), 5);
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "approve" }, owner),
  );
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "cancel" }, owner),
  );
  s = run(
    s,
    "leave.decision",
    { id, action: "cancel", note: "Change of plans" },
    owner,
  );
  assert.equal(usedLeave(s, "u4", 2027, "paid"), 0);
});
test("overlap, exhausted balance, published shifts and private withdrawal", () => {
  let s = request(base()),
    id = s.leaveRequests[0].id;
  assert.throws(() => request(s));
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "withdraw" }, owner),
  );
  s.leavePolicies = { "u4:2027": { ...leavePolicy(s, "u4", 2027), paid: 4 } };
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "approve" }, owner),
  );
  s.leavePolicies["u4:2027"].paid = 20;
  s.schedule = [{ person: "u4", date: "2027-01-04" }];
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "approve" }, owner),
  );
  s = run(s, "leave.decision", { id, action: "withdraw" });
  assert.equal(s.leaveRequests[0].status, "cancelled");
});
test("sickness requires document and does not debit leave; quota cannot undercut used days", () => {
  let s = request(base(), "sick"),
    id = s.leaveRequests[0].id;
  assert.throws(() =>
    run(s, "leave.decision", { id, action: "approve" }, owner),
  );
  leaveDocuments.set(id, {});
  s = run(s, "leave.decision", { id, action: "approve" }, owner);
  leaveDocuments.delete(id);
  assert.equal(usedLeave(s, "u4", 2027, "paid"), 0);
  assert.equal(usedLeave(s, "u4", 2027, "sick"), 5);
  s = request(s, "paid", "2027-01-11", "2027-01-15");
  id = s.leaveRequests.at(-1).id;
  s = run(s, "leave.decision", { id, action: "approve" }, owner);
  assert.throws(() =>
    run(
      s,
      "leave.policy",
      {
        person: "u4",
        year: 2027,
        paid: 4,
        unpaid: 60,
        workdays: [1],
        holidays: [],
      },
      owner,
    ),
  );
  assert.throws(() =>
    run(s, "leave.policy", {
      person: "u4",
      year: 2027,
      paid: 20,
      unpaid: 60,
      workdays: [1],
      holidays: [],
    }),
  );
});
