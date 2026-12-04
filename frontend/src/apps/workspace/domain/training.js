import { requireValue } from "./shared/rules.js";
export const trainingDepartments = [
  "kitchen",
  "service",
  "bar",
  "management",
  "general",
];
export function validMaterialUrl(value) {
  if (!value) return true;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
}
export function training(type, { s, p, actor, now, id, manage }) {
  s.trainingCourses ||= [];
  s.trainingProgress ||= [];
  if (type === "training.save") {
    manage();
    const old = p.id ? s.trainingCourses.find((x) => x.id === p.id) : null;
    requireValue(!p.id || old, "Training not found");
    requireValue(
      !old || p.revision === old.revision,
      "Training changed. Reload before editing.",
    );
    requireValue(
      p.title?.trim() &&
        p.title.length <= 160 &&
        (p.description || "").length <= 2000 &&
        trainingDepartments.includes(p.department),
      "Invalid training details",
    );
    requireValue(
      Array.isArray(p.steps) && p.steps.length > 0 && p.steps.length <= 20,
      "Add 1–20 stages",
    );
    requireValue(
      p.steps.every(
        (x) =>
          x.title?.trim() &&
          x.title.length <= 160 &&
          x.body?.trim() &&
          x.body.length <= 10000 &&
          (x.url || "").length <= 2000 &&
          validMaterialUrl(x.url),
      ),
      "Each stage needs a title, instructions and an optional HTTPS link",
    );
    const course = {
      id: old?.id || id(),
      title: p.title.trim(),
      description: (p.description || "").trim(),
      department: p.department,
      revision: (old?.revision || 0) + 1,
      steps: p.steps.map((x) => ({
        id: id(),
        title: x.title.trim(),
        body: x.body.trim(),
        url: x.url || "",
      })),
      updatedAt: now,
    };
    if (old) s.trainingCourses[s.trainingCourses.indexOf(old)] = course;
    else {
      requireValue(s.trainingCourses.length < 100, "Training limit reached");
      s.trainingCourses.push(course);
    }
    return "Обучение сохранено";
  }
  const course = s.trainingCourses.find((x) => x.id === p.courseId);
  requireValue(
    course && course.revision === p.revision,
    "Training changed. Reload before continuing.",
  );
  const userId = type === "training.review" ? p.userId : actor.personId;
  requireValue(userId, "Employee required");
  let progress = s.trainingProgress.find(
    (x) =>
      x.courseId === course.id &&
      x.userId === userId &&
      x.revision === course.revision,
  );
  if (type === "training.review") {
    manage();
    requireValue(
      userId !== actor.personId,
      "A different manager must review your training",
    );
    requireValue(
      progress?.status === "review",
      "Training is not awaiting review",
    );
    requireValue(
      ["approved", "returned"].includes(p.decision) &&
        (p.feedback || "").length <= 2000 &&
        (p.decision !== "returned" || p.feedback?.trim()),
      "Add feedback when returning training",
    );
    progress.status = p.decision;
    progress.feedback = p.feedback || "";
    progress.reviewedBy = actor.personId;
    progress.updatedAt = now;
    return "Обучение проверено";
  }
  if (!progress) {
    progress = {
      courseId: course.id,
      userId,
      revision: course.revision,
      completedStepIds: [],
      status: "progress",
      updatedAt: now,
    };
    s.trainingProgress.push(progress);
  }
  if (type === "training.resubmit") {
    requireValue(progress.status === "returned", "Not returned");
    progress.status = "review";
  } else {
    requireValue(
      progress.status === "progress",
      "Training is awaiting review or completed",
    );
    const next = course.steps[progress.completedStepIds.length];
    requireValue(next?.id === p.stepId, "Complete stages in order");
    progress.completedStepIds.push(next.id);
    if (progress.completedStepIds.length === course.steps.length)
      progress.status = "review";
  }
  progress.updatedAt = now;
  return "Прогресс обучения сохранён";
}
