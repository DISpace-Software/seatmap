import { offerDaysLabel } from "../../domain/afternoonOffer";
import { brandingPayload } from "../../config/tenantBranding";
import React from "react";
import { useTenantBranding } from "../../context/TenantBrandingContext";
import { API_BASE_URL } from "../../config/api";

export default function TenantBrandingSettings({ adminFetch }) {
  const { branding, reloadBranding } = useTenantBranding();
  const [draft, setDraft] = React.useState(branding);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const fields = { publicLeadMinutes: "Public lead · minutes", publicMaxReservationDaysAhead: "Public days ahead", publicLatestReservationTime: "Last public reservation", adminLatestReservationTime: "Last admin reservation", walkInOpeningTime: "Walk-in opening", walkInLatestTime: "Last walk-in", name: "Име / Name", phone: "Телефон / Phone", email: "Email", logoUrl: "Logo URL", addressBg: "Адрес · BG", addressEn: "Address · EN", addressRu: "Адрес · RU", openingHoursBg: "Работно време · BG", openingHoursEn: "Opening hours · EN", openingHoursRu: "Рабочее время · RU", timeZoneId: "Time zone", googleReviewUrl: "Google reviews URL", facebookUrl: "Facebook URL", instagramUrl: "Instagram URL" };
  async function save(event) {
    event.preventDefault();
    if (draft.afternoonOfferStart >= draft.afternoonOfferEnd) {
      setMessage("Крайният час трябва да е след началния."); return;
    }
    if (draft.afternoonOfferEnabled && !draft.afternoonOfferWebsite && !draft.afternoonOfferPhone) {
      setMessage("Изберете поне един канал за резервация."); return;
    }
    if (draft.afternoonOfferEnabled && draft.afternoonOfferPhone && !draft.phone.trim()) {
      setMessage("Добавете телефон на ресторанта за телефонната оферта."); return;
    }
    if (!draft.afternoonOfferDays) {
      setMessage("Изберете поне един ден за посещение."); return;
    }
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch(`${API_BASE_URL}/api/branding`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(brandingPayload(draft)) });
      if (!response.ok) throw new Error("Настройките не са запазени / Settings were not saved.");
      await reloadBranding();
      setMessage("Запазено / Saved");
    } catch (error) { setMessage(error.message || "Connection error"); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="mb-6 rounded-3xl border border-[#c9a56a]/25 bg-black/20 p-5">
    <h3 className="text-xl font-semibold">Ресторант и бранд / Restaurant branding</h3>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Object.entries(fields).map(([key, label]) => <label key={key} className="text-xs text-white/65">{label}<input name={`restaurantBranding.${key}`} type={typeof draft[key] === "number" ? "number" : "text"} value={draft[key]} required={key === "name"} onChange={(event) => setDraft((current) => ({ ...current, [key]: typeof current[key] === "number" ? Number(event.target.value) : event.target.value }))} className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white" /></label>)}</div>
    {<fieldset className="mt-6 rounded-2xl border border-[#c9a56a]/20 p-4">
      <legend className="px-2 font-semibold">Специална оферта · {branding.name}</legend>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={draft.afternoonOfferEnabled} onChange={(event) => setDraft((current) => ({ ...current, afternoonOfferEnabled: event.target.checked }))} />Показвай офертата на сайта</label>
      <p className="mt-2 text-xs text-white/60">Скриването на банера запазва настройките и условията. Включете го отново по всяко време.</p>
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium">Отстъпката важи при резервация:</legend>
        <div className="flex flex-wrap gap-5">{[["afternoonOfferWebsite", "През сайта"], ["afternoonOfferPhone", "По телефона"]].map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.checked }))} />{label}</label>)}</div>
      </fieldset>
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium">Дни на посещение, за които важи офертата</legend>
        <div className="mb-3 flex flex-wrap gap-3">
          {[[31, "Понеделник–петък"], [127, "Всеки ден"]].map(([mask, label]) => <button key={mask} type="button" aria-pressed={draft.afternoonOfferDays === mask} onClick={() => setDraft((current) => ({ ...current, afternoonOfferDays: mask }))} className="rounded-xl border border-[#c9a56a]/40 px-3 py-2 text-sm">{label}</button>)}
        </div>
        <div className="flex flex-wrap gap-4">{["Понеделник", "Вторник", "Сряда", "Четвъртък", "Петък", "Събота", "Неделя"].map((label, index) => <label key={label} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(draft.afternoonOfferDays & (1 << index))} onChange={(event) => { const checked = event.target.checked; setDraft((current) => ({ ...current, afternoonOfferDays: checked ? current.afternoonOfferDays | (1 << index) : current.afternoonOfferDays & ~(1 << index) })); }} />{label}</label>)}</div>
        <p className="mt-2 text-xs text-white/60">Денят е по местното време на ресторанта. Банерът остава видим и в останалите дни за бъдещи резервации.</p>
      </fieldset>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {[["afternoonOfferPercent", "Отстъпка (%)", "number"], ["afternoonOfferStart", "Посещение от", "time"], ["afternoonOfferEnd", "Посещение до (включително)", "time"]].map(([key, label, type]) => <label key={key} className="text-sm">{label}<input required type={type} min={type === "number" ? 1 : undefined} max={type === "number" ? 100 : undefined} value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: type === "number" ? Number(event.target.value) : event.target.value }))} className="mt-1 block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2" /></label>)}
      </div>
      <p className="mt-3 text-sm text-white/60">За час на посещение, не за час на създаване на резервацията. Допълнителни ограничения по продукти опишете в условията. Отстъпката се прилага от екипа към сметката; не променя автоматично цените на поръчките.</p>
      <div className="mt-4 grid gap-4">{[["Bg", "Условия · Български"], ["En", "Conditions · English"], ["Ru", "Условия · Русский"]].map(([suffix, label]) => <label key={suffix} className="text-sm">{label}<textarea rows={3} maxLength={2000} value={draft[`afternoonOfferTerms${suffix}`]} onChange={(event) => setDraft((current) => ({ ...current, [`afternoonOfferTerms${suffix}`]: event.target.value }))} placeholder="Допълнителни условия / Additional terms" className="mt-1 block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2" /></label>)}</div>
      <p className="mt-2 text-xs text-white/60">До 2000 символа на език. Ако липсва превод, показваме българските условия. Проверете условията преди публикуване — текстът не променя автоматично правилата или цените.</p>
      <p className="mt-3 text-sm text-[#e2c28e]">Преглед: −{draft.afternoonOfferPercent}% · {offerDaysLabel(draft)} · {draft.afternoonOfferStart}–{draft.afternoonOfferEnd}</p>
    </fieldset>}
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    <button disabled={busy} className="luxury-button mt-4 rounded-xl px-5 py-3 disabled:opacity-50">{busy ? "Запазване… / Saving…" : "Запази / Save"}</button>
  </form>;
}
