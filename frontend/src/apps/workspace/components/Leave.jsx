import { getLanguage } from "../i18n/messages.js";
const lt = (bg, en) => (getLanguage() === "en" ? en : bg);
import React, { useState } from "react";
import {
  leaveDates,
  leavePolicy,
  usedLeave,
  leaveDocuments,
} from "../domain/leave.js";
import { localDate } from "../data/seed.js";
const kinds = () => ({
  paid: lt("Платен отпуск", "Paid leave"),
  unpaid: lt("Неплатен отпуск", "Unpaid leave"),
  sick: lt("Болничен", "Sick leave"),
});
const statuses = () => ({
  pending: lt("Очаква решение", "Pending"),
  approved: lt("Одобрен", "Approved"),
  rejected: lt("Отказан", "Rejected"),
  cancelled: lt("Отменен", "Cancelled"),
});
export function Leave({ state, actor, dispatch }) {
  const [open, setOpen] = useState(false),
    [year, setYear] = useState(new Date().getFullYear()),
    [from, setFrom] = useState(localDate()),
    [until, setUntil] = useState(localDate()),
    [kind, setKind] = useState("paid"),
    [error, setError] = useState(""),
    [revision, refresh] = useState(0);
  const own =
      actor.personId || state.people.find((x) => x.name === actor.name)?.id,
    owner =
      actor.isOwner === true || ["owner", "developer"].includes(actor.role),
    policy = leavePolicy(state, own, year);
  const requests = (state.leaveRequests || []).filter(
    (x) => (owner || x.person === own) && x.from.startsWith(String(year)),
  );
  let days = 0;
  try {
    days = leaveDates(
      from,
      until,
      kind,
      leavePolicy(state, own, from.slice(0, 4)),
    ).length;
  } catch {}
  async function attach(r, file) {
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw Error("5 MiB");
      const a = new Uint8Array(await file.arrayBuffer());
      if (
        !(
          (a[0] === 37 && a[1] === 80 && a[2] === 68 && a[3] === 70) ||
          (a[0] === 137 && a[1] === 80 && a[2] === 78 && a[3] === 71) ||
          (a[0] === 255 && a[1] === 216 && a[2] === 255)
        )
      )
        throw Error("PDF / PNG / JPEG");
      leaveDocuments.set(r.id, file);
      refresh(revision + 1);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  function decide(r, action) {
    const note = ["reject", "cancel"].includes(action)
      ? window.prompt(lt("Причина за решението", "Reason for decision"))
      : "";
    if (note === null) return;
    dispatch("leave.decision", { id: r.id, action, note });
  }
  return (
    <section
      className="leave-panel"
      aria-label={lt("Отпуски и болнични", "Leave and sickness")}
    >
      <div className="leave-heading">
        <div>
          <span className="eyebrow">EKIPO · {lt("Отсъствия", "Time off")}</span>
          <h2>{lt("Планирайте почивката си", "Plan your time off")}</h2>
        </div>
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {open
            ? lt("Скрий", "Hide")
            : lt("Заявки и настройки", "Requests and settings")}{" "}
          {requests.filter((x) => x.status === "pending").length > 0 &&
            `(${requests.filter((x) => x.status === "pending").length})`}
        </button>
      </div>
      <div className="leave-balances">
        {["paid", "unpaid"].map((k) => (
          <div key={k}>
            <span>{kinds()[k]}</span>
            <strong>
              {policy[k] - usedLeave(state, own, year, k)}{" "}
              <small>/ {policy[k]}</small>
            </strong>
            <span>
              {lt("дни остават", "days remaining")} · {year}
            </span>
          </div>
        ))}
        <div>
          <span>{lt("Болничен", "Sick leave")}</span>
          <strong>{usedLeave(state, own, year, "sick")}</strong>
          <span>{lt("отчетени календарни дни", "recorded calendar days")}</span>
        </div>
      </div>
      {open && (
        <>
          <label>
            {lt("Година", "Year")}
            <input
              type="number"
              min="2020"
              max="2100"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            />
          </label>
          <p>
            {lt(
              "Само одобрените заявки намаляват остатъка. Собственикът задава годишните лимити за всеки служител.",
              "Only approved requests reduce balances. The owner sets annual allowances for each employee.",
            )}
          </p>
          <form
            className="leave-form"
            onSubmit={(e) => {
              e.preventDefault();
              dispatch("leave.request", { kind, from, until });
            }}
          >
            <label>
              {lt("Вид", "Type")}
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                {Object.entries(kinds()).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {lt("От", "From")}
              <input
                required
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (until < e.target.value) setUntil(e.target.value);
                }}
              />
            </label>
            <label>
              {lt("До включително", "Through")}
              <input
                required
                type="date"
                min={from}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </label>
            <button type="submit" disabled={!days}>
              {lt("Изпрати заявка", "Request leave")} · {days}{" "}
              {lt("дни", "days")}
            </button>
          </form>
          <p className="muted">
            {lt(
              "Работните дни и празниците се задават от собственика. Болничните са по календарни дни и не намаляват отпуските. Медицинският документ се прикачва след заявката.",
              "The owner configures working days and holidays. Sickness counts calendar days and does not reduce leave. Attach the certificate after submitting.",
            )}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="leave-requests">
            {requests.length === 0 ? (
              <p>
                {lt(
                  "Няма заявки за тази година.",
                  "No requests for this year.",
                )}
              </p>
            ) : (
              requests
                .slice()
                .reverse()
                .map((r) => (
                  <article key={r.id} className={"leave-request " + r.status}>
                    <div>
                      <strong>
                        {r.name} · {kinds()[r.kind]}
                      </strong>
                      <span className="leave-state">
                        {statuses()[r.status]}
                      </span>
                    </div>
                    <p>
                      {r.from} — {r.until} · {r.dates.length}{" "}
                      {lt("дни", "days")}
                    </p>
                    {r.note && <p>{r.note}</p>}
                    {r.decidedBy && (
                      <small>
                        {r.decidedBy} · {r.decidedAt?.slice(0, 10)}
                      </small>
                    )}
                    <div className="leave-actions">
                      {r.kind === "sick" && (
                        <>
                          {r.person === own && r.status === "pending" && (
                            <label className="leave-file">
                              {lt("Прикачи документ", "Attach certificate")}
                              <input
                                type="file"
                                accept=".pdf,.png,.jpg,.jpeg"
                                onChange={(e) => attach(r, e.target.files[0])}
                              />
                            </label>
                          )}
                          {leaveDocuments.has(r.id) && (
                            <button
                              onClick={() => {
                                const u = URL.createObjectURL(
                                  leaveDocuments.get(r.id),
                                );
                                const a = document.createElement("a");
                                a.href = u;
                                a.download = "certificate";
                                a.click();
                                setTimeout(() => URL.revokeObjectURL(u), 1000);
                              }}
                            >
                              {lt("Документ", "Certificate")} ↓
                            </button>
                          )}
                        </>
                      )}
                      {r.person === own && r.status === "pending" && (
                        <button onClick={() => decide(r, "withdraw")}>
                          {lt("Оттегли", "Withdraw")}
                        </button>
                      )}
                      {owner && r.status === "pending" && (
                        <>
                          <button onClick={() => decide(r, "approve")}>
                            {lt("Одобри", "Approve")}
                          </button>
                          <button onClick={() => decide(r, "reject")}>
                            {lt("Откажи", "Reject")}
                          </button>
                        </>
                      )}
                      {owner && r.status === "approved" && (
                        <button onClick={() => decide(r, "cancel")}>
                          {lt(
                            "Отмени и върни дните",
                            "Cancel and restore days",
                          )}
                        </button>
                      )}
                    </div>
                  </article>
                ))
            )}
          </div>
          {owner && (
            <details>
              <summary>
                {lt(
                  "Лимити и работни дни по служител",
                  "Employee allowances and working days",
                )}
              </summary>
              {state.people.map((person) => (
                <PolicyForm
                  key={`${person.id}:${year}`}
                  person={person}
                  year={year}
                  policy={leavePolicy(state, person.id, year)}
                  dispatch={dispatch}
                />
              ))}
            </details>
          )}
          <p className="muted">
            {lt(
              "Уеб демонстрация: файловете остават само в паметта на този раздел и изчезват при презареждане. Използвайте само примерни документи.",
              "Web preview: files stay only in this tab’s memory and disappear on reload. Use sample documents only.",
            )}
          </p>
        </>
      )}
    </section>
  );
}
function PolicyForm({ person, year, policy, dispatch }) {
  const [paid, P] = useState(policy.paid),
    [unpaid, U] = useState(policy.unpaid),
    [days, D] = useState(policy.workdays),
    [holidays, H] = useState(policy.holidays.join(", "));
  return (
    <form
      className="leave-policy"
      onSubmit={(e) => {
        e.preventDefault();
        dispatch("leave.policy", {
          person: person.id,
          year,
          paid: Number(paid),
          unpaid: Number(unpaid),
          workdays: days,
          holidays: holidays
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
        });
      }}
    >
      <strong>{person.name}</strong>
      <label>
        {kinds().paid}
        <input
          type="number"
          min="0"
          max="366"
          required
          value={paid}
          onChange={(e) => P(e.target.value)}
        />
      </label>
      <label>
        {kinds().unpaid}
        <input
          type="number"
          min="0"
          max="366"
          required
          value={unpaid}
          onChange={(e) => U(e.target.value)}
        />
      </label>
      <div className="leave-weekdays">
        {[1, 2, 3, 4, 5, 6, 0].map((n, i) => (
          <label key={n}>
            <input
              type="checkbox"
              checked={days.includes(n)}
              onChange={() =>
                D(days.includes(n) ? days.filter((x) => x !== n) : [...days, n])
              }
            />
            {lt(
              ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"][i],
              ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"][i],
            )}
          </label>
        ))}
      </div>
      <label>
        {lt("Празници (YYYY-MM-DD, …)", "Holidays (YYYY-MM-DD, …)")}
        <input value={holidays} onChange={(e) => H(e.target.value)} />
      </label>
      <button>{lt("Запази", "Save")}</button>
    </form>
  );
}
