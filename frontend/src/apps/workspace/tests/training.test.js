import test from "node:test";
import assert from "node:assert/strict";
import { execute } from "../application/execute.js";
import { seed } from "../data/seed.js";
const owner = { name: "Owner", role: "manager", personId: "u1" },
  worker = { name: "Worker", role: "staff", personId: "u4" };
const payload = {
  title: "Bar",
  description: "Onboarding",
  department: "bar",
  steps: [
    {
      title: "Station",
      body: "Practise opening",
      url: "https://example.com/guide.pdf",
    },
    { title: "Close", body: "Practise closing", url: "" },
  ],
};
const cmd = (s, type, p, actor = worker) =>
  execute(s, { type: "training." + type, payload: p }, actor);
function create() {
  const s = cmd(seed("casa"), "save", payload, owner);
  return { s, c: s.trainingCourses[0] };
}
test("training follows stages, review and correction cycle with actor-owned progress", () => {
  let { s, c } = create();
  const base = { courseId: c.id, revision: c.revision };
  assert.throws(() => cmd(s, "complete", { ...base, stepId: c.steps[1].id }));
  s = cmd(s, "complete", { ...base, stepId: c.steps[0].id, userId: "u1" });
  assert.equal(s.trainingProgress[0].userId, "u4");
  s = cmd(s, "complete", { ...base, stepId: c.steps[1].id });
  assert.equal(s.trainingProgress[0].status, "review");
  assert.throws(() =>
    cmd(s, "review", { ...base, userId: "u4", decision: "approved" }),
  );
  assert.throws(() =>
    cmd(s, "review", { ...base, userId: "u4", decision: "returned" }, owner),
  );
  s = cmd(
    s,
    "review",
    { ...base, userId: "u4", decision: "returned", feedback: "Repeat closing" },
    owner,
  );
  s = cmd(s, "resubmit", base);
  s = cmd(s, "review", { ...base, userId: "u4", decision: "approved" }, owner);
  assert.equal(s.trainingProgress[0].status, "approved");
});
test("staff cannot author courses, unsafe material links fail atomically, stale versions rejected", () => {
  let { s, c } = create();
  const before = structuredClone(s);
  assert.throws(() => cmd(s, "save", payload));
  assert.throws(() =>
    cmd(
      s,
      "save",
      {
        ...payload,
        steps: [{ title: "X", body: "Y", url: "javascript:alert(1)" }],
      },
      owner,
    ),
  );
  assert.deepEqual(s, before);
  s = cmd(s, "save", { ...payload, id: c.id, revision: 1 }, owner);
  assert.equal(s.trainingCourses[0].revision, 2);
  assert.throws(() =>
    cmd(s, "complete", { courseId: c.id, revision: 1, stepId: c.steps[0].id }),
  );
  assert.throws(() =>
    cmd(s, "save", { ...payload, id: c.id, revision: 1 }, owner),
  );
});
test("manager cannot approve own training", () => {
  let { s, c } = create();
  const base = { courseId: c.id, revision: 1 };
  for (const step of c.steps)
    s = cmd(s, "complete", { ...base, stepId: step.id }, owner);
  assert.throws(() =>
    cmd(
      s,
      "review",
      { ...base, userId: owner.personId, decision: "approved" },
      owner,
    ),
  );
});
