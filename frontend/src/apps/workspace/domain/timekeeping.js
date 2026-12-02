// Demo clock is injected by execute's optional argument for deterministic tests.
// Production must use server time and authenticated identities, never browser time.
export const zone = "Europe/Sofia";
export const civilDate = (value) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
export const clockTime = (value) =>
  new Intl.DateTimeFormat("ru-RU", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
const check = (condition, message) => {
  if (!condition) throw Error(message);
};
export const minutesWorked = (entry, until = new Date().toISOString()) => {
  const end = Date.parse(entry.end || until);
  const pause = (entry.breaks || []).reduce(
    (n, b) =>
      n +
      Math.max(
        0,
        Date.parse(b.end || entry.end || until) - Date.parse(b.start),
      ),
    0,
  );
  return Math.max(0, (end - Date.parse(entry.start) - pause) / 60000);
};
export function localStamp(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (name) => parts.find((p) => p.type === name).value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}
export function fromLocal(value) {
  const target = Date.parse(`${value}:00Z`);
  check(Number.isFinite(target), "Укажите корректные дату и время");
  let guess = target;
  for (let i = 0; i < 3; i++)
    guess += target - Date.parse(`${localStamp(guess)}:00Z`);
  check(
    localStamp(guess) === value,
    "Такого местного времени нет из-за перевода часов",
  );
  return new Date(guess).toISOString();
}
function midnight(date) {
  return Date.parse(fromLocal(`${date}T00:00`));
}
function nextDate(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export function calculateSegments(entry, rates) {
  check(entry.end, "Смена ещё не завершена");
  check(
    Date.parse(entry.end) - Date.parse(entry.start) <= 7 * 86400000,
    "Смена длиннее 7 дней: сначала исправьте время",
  );
  const result = [];
  for (
    let date = civilDate(entry.start);
    midnight(date) < Date.parse(entry.end);
    date = nextDate(date)
  ) {
    const start = Math.max(Date.parse(entry.start), midnight(date)),
      end = Math.min(Date.parse(entry.end), midnight(nextDate(date)));
    const pauses = (entry.breaks || []).reduce(
      (n, b) =>
        n +
        Math.max(
          0,
          Math.min(end, Date.parse(b.end)) -
            Math.max(start, Date.parse(b.start)),
        ),
      0,
    );
    const minutes = Math.max(0, (end - start - pauses) / 60000);
    if (!minutes) continue;
    const rate = rates
      .filter((r) => r.person === entry.person && r.from <= date)
      .sort((a, b) => b.from.localeCompare(a.from))[0];
    check(rate, `Не указана ставка на ${date}`);
    result.push({
      date,
      minutes,
      rate: rate.cents,
      amount: Math.round((minutes * rate.cents) / 60),
    });
  }
  return result;
}
export function applyTimeCommand(s, type, p, actor, now) {
  const own = s.people.find((x) => x.name === actor.name);
  check(own, "Сотрудник не найден");
  s.timeEntries ||= [];
  s.payRates ||= [];
  const entries = s.timeEntries;
  const owner = () => check(actor.isOwner, "Доступно только владельцу");
  if (type === "rate.set") {
    owner();
    check(
      s.people.some((x) => x.id === p.person),
      "Сотрудник не найден",
    );
    check(
      /^\d{4}-\d{2}-\d{2}$/.test(p.from) &&
        civilDate(midnight(p.from)) === p.from,
      "Укажите дату начала ставки",
    );
    check(
      Number.isFinite(Number(p.rate)) &&
        Number(p.rate) > 0 &&
        Number(p.rate) <= 10000,
      "Проверьте часовую ставку",
    );
    check(
      !s.payRates.some((x) => x.person === p.person && x.from === p.from),
      "На эту дату ставка уже задана. Добавьте новую дату действия.",
    );
    s.payRates.push({
      id: crypto.randomUUID(),
      person: p.person,
      from: p.from,
      cents: Math.round(Number(p.rate) * 100),
    });
    return "Часовая ставка сохранена";
  }
  const active = entries.find((x) => x.person === own.id && !x.end);
  if (type === "time.start") {
    check(!active, "У вас уже открыта смена");
    check(
      !entries.some(
        (x) =>
          x.person === own.id && x.end && Date.parse(x.end) > Date.parse(now),
      ),
      "Время устройства раньше последней отметки",
    );
    const date = civilDate(now);
    const shift = (s.schedule || []).find(
      (x) => x.person === own.id && x.date === date,
    );
    entries.push({
      id: crypto.randomUUID(),
      person: own.id,
      start: now,
      end: null,
      breaks: [],
      status: "running",
      planned: shift
        ? { date: shift.date, start: shift.start, end: shift.end }
        : null,
    });
    return "Начало работы отмечено";
  }
  if (["time.break", "time.resume", "time.stop"].includes(type)) {
    check(active, "Нет открытой смены");
    check(
      Date.parse(now) >= Date.parse(active.start),
      "Время устройства изменилось. Проверьте часы.",
    );
    const last = active.breaks.at(-1);
    check(
      !last || Date.parse(now) >= Date.parse(last.end || last.start),
      "Время устройства раньше последней отметки",
    );
    const pause = active.breaks.find((b) => !b.end);
    if (type === "time.break") {
      check(!pause, "Перерыв уже начат");
      active.breaks.push({ start: now, end: null });
      return "Начат неоплачиваемый перерыв";
    }
    if (type === "time.resume") {
      check(pause, "Перерыв не начат");
      check(Date.parse(now) >= Date.parse(pause.start), "Некорректное время");
      pause.end = now;
      return "Работа возобновлена";
    }
    if (pause) pause.end = now;
    active.end = now;
    active.status = "pending";
    return "Смена завершена и ожидает подтверждения";
  }
  owner();
  const entry = entries.find((x) => x.id === p.id);
  check(entry, "Запись не найдена");
  if (type === "time.correct") {
    p = { ...p, start: fromLocal(p.start), end: fromLocal(p.end) };
    check(p.reason?.trim(), "Укажите причину исправления");
    check(
      Number.isFinite(Date.parse(p.start)) &&
        Number.isFinite(Date.parse(p.end)) &&
        Date.parse(p.end) > Date.parse(p.start) &&
        Date.parse(p.end) <= Date.parse(now),
      "Проверьте начало и конец работы",
    );
    check(
      !entries.some(
        (x) =>
          x.id !== entry.id &&
          x.person === entry.person &&
          Date.parse(x.start) < Date.parse(p.end) &&
          Date.parse(x.end || now) > Date.parse(p.start),
      ),
      "Исправление пересекается с другой записью",
    );
    check(
      (entry.breaks || []).every(
        (b) =>
          b.end &&
          Date.parse(b.start) >= Date.parse(p.start) &&
          Date.parse(b.end) <= Date.parse(p.end),
      ),
      "Сначала проверьте перерывы: они должны оставаться внутри смены",
    );
    entry.history ||= [];
    entry.history.push({
      start: entry.start,
      end: entry.end,
      status: entry.status,
      segments: entry.segments,
      reason: p.reason,
      at: now,
    });
    entry.start = p.start;
    entry.end = p.end;
    entry.status = "pending";
    delete entry.segments;
    return "Время исправлено. Требуется повторное подтверждение";
  }
  if (type === "time.approve") {
    check(
      entry.end && entry.status === "pending",
      "Подтвердить можно только завершённую непроверенную смену",
    );
    const planned = entry.planned
      ? midnight(entry.planned.date) +
        Number(entry.planned.start.slice(0, 2)) * 3600000 +
        Number(entry.planned.start.slice(3)) * 60000
      : null;
    const plannedEnd = entry.planned
      ? midnight(entry.planned.date) +
        Number(entry.planned.end.slice(0, 2)) * 3600000 +
        Number(entry.planned.end.slice(3)) * 60000
      : null;
    const mismatch =
      !planned ||
      Math.abs(Date.parse(entry.start) - planned) > 15 * 60000 ||
      Math.abs(Date.parse(entry.end) - plannedEnd) > 15 * 60000 ||
      minutesWorked(entry) > 16 * 60;
    check(
      !mismatch || p.reason?.trim(),
      "Есть расхождение с графиком: укажите пояснение подтверждения",
    );
    entry.segments = calculateSegments(entry, s.payRates);
    entry.status = "approved";
    entry.approvedAt = now;
    entry.approvedBy = actor.name;
    entry.approvalReason = p.reason || "";
    return "Часы подтверждены и включены в начисления";
  }
  throw Error("Неизвестная операция учёта времени");
}
export function monthTotals(entries, person, month) {
  const segments = entries
    .filter((e) => e.person === person && e.status === "approved")
    .flatMap((e) => e.segments || [])
    .filter((s) => s.date.startsWith(month));
  return {
    hours: segments.reduce((n, s) => n + s.minutes, 0) / 60,
    amount: segments.reduce((n, s) => n + s.amount, 0),
  };
}
