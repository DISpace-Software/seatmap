import { useState, useEffect } from "react";
import { API_BASE_URL } from "../../../config/api";
import { adminLocalText } from "../../../i18n/adminText.js";
import "./guest-signals.css";

export function GuestSignals({ guest, language, detail = false }) {
  if (!guest || !(guest.isVip || guest.frequentNoShow || guest.isRegularCustomer)) return null;
  const t = (...labels) => adminLocalText(language, ...labels);
  return (
    <span className="guest-signals">
      {guest.frequentNoShow && <span data-guest-flag="noShow">
        {t("Неявявания за 90 дни", "No-shows in 90 days", "Неявки за 90 дней")} · {guest.recentNoShows}
      </span>}
      {guest.isVip && <span data-guest-flag="vip">VIP</span>}
      {guest.isRegularCustomer && <span data-guest-flag="regular">{t("Редовен гост", "Regular", "Постоянный гость")}</span>}
      {detail && guest.frequentNoShow && <span className="guest-advice">
        {t("Потвърдете часа с госта. Можете да запишете резервацията.",
          "Reconfirm the time with the guest. Booking is still available.",
          "Уточните время с гостем. Бронь можно оформить.")}
      </span>}
    </span>
  );
}

export function GuestLookup({ phone = "", email = "", request, language }) {
  const [result, setResult] = useState(null);
  phone = phone.trim();
  email = email.trim();
  useEffect(() => {
    if (!request || (phone.replace(/\D/g, "").length < 7 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return;
    const controller = new AbortController();
    let timeout;
    const debounce = setTimeout(async () => {
      timeout = setTimeout(() => {
        controller.abort();
        setResult({ phone, email, failed: true });
      }, 6000);
      try {
        const response = await request(API_BASE_URL + "/api/customers/lookup", {
          method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, email }), signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setResult({ phone, email, guest: data.matched ? data : null });
      } catch {
        if (!controller.signal.aborted) setResult({ phone, email, failed: true });
      } finally {
        clearTimeout(timeout);
      }
    }, 320);
    return () => { clearTimeout(debounce); clearTimeout(timeout); controller.abort(); };
  }, [phone, email, request]);
  if (!request || result?.phone !== phone || result.email !== email) return null;
  const guest = result.guest;
  if (!result.failed && !(guest?.isVip || guest?.frequentNoShow || guest?.isRegularCustomer)) return null;
  return (
    <div role="status" className="guest-lookup" data-guest-lookup="">
      {result.failed
        ? adminLocalText(language, "Историята не е достъпна. Можете да продължите.", "History unavailable. You can still book.", "Не удалось проверить историю. Можно продолжить.")
        : <GuestSignals guest={guest} language={language} detail />}
    </div>
  );
}

export function OnlineGuestNotice({ guest, count, language, onOpen, onDismiss }) {
  if (!guest) return null;
  const t = (...labels) => adminLocalText(language, ...labels);
  return <aside className="online-guest-notice" role="status" data-guest-notice="">
    <div>
      <strong>{t("Нова онлайн резервация", "New online reservation", "Новая онлайн-бронь")} #{guest.id} · {guest.reservedDate} · {guest.reservedTime}</strong>
      <GuestSignals guest={guest} language={language} />
    </div>
    <button type="button" onClick={onOpen}>{t("Преглед", "Review", "Посмотреть")}</button>
    <button type="button" onClick={onDismiss}>{count > 1 ? t("Следваща", "Next", "Дальше") + " (" + (count - 1) + ")" : t("Затвори", "Dismiss", "Закрыть")}</button>
  </aside>;
}
