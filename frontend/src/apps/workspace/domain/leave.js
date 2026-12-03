const lt = (bg) => bg;
export const leaveDocuments = new Map(); // Preview only: medical files are memory-only.
export const leavePolicy = (s, person, year) =>
  s.leavePolicies?.[`${person}:${year}`] || {
    paid: 20,
    unpaid: 60,
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
  };
export function leaveDates(from, until, kind, policy) {
  const a = new Date(`${from}T12:00:00Z`),
    b = new Date(`${until}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(until) ||
    !Number.isFinite(+a) ||
    !Number.isFinite(+b) ||
    a.toISOString().slice(0, 10) !== from ||
    b.toISOString().slice(0, 10) !== until ||
    until < from ||
    from.slice(0, 4) !== until.slice(0, 4)
  )
    throw Error(
      lt(
        "Изберете период в една календарна година.",
        "Choose dates within one calendar year.",
      ),
    );
  const dates = [];
  for (let d = a; d <= b; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    if (
      kind === "sick" ||
      (policy.workdays.includes(d.getUTCDay()) &&
        !policy.holidays.includes(key))
    )
      dates.push(key);
  }
  return dates;
}
export const usedLeave = (s, person, year, kind) =>
  (s.leaveRequests || [])
    .filter(
      (x) =>
        x.person === person &&
        x.from.startsWith(String(year)) &&
        x.kind === kind &&
        x.status === "approved",
    )
    .reduce((n, x) => n + x.dates.length, 0);
export function leave(type, { s, p, actor, now, id }) {
  const own = actor.personId || s.people.find((x) => x.name === actor.name)?.id;
  const owner =
    actor.isOwner === true || ["owner", "developer"].includes(actor.role);
  const fail = (bg, en) => {
    throw Error(lt(bg, en));
  };
  s.leaveRequests ||= [];
  s.leavePolicies ||= {};
  if (type === "leave.request") {
    if (!own || !["paid", "unpaid", "sick"].includes(p.kind))
      fail("Невалидна заявка.", "Invalid request.");
    const dates = leaveDates(
      p.from,
      p.until,
      p.kind,
      leavePolicy(s, own, p.from.slice(0, 4)),
    );
    if (!dates.length)
      fail("Няма работни дни в периода.", "No working days in this range.");
    if (
      s.leaveRequests.some(
        (x) =>
          x.person === own &&
          ["pending", "approved"].includes(x.status) &&
          x.from <= p.until &&
          x.until >= p.from,
      )
    )
      fail(
        "Има друга заявка за тези дати.",
        "An existing request overlaps these dates.",
      );
    s.leaveRequests.push({
      id: id(),
      person: own,
      name: actor.name,
      kind: p.kind,
      from: p.from,
      until: p.until,
      dates,
      status: "pending",
      createdAt: now,
    });
  } else if (type === "leave.policy") {
    if (!owner)
      fail(
        "Само собственикът променя лимитите.",
        "Only the owner can change allowances.",
      );
    if (
      !s.people.some((x) => x.id === p.person) ||
      !Number.isInteger(p.year) ||
      p.year < 2020 ||
      p.year > 2100 ||
      ![p.paid, p.unpaid].every(
        (n) => Number.isInteger(n) && n >= 0 && n <= 366,
      ) ||
      !p.workdays?.length ||
      p.workdays.some((n) => !Number.isInteger(n) || n < 0 || n > 6) ||
      !Array.isArray(p.holidays)
    )
      fail("Проверете настройките.", "Check policy values.");
    for (const date of p.holidays) leaveDates(date, date, "sick", p);
    if (p.holidays.some((x) => !x.startsWith(String(p.year))))
      fail(
        "Празниците трябва да са в избраната година.",
        "Holidays must be in the selected year.",
      );
    if (
      p.paid < usedLeave(s, p.person, p.year, "paid") ||
      p.unpaid < usedLeave(s, p.person, p.year, "unpaid")
    )
      fail("Лимитът е под използваните дни.", "Allowance is below used days.");
    s.leavePolicies[`${p.person}:${p.year}`] = {
      paid: p.paid,
      unpaid: p.unpaid,
      workdays: p.workdays,
      holidays: p.holidays,
    };
  } else {
    const r = s.leaveRequests.find((x) => x.id === p.id);
    if (!r) fail("Заявката не е намерена.", "Request not found.");
    if (p.action === "withdraw") {
      if (r.person !== own || r.status !== "pending")
        fail("Няма достъп.", "Not allowed.");
    } else {
      if (!owner)
        fail("Нужно е решение на собственика.", "Owner approval is required.");
      if (
        !["approve", "reject", "cancel"].includes(p.action) ||
        (p.action === "cancel"
          ? r.status !== "approved"
          : r.status !== "pending")
      )
        fail("Заявката вече е обработена.", "Request was already processed.");
      if (["reject", "cancel"].includes(p.action) && !p.note?.trim())
        fail("Посочете причина.", "Enter a reason.");
      if (p.action === "approve") {
        if (r.kind === "sick" && !leaveDocuments.has(r.id))
          fail(
            "Прикачете медицински документ.",
            "Attach a medical certificate.",
          );
        const policy = leavePolicy(s, r.person, r.from.slice(0, 4));
        if (
          r.kind !== "sick" &&
          usedLeave(s, r.person, r.from.slice(0, 4), r.kind) + r.dates.length >
            policy[r.kind]
        )
          fail("Недостатъчен остатък.", "Insufficient balance.");
        if (
          (s.schedule || []).some(
            (x) =>
              x.person === r.person && x.date >= r.from && x.date <= r.until,
          )
        )
          fail(
            "Има публикувани смени. Първо променете графика.",
            "Published shifts conflict. Update the schedule first.",
          );
      }
    }
    r.status =
      p.action === "approve"
        ? "approved"
        : p.action === "reject"
          ? "rejected"
          : "cancelled";
    r.decidedAt = now;
    r.decidedBy = actor.name;
    r.note = p.note?.trim().slice(0, 500) || "";
  }
  return lt("Заявката за отсъствие е обновена.", "Leave record updated.");
}
