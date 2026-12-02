// Civil-date arithmetic avoids UTC day shifts in the restaurant's calendar.
export function addDays(date, count) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + count);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function monday(date) {
  return addDays(date, -(new Date(`${date}T12:00:00`).getDay() + 6) % 7);
}
export const minutes = (time) => {
  if (!/^\d{2}:\d{2}$/.test(time || "")) return NaN;
  const [h, m] = time.split(":").map(Number);
  return h < 24 && m < 60 ? h * 60 + m : NaN;
};
export const hours = (shift) =>
  (minutes(shift.end) - minutes(shift.start)) / 60;
export const canPlan = (actor) => ["manager", "chef"].includes(actor.role);
export const inScope = (actor, department) =>
  actor.role === "manager" || (actor.role === "chef" && department === "Кухня");
export const policy = { maxHours: 40, minRest: 12 };
export function validateShift(
  shift,
  shifts,
  people,
  unavailable,
  limits = policy,
) {
  const person = people.find((p) => p.id === shift.person);
  if (!person || person.department !== shift.department)
    return "Сотрудник должен работать в выбранном отделе";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(shift.date || "") ||
    addDays(shift.date, 0) !== shift.date
  )
    return "Укажите корректную дату";
  if (!(hours(shift) > 0) || hours(shift) > 12)
    return "Смена: до 12 часов, начало раньше окончания. Ночную смену разделите по датам.";
  if (
    unavailable.some((x) => x.person === shift.person && x.date === shift.date)
  )
    return "Сотрудник недоступен в этот день";
  const own = shifts.filter(
    (x) => x.person === shift.person && x.id !== shift.id,
  );
  const week = monday(shift.date);
  if (
    own
      .filter((x) => monday(x.date) === week)
      .reduce((sum, x) => sum + hours(x), 0) +
      hours(shift) >
    limits.maxHours
  )
    return "Превышен недельный лимит часов";
  for (const other of own) {
    // Day offsets use noon and rounded civil-day differences, including DST days.
    const offset =
      Math.round(
        (new Date(`${other.date}T12:00:00`) -
          new Date(`${shift.date}T12:00:00`)) /
          86400000,
      ) * 1440;
    const start = offset + minutes(other.start),
      end = offset + minutes(other.end);
    const gap = Math.max(
      start - minutes(shift.end),
      minutes(shift.start) - end,
    );
    if (gap < 0) return "Смена пересекается с другой сменой";
    if (gap < limits.minRest * 60) return "Недостаточно отдыха между сменами";
  }
  return "";
}
// Greedy, deterministic suggestion: fill feasible slots, prefer the least weekly hours.
// This is not an optimal solver; shortages are explicit and never silently overbooked.
export function suggestWeek({
  week,
  department,
  start,
  end,
  count,
  days,
  people,
  shifts,
  unavailable,
  limits,
}) {
  if (!Number.isInteger(count) || count < 1 || count > 10 || !days.length)
    throw Error("Выберите дни и число сотрудников от 1 до 10");
  if (!(hours({ start, end }) > 0) || hours({ start, end }) > 12)
    throw Error("Проверьте время смены");
  if (
    !(
      limits.maxHours > 0 &&
      limits.maxHours <= 80 &&
      limits.minRest >= 0 &&
      limits.minRest <= 48
    )
  )
    throw Error("Проверьте ограничения нагрузки");
  const result = [...shifts],
    added = [],
    shortages = [];
  for (const day of days) {
    const date = addDays(week, day);
    const covered = result.filter(
      (s) =>
        s.date === date &&
        s.department === department &&
        minutes(s.start) <= minutes(start) &&
        minutes(s.end) >= minutes(end),
    ).length;
    for (let slot = covered; slot < count; slot++) {
      const candidates = people
        .filter((p) => p.department === department)
        .map((p) => ({
          person: p,
          load: result
            .filter((s) => s.person === p.id && monday(s.date) === week)
            .reduce((n, s) => n + hours(s), 0),
        }))
        .sort(
          (a, b) => a.load - b.load || a.person.id.localeCompare(b.person.id),
        );
      const candidate = candidates.find(
        ({ person }) =>
          !validateShift(
            { person: person.id, department, date, start, end },
            result,
            people,
            unavailable,
            limits,
          ),
      );
      if (!candidate) {
        shortages.push({ date, missing: count - slot });
        break;
      }
      const shift = {
        // Stable draft identity makes the same planning input reproducible.
        id: `suggested:${candidate.person.id}:${date}:${start}:${end}`,
        person: candidate.person.id,
        department,
        date,
        start,
        end,
      };
      result.push(shift);
      added.push(shift);
    }
  }
  return { added, shortages };
}
