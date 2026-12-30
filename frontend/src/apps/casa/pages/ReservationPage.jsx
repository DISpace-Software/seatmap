import { useSeasonalZones } from "../../../context/SeasonalZonesContext";
import { tenantReservationTimes } from "../../../config/tenantBranding";
import { useTenantBranding } from "../../../context/TenantBrandingContext";
import React from "react";
import ThemeToggleIcon from "../../../components/layout/ThemeToggleIcon";
import OliveSprig from "../../../components/home/OliveSprig";
import CasaDialog from "../../../components/home/CasaDialog";
import { API_BASE_URL } from "../../../config/api";
import { reopeningForDate } from "../restaurantClosure.js";
import {
  getAvailableReservationTimesForDate,
  getDateInputValueAfterDays,
  getTodayInputValue,
  isDateBeyondReservationWindow,
  isPastTimeForDate,
} from "../../../domain/reservations/dateTimeRules";
import { readRoomPlan, unchangedTable } from "../roomPlan";
import { isBlockedSlotForSelection } from "../../../domain/reservations/availability";
import CasaRoom from "./CasaRoom";

const birthdayDays = Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, "0"));
const birthdayMonths = {
  bg: [
    ["01", "Януари"],
    ["02", "Февруари"],
    ["03", "Март"],
    ["04", "Април"],
    ["05", "Май"],
    ["06", "Юни"],
    ["07", "Юли"],
    ["08", "Август"],
    ["09", "Септември"],
    ["10", "Октомври"],
    ["11", "Ноември"],
    ["12", "Декември"],
  ],
  en: [
    ["01", "January"],
    ["02", "February"],
    ["03", "March"],
    ["04", "April"],
    ["05", "May"],
    ["06", "June"],
    ["07", "July"],
    ["08", "August"],
    ["09", "September"],
    ["10", "October"],
    ["11", "November"],
    ["12", "December"],
  ],
  ru: [
    ["01", "Январь"],
    ["02", "Февраль"],
    ["03", "Март"],
    ["04", "Апрель"],
    ["05", "Май"],
    ["06", "Июнь"],
    ["07", "Июль"],
    ["08", "Август"],
    ["09", "Сентябрь"],
    ["10", "Октябрь"],
    ["11", "Ноябрь"],
    ["12", "Декабрь"],
  ],
};

function localText(language, bg, en, ru = bg) {
  if (language === "en") return en;
  if (language === "ru") return ru;
  return bg;
}

function closureMessage(language, reopenDate) {
  const localDate = reopenDate.split("-").reverse().join(".");
  return localText(language,
    `Ресторантът е затворен. Резервации се приемат от ${localDate}.`,
    `The restaurant is closed. Reservations reopen on ${reopenDate}.`,
    `Ресторан закрыт. Бронирование доступно с ${localDate}.`
  );
}

const COOKIE_CONSENT_COOKIE = "casa_cookie_consent";
const RESERVATION_GUEST_COOKIE = "casa_reservation_guest";

function getCookieValue(name) {
  if (typeof document === "undefined") return "";

  return document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${name}=`))
    ?.split("=")
    .slice(1)
    .join("=") || "";
}

function setCookieValue(name, value, maxAgeDays) {
  if (typeof document === "undefined") return;

  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAgeDays * 24 * 60 * 60}; path=/; SameSite=Lax`;
}

function hasAcceptedReservationCookies() {
  return getCookieValue(COOKIE_CONSENT_COOKIE) === "accepted";
}

function readStoredReservationGuest() {
  if (!hasAcceptedReservationCookies()) return null;

  try {
    const rawValue = getCookieValue(RESERVATION_GUEST_COOKIE);
    if (!rawValue) return null;

    const parsed = JSON.parse(decodeURIComponent(rawValue));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveReservationGuestCookie(data) {
  if (!hasAcceptedReservationCookies()) return;

  const payload = {
    guestName: String(data.guestName || "").trim(),
    phone: String(data.phone || "").trim(),
    email: String(data.email || "").trim(),
    birthDay: String(data.birthDay || "").trim(),
    birthMonth: String(data.birthMonth || "").trim(),
    marketingConsent: Boolean(data.marketingConsent),
  };

  if (!payload.guestName && !payload.phone && !payload.email) return;
  setCookieValue(RESERVATION_GUEST_COOKIE, JSON.stringify(payload), 180);
}

function buildBirthdayDate(day, month) {
  if (!day || !month) return null;
  const daysInMonth = new Date(2000, Number(month), 0).getDate();
  const safeDay = String(Math.min(Number(day), daysInMonth)).padStart(2, "0");
  return `2000-${month}-${safeDay}`;
}

function normalizeDateForApi(value) {
  if (!value) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }

  const raw = String(value).trim();
  const isoDateMatch = raw.match(/\d{4}-\d{2}-\d{2}/);
  return isoDateMatch ? isoDateMatch[0] : raw;
}

function getReservationErrorMessage(result, rawText, language) {
  const fallback =
    localText(
      language,
      "Възникна проблем при изпращането на резервацията. Проверете датата, часа и опитайте отново.",
      "There was a problem submitting the reservation. Check the date, time and try again.",
      "Возникла проблема при отправке резервации. Проверьте дату, время и попробуйте снова."
    );

  if (result?.message) return result.message;

  const errors = result?.errors;
  if (errors?.reservedDate || errors?.ReservedDate || errors?.["$.reservedDate"]) {
    return localText(
      language,
      "Датата на резервацията не е валидна. Изберете дата от календара и опитайте отново.",
      "Reservation date is not valid. Choose a date from the calendar and try again.",
      "Дата резервации некорректна. Выберите дату из календаря и попробуйте снова."
    );
  }

  if (errors && typeof errors === "object") {
    return fallback;
  }

  if (rawText && !rawText.trim().startsWith("{")) return rawText;
  return fallback;
}

function getBirthdayMonthOptions(day, language) {
  const selectedDay = Number(day || 0);
  if (!selectedDay) return birthdayMonths[language] || birthdayMonths.bg;

  return birthdayMonths[language].filter(([month]) => {
    const daysInMonth = new Date(2000, Number(month), 0).getDate();
    return selectedDay <= daysInMonth;
  });
}

function ZoneCard({ title, subtitle, accent, children }) {
  return (
    <div className="luxury-panel rounded-[28px] p-5 md:p-6">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-[#fff4df]">{title}</h2>
          <p className="mt-1 text-sm text-white/60">{subtitle}</p>
        </div>
        <div className="rounded-full border border-[#c9a56a]/30 bg-[#c9a56a]/10 px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-[#f2d39a]">
          {accent}
        </div>
      </div>
      {children}
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex items-center justify-between border-b border-white/8 pb-2">
      <span className="info-row-label text-white/55">{label}</span>
      <span className="info-row-value text-right text-white">{value}</span>
    </div>
  );
}

function getPublicTableLabel(language = "bg") {
  return localText(language, "Избрана маса", "Selected table", "Выбранный стол");
}

function BookingModal({
  t,
  language,
  selectedArea,
  selectedTime,
  reservationDate,
  guestCount,
  onClose,
  onSubmit,
  isSubmitting,
  submitError,
  submitSuccess,
}) {
  const { branding } = useTenantBranding();
  const formRef = React.useRef(null);
  const storedGuest = React.useMemo(() => readStoredReservationGuest(), []);
  const [isFormReady, setIsFormReady] = React.useState(false);
  const [birthDay, setBirthDay] = React.useState(() => storedGuest?.birthDay || "");
  const [birthMonth, setBirthMonth] = React.useState(() => storedGuest?.birthMonth || "");
  const availableBirthdayMonths = React.useMemo(
    () => getBirthdayMonthOptions(birthDay, language),
    [birthDay, language]
  );
  const areaLabel =
    selectedArea === "garden"
      ? t.smokingSection
      : selectedArea === "openTerrace"
      ? language === "bg"
        ? "Открита тераса / Пушачи"
        : "Open terrace / Smoking"
      : t.familySection;

  const focusNextField = (event) => {
    if (event.key !== "Enter") return;

    const field = event.currentTarget;
    if (field.tagName === "TEXTAREA") return;

    const form = formRef.current;
    if (!form) return;

    const fields = Array.from(
      form.querySelectorAll("input:not([type='hidden']), textarea, button[type='submit']")
    ).filter((item) => !item.disabled && item.offsetParent !== null);
    const currentIndex = fields.indexOf(field);
    const nextField = fields[currentIndex + 1];

    if (!nextField) return;

    event.preventDefault();
    nextField.focus();
  };
  const updateFormReady = React.useCallback(() => {
    const form = formRef.current;
    if (!form) return;

    const formData = new FormData(form);
    setIsFormReady(
      Boolean(String(formData.get("guestName") || "").trim()) &&
        Boolean(String(formData.get("phone") || "").trim()) &&
        Boolean(String(formData.get("email") || "").trim()) &&
        formData.get("privacyConsent") === "on"
    );
  }, []);
  React.useEffect(() => {
    updateFormReady();
  }, [updateFormReady]);

  const handleBirthDayChange = (event) => {
    const nextDay = event.target.value;
    setBirthDay(nextDay);

    const monthStillAvailable = getBirthdayMonthOptions(nextDay, language)
      .some(([month]) => month === birthMonth);
    if (!monthStillAvailable) {
      setBirthMonth("");
    }
  };

  return (
    <CasaDialog
      label={t.bookingFormTitle}
      onClose={onClose}
      className={`booking-modal fixed inset-0 z-[70] bg-black/78 backdrop-blur-md ${branding.isCasa ? "casa-booking" : ""}`}
    >
      <div className="h-full overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-5 sm:px-4 sm:py-6">
        <div className="booking-modal-card luxury-panel mx-auto w-full max-w-2xl rounded-[28px] p-4 text-stone-100 sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <p className="section-kicker">
                {t.bookingFormTitle}
              </p>

              <h2 className="mt-3 text-3xl font-semibold text-[#fff4df]">
                {getPublicTableLabel(language)}
              </h2>

              <div className="mt-4 rounded-2xl border border-white/10 bg-black/25 px-4 py-3">
                <p className="text-sm text-stone-300">
                  {areaLabel} · {guestCount} {t.people} · {reservationDate} · {selectedTime}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="ghost-button rounded-full px-4 py-2 text-sm"
            >
              {t.closeForm}
            </button>
          </div>

          <form
            ref={formRef}
            onSubmit={onSubmit}
            onChange={updateFormReady}
            onInput={updateFormReady}
            className="booking-form-grid grid min-w-0 gap-4 sm:grid-cols-2"
          >
            <div className="min-w-0">
              <label className="mb-2 block text-sm text-stone-300">{t.formName}</label>
              <input
                name="guestName"
                required
                autoComplete="name"
                enterKeyHint="next"
                onKeyDown={focusNextField}
                defaultValue={storedGuest?.guestName || ""}
                className="quiet-input w-full rounded-2xl px-4 py-3"
                placeholder={t.placeholderName}
              />
            </div>

            <div className="min-w-0">
              <label className="mb-2 block text-sm text-stone-300">{t.formPhone}</label>
              <input
                name="phone"
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                enterKeyHint="next"
                onKeyDown={focusNextField}
                defaultValue={storedGuest?.phone || ""}
                className="quiet-input w-full rounded-2xl px-4 py-3"
                placeholder={t.placeholderPhone}
              />
            </div>

            <div className="min-w-0 sm:col-span-2">
              <label className="mb-2 block text-sm text-stone-300">{t.formEmail}</label>
              <input
                name="email"
                type="email"
                required
                inputMode="email"
                autoComplete="email"
                enterKeyHint="next"
                onKeyDown={focusNextField}
                defaultValue={storedGuest?.email || ""}
                className="quiet-input w-full rounded-2xl px-4 py-3"
                placeholder={t.placeholderEmail}
              />
            </div>

            {storedGuest && (
              <div className="sm:col-span-2 rounded-2xl border border-[#c9a56a]/25 bg-[#c9a56a]/10 px-4 py-3 text-sm leading-6 text-[#f2d39a]">
                {localText(
                  language,
                  "Попълнихме данните Ви от това устройство. Можете да ги промените преди изпращане.",
                  "We filled your details from this device. You can change them before sending.",
                  "Мы заполнили ваши данные с этого устройства. Их можно изменить перед отправкой."
                )}
              </div>
            )}

            <div className="birthday-panel min-w-0 sm:col-span-2 rounded-[1.5rem] border border-amber-400/25 bg-amber-500/10 p-4 sm:p-5">
              <label className="mb-2 block text-sm text-amber-100">
                {localText(language, "Рожден ден (опционално)", "Birthday (optional)", "День рождения (необязательно)")}
              </label>
              <div className="grid min-w-0 gap-3 sm:grid-cols-[0.75fr_1.25fr]">
                <select
                  name="birthDay"
                  autoComplete="bday-day"
                  enterKeyHint="next"
                  onKeyDown={focusNextField}
                  className="quiet-input w-full rounded-2xl px-4 py-3"
                  value={birthDay}
                  onChange={handleBirthDayChange}
                >
                  <option value="">{localText(language, "Ден", "Day", "День")}</option>
                  {birthdayDays.map((day) => (
                    <option key={day} value={day}>{day}</option>
                  ))}
                </select>
                <select
                  name="birthMonth"
                  autoComplete="bday-month"
                  enterKeyHint="next"
                  onKeyDown={focusNextField}
                  className="quiet-input w-full rounded-2xl px-4 py-3"
                  value={birthMonth}
                  onChange={(event) => setBirthMonth(event.target.value)}
                >
                  <option value="">{localText(language, "Месец", "Month", "Месяц")}</option>
                  {availableBirthdayMonths.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <p className="mt-3 text-sm text-amber-100/80">
                {localText(
                  language,
                  "Само ден и месец, без година. Очаква ви приятен бонус за вашия празник.",
                  "Day and month only, no year. A special birthday bonus is waiting for you.",
                  "Только день и месяц, без года. Вас ждёт приятный бонус к празднику."
                )}
              </p>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <label className="mb-2 block text-sm text-stone-300">
                {t.formRequests}
              </label>
              <textarea
                name="notes"
                rows={4}
                enterKeyHint="done"
                className="quiet-input w-full rounded-2xl px-4 py-3"
                placeholder={t.placeholderRequests}
              />
            </div>

            <div className="reservation-consent-card marketing-consent-card sm:col-span-2 rounded-2xl border border-white/10 bg-white/5 p-4">
              <label className="flex items-start gap-3 text-sm text-stone-300">
                <input
                  name="marketingConsent"
                  type="checkbox"
                  defaultChecked={Boolean(storedGuest?.marketingConsent)}
                  className="mt-1"
                />
                <span>
                  {localText(
                    language,
                    "Съгласявам се да получавам нови предложения и оферти по имейл.",
                    "I agree to receive offers and promotions by email.",
                    "Согласен получать новые предложения и акции по email."
                  )}
                </span>
              </label>
            </div>

            <div className="reservation-consent-card privacy-consent-card sm:col-span-2 rounded-2xl border border-emerald-300/20 bg-emerald-500/10 p-4">
              <label className="flex items-start gap-3 text-sm leading-6 text-stone-200">
                <input name="privacyConsent" type="checkbox" required className="mt-1" />
                <span>
                  {localText(
                    language,
                    `Съгласявам се ${branding.name} да обработи данните ми за целите на резервацията и приемам `,
                    `I agree that ${branding.name} may process my data for this reservation and I accept the `,
                    `Согласен, чтобы ${branding.name} обработал мои данные для резервации, и принимаю `
                  )}
                  <a
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#f2d39a] underline underline-offset-4 transition hover:text-white"
                  >
                    {localText(language, "Политиката за поверителност", "Privacy Policy", "Политику конфиденциальности")}
                    <span className="sr-only">
                      {localText(language, " (отваря се в нов раздел)", " (opens in a new tab)", " (откроется в новой вкладке)")}
                    </span>
                  </a>
                  .
                </span>
              </label>
            </div>

            {submitError && (
              <div className="sm:col-span-2 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {submitError}
              </div>
            )}

            {submitSuccess && (
              <div className="sm:col-span-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
                {submitSuccess}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              className={`mt-2 w-full rounded-2xl px-6 py-4 font-medium sm:col-span-2 ${
                isSubmitting
                  ? "cursor-not-allowed bg-white/10 text-white/40"
                  : `luxury-button ${isFormReady ? "reservation-submit-ready" : ""}`
              }`}
            >
              <span className="flex items-center justify-center gap-3">
                {isSubmitting && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/25 border-t-[#f2d39a]" />
                )}
                {isSubmitting
                  ? localText(language, "Изпращаме резервацията...", "Sending reservation...", "Отправляем резервацию...")
                  : t.submit}
              </span>
            </button>
            {isSubmitting && (
              <div className="sm:col-span-2 text-center text-sm text-stone-400" role="status" aria-live="polite">
                {localText(
                  language,
                  "Моля, изчакайте. Проверяваме масата и изпращаме заявката.",
                  "Please wait. We are checking the table and sending the request.",
                  "Пожалуйста, подождите. Проверяем стол и отправляем заявку."
                )}
              </div>
            )}
          </form>

          <div className="h-10" />
        </div>
      </div>
    </CasaDialog>
  );
}

export default function ReservationPage({ t, language, setLanguage, onBack, onReservationComplete, theme, onToggleTheme }) {
  const { branding } = useTenantBranding();
  const reservationTimes = React.useMemo(() => tenantReservationTimes(branding.publicLatestReservationTime), [branding.publicLatestReservationTime]);
  const today = React.useMemo(() => getTodayInputValue(), []);
  const tomorrow = React.useMemo(() => getDateInputValueAfterDays(1), []);
  const adminPhone = branding.phone;

  const [reservationDate, setReservationDate] = React.useState(() => {
    if (typeof window === "undefined") return "";
    const requestedDate = new URLSearchParams(window.location.search).get("date") || "";
    return /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : "";
  });
  const [restaurantClosure, setRestaurantClosure] = React.useState();
  const [guestCount, setGuestCount] = React.useState("");
  const [selectedTime, setSelectedTime] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState("");
  const [dateSelectionError, setDateSelectionError] = React.useState("");
  const [submitSuccess, setSubmitSuccess] = React.useState("");
  const [emailConfirmationNotice, setEmailConfirmationNotice] = React.useState(null);
  const [autoConfirmationNotice, setAutoConfirmationNotice] = React.useState(null);
  const [dailyLimitNotice, setDailyLimitNotice] = React.useState(false);
  const { closedAreas, loaded: zonesLoaded, error: zonesError, reloadZones } = useSeasonalZones();
  const [selectedArea, setSelectedArea] = React.useState("indoor");
  const [selectedTables, setSelectedTables] = React.useState([]);
  const [showBookingForm, setShowBookingForm] = React.useState(false);
  const [partyNoticeType, setPartyNoticeType] = React.useState("");
  const [blockedSlots, setBlockedSlots] = React.useState([]);
  const [layoutTables, setLayoutTables] = React.useState({ indoor: [], garden: [], openTerrace: [] });
  const [planStatus, setPlanStatus] = React.useState("loading");
  const [selectionChanged, setSelectionChanged] = React.useState(false);
  const timeSelectRef = React.useRef(null);
  const guestCountSelectRef = React.useRef(null);
  const dateInputRef = React.useRef(null);
  const mapSectionRef = React.useRef(null);

  const indoorTables = layoutTables.indoor;
  const gardenTables = layoutTables.garden;
  const openTerraceTables = layoutTables.openTerrace;

  React.useEffect(() => {
    async function loadRestaurantClosure() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/restaurant-closure`);
        setRestaurantClosure(response.ok ? await response.json() : null);
      } catch (error) {
        setRestaurantClosure(null);
        console.warn("Failed to load restaurant closure.", error);
      }
    }
    loadRestaurantClosure();
  }, []);

  React.useEffect(() => {
    let disposed = false;
    let timeoutId;
    let activeController;

    async function loadBlockedSlots() {
      activeController?.abort();
      activeController = new AbortController();
      try {
        const response = await fetch(`${API_BASE_URL}/api/reservations/blocked-slots`, {
          signal: activeController.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!disposed) setBlockedSlots(Array.isArray(data) ? data : []);
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Failed to load blocked slots", error);
      }
    }

    async function refreshAndSchedule() {
      if (!document.hidden) await loadBlockedSlots();
      if (!disposed) timeoutId = window.setTimeout(refreshAndSchedule, 15000);
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        activeController?.abort();
        return;
      }
      window.clearTimeout(timeoutId);
      refreshAndSchedule();
    }

    refreshAndSchedule();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      activeController?.abort();
      window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  React.useEffect(() => {
    let request;
    async function refreshPlan() {
      request?.abort();
      if (document.hidden) return;
      request = new AbortController();
      const { signal } = request;
      const timer = setTimeout(() => request?.signal === signal && request.abort("timeout"), 12000);
      try {
        const next = await readRoomPlan(signal);
        if (!signal.aborted) {
          setLayoutTables(next);
          setPlanStatus("ready");
        }
      } catch {
        if (!signal.aborted || signal.reason === "timeout") setPlanStatus("error");
      } finally {
        clearTimeout(timer);
      }
    }
    refreshPlan();
    const timer = setInterval(refreshPlan, 15000);
    window.addEventListener("focus", refreshPlan);
    document.addEventListener("visibilitychange", refreshPlan);
    return () => {
      request?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refreshPlan);
      document.removeEventListener("visibilitychange", refreshPlan);
    };
  }, []);

  React.useEffect(() => {
    if (reservationDate && selectedTime && isPastTimeForDate(reservationDate, selectedTime, new Date(), branding.publicLeadMinutes)) {
      setSelectedTime("");
      setSelectedTables([]);
    }
  }, [reservationDate, selectedTime, branding.publicLeadMinutes]);

  const reopenDate = reopeningForDate(restaurantClosure, reservationDate);
  const isDateClosed = Boolean(reopenDate);
  const dateError = reopenDate ? closureMessage(language, reopenDate) : dateSelectionError;
  const availableReservationTimes = isDateClosed
    ? []
    : reservationDate
    ? getAvailableReservationTimesForDate(reservationTimes, reservationDate, new Date(), branding.publicLeadMinutes)
    : reservationTimes;
  const todayReservationTimes = React.useMemo(
    () => getAvailableReservationTimesForDate(reservationTimes, today, new Date(), branding.publicLeadMinutes),
    [today, reservationTimes, branding.publicLeadMinutes]
  );
  const isTodayBookable = todayReservationTimes.length > 0;
  const distantDateMessage =
    localText(
      language,
      `Онлайн резервации се приемат до ${branding.publicMaxReservationDaysAhead} дни напред. За по-далечна дата се обадете на ${adminPhone}.`,
      `Online reservations are available up to ${branding.publicMaxReservationDaysAhead} days ahead. For a later date, please call ${adminPhone}.`,
      `Онлайн-резервации доступны максимум на ${branding.publicMaxReservationDaysAhead} дней вперёд. Для более поздней даты позвоните ${adminPhone}.`
    );

  const labels = {
    perimeter: localText(language, "Периметър", "Garden perimeter", "Периметр"),
    entrance: localText(language, "Вход", "Entrance", "Вход"),
    restaurantEntrance: localText(language, "Вход в ресторан", "Restaurant entrance", "Вход в ресторан"),
    terraceEntrance: localText(language, "Вход към терасата", "Entrance to terrace", "Вход на террасу"),
    windows: localText(language, "Прозорци", "Windows", "Окна"),
    capacityHint: localText(language, "Цифрата показва броя места", "Numbers show seating capacity", "Цифра показывает количество мест"),
    aquarium: localText(language, "Аквариум", "Aquarium", "Аквариум"),
    suitable: localText(language, "Свободни", "Available", "Свободно"),
    unavailable: localText(language, "Недостъпни", "Unavailable", "Недоступно"),
    picked: localText(language, "Избрана", "Selected", "Выбран"),
    tv: localText(language, "Телевизор", "TV", "Телевизор"),
    gardenTitle: localText(language, "Тераса / Пушачи", "Terrace / Smoking", "Терраса / Курящие"),
    gardenSubtitle: localText(language, "Подходяща зона за пушачи", "Smoking area", "Зона для курящих"),
    openTerraceTitle: localText(language, "Открита тераса / Пушачи", "Open terrace / Smoking", "Открытая терраса / Курящие"),
    openTerraceSubtitle: localText(language, "Малка външна зона с 4 маси", "Small outdoor area with 4 tables", "Небольшая внешняя зона с 4 столами"),
    indoorTitle: localText(language, "Зала / Непушачи", "Hall / Non-smoking", "Зал / Некурящие"),
    indoorSubtitle: localText(language, "Комбинация от маси за 4 и 6 души", "Mix of 4-seat and 6-seat tables", "Столы на 4 и 6 гостей"),
    selectedTable: localText(language, "Избрана маса", "Selected table", "Выбранный стол"),
    reservationPreview: localText(language, "Детайли за резервацията", "Reservation details", "Детали резервации"),
    table: localText(language, "Маса", "Table", "Стол"),
    capacity: localText(language, "Капацитет", "Capacity", "Вместимость"),
    reserveSelected: localText(language, "Резервирай", "Reserve", "Забронировать"),
    seats: localText(language, "места", "seats", "мест"),
  };

  const zoneOptions = [
    {
      value: "indoor",
      title: labels.indoorTitle,
      subtitle: localText(language, "Уютна вътрешна зала", "Elegant indoor hall", "Уютный внутренний зал"),
    },
    {
      value: "garden",
      title: labels.gardenTitle,
      subtitle: localText(language, "Покрита тераса", "Covered terrace", "Крытая терраса"),
    },
    {
      value: "openTerrace",
      title: labels.openTerraceTitle,
      subtitle: localText(language, "Свежа външна зона", "Open air corner", "Свежая открытая зона"),
    },
  ].filter((zone) => zonesLoaded && !closedAreas.includes(zone.value));

  React.useEffect(() => {
    if (zonesLoaded && (!selectedArea || closedAreas.includes(selectedArea))) {
      setSelectedArea(["indoor", "garden", "openTerrace"].find((area) => !closedAreas.includes(area)) || "");
      setSelectedTables([]);
      setShowBookingForm(false);
    }
  }, [closedAreas, selectedArea, zonesLoaded]);

  const requestedGuests = Number(guestCount || 0);
  const canShowSearchParams = Boolean(!isDateClosed && zonesLoaded && !closedAreas.includes(selectedArea) && selectedArea && reservationDate && selectedTime && guestCount);

  const openSelectionControl = (control) => {
    if (!control) return;
    queueMicrotask(() => {
      control.scrollIntoView({ block: "center" });
      control.focus({ preventScroll: true });
      try {
        control.showPicker?.();
      } catch {
        // Safari still focuses and scrolls to the next field when showPicker is unavailable.
      }
    });
  };

  const handleDateSelect = (nextDate) => {
    if (!nextDate) {
      setDateSelectionError("");
      setReservationDate("");
      setSelectedTime("");
      setGuestCount("");
      setSelectedTables([]);
      return;
    }

    if (nextDate < today) return;

    const closed = reopeningForDate(restaurantClosure, nextDate);
    if (!closed && isDateBeyondReservationWindow(nextDate, branding.publicMaxReservationDaysAhead)) {
      setDateSelectionError(distantDateMessage);
      setReservationDate("");
      setSelectedTime("");
      setGuestCount("");
      setSelectedTables([]);
      return;
    }

    setDateSelectionError("");
    setSubmitError("");
    setReservationDate(nextDate);
    setSelectedTime("");
    setGuestCount("");
    setSelectedTables([]);
    if (!closed) openSelectionControl(timeSelectRef.current);
  };

  React.useEffect(() => {
    if (requestedGuests >= 9) {
      setSelectedTables([]);
      setPartyNoticeType("phoneReservation");
      return;
    }

    setPartyNoticeType((current) => (current === "phoneReservation" ? "" : current));
  }, [requestedGuests]);

  React.useEffect(() => {
    if (!canShowSearchParams || window.innerWidth >= 1024 || showBookingForm) return;

    const scrollTimeout = setTimeout(() => {
      mapSectionRef.current?.scrollIntoView({ block: "start" });
    }, 250);

    return () => clearTimeout(scrollTimeout);
  }, [canShowSearchParams, guestCount, reservationDate, selectedArea, selectedTime, showBookingForm]);

  const selectedDateBlockedSlots = blockedSlots.filter((slot) =>
    isBlockedSlotForSelection(slot, reservationDate, selectedTime)
  );

  const blockedTableIds = new Set(
    selectedDateBlockedSlots.flatMap((slot) => slot.tableIds || slot.TableIds || [])
  );

  const selectedIds = selectedTables.map((table) => table.id);
  const totalSeats = selectedTables.reduce((sum, table) => sum + table.seats, 0);
  const hasEnoughSeats = totalSeats >= requestedGuests;
  const requiresPhoneReservation = canShowSearchParams && requestedGuests >= 9;

  const canShowTable = (table, area) => {
    if (!canShowSearchParams) return false;
    if (requiresPhoneReservation) return false;
    if (area !== selectedArea) return false;
    if (blockedTableIds.has(table.id)) return false;

    if (requestedGuests === 3 && table.seats === 6) return false;
    if (requestedGuests <= 2) return table.seats >= requestedGuests && table.seats <= 4;
    return table.seats >= requestedGuests;
  };

  const visibleGardenTables = gardenTables.filter((table) => canShowTable(table, "garden"));
  const visibleIndoorTables = indoorTables.filter((table) => canShowTable(table, "indoor"));
  const visibleOpenTerraceTables = openTerraceTables.filter((table) => canShowTable(table, "openTerrace"));

  const handleSelect = (table, area) => {
    if (!canShowSearchParams) return;
    if (requiresPhoneReservation) return;
    if (!canShowTable(table, area)) return;

    setSelectionChanged(false);
    setSelectedArea(area);
    setSelectedTables((current) =>
      current.some((selected) => selected.id === table.id) ? [] : [table]
    );
  };

  const noSingleTableAvailable =
    canShowSearchParams &&
    !requiresPhoneReservation &&
    selectedTables.length === 0 &&
    visibleGardenTables.length + visibleIndoorTables.length + visibleOpenTerraceTables.length === 0;
  const selectionValid = selectedTables.length === 1 &&
    unchangedTable(layoutTables[selectedArea] || [], selectedTables[0]) &&
    canShowTable(selectedTables[0], selectedArea);
  const canOpenForm = (planStatus === "ready" || showBookingForm) && canShowSearchParams && !requiresPhoneReservation && hasEnoughSeats &&
    (selectionValid || isSubmitting || Boolean(submitSuccess));

  React.useEffect(() => {
    if (selectedTables.length && !selectionValid && !isSubmitting && !submitSuccess) {
      setSelectedTables([]);
      setShowBookingForm(false);
      setSelectionChanged(true);
    }
  }, [selectedTables, selectionValid, isSubmitting, submitSuccess]);

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (reopenDate) {
      setSubmitError(closureMessage(language, reopenDate));
      return;
    }
    const form = event.currentTarget;
    const formData = new FormData(form);
    const birthDay = String(formData.get("birthDay") || "");
    const birthMonth = String(formData.get("birthMonth") || "");
    const normalizedReservationDate = normalizeDateForApi(reservationDate);
    const birthdayDate = buildBirthdayDate(birthDay, birthMonth);

    const payload = {
      guestName: String(formData.get("guestName") || ""),
      phone: String(formData.get("phone") || ""),
      email: String(formData.get("email") || ""),
      birthDate: birthdayDate ? normalizeDateForApi(birthdayDate) : null,
      marketingConsent: formData.get("marketingConsent") === "on",
      privacyConsent: formData.get("privacyConsent") === "on",
      guestCount: Number(guestCount || 0),
      area: selectedArea,
      reservedTime: selectedTime,
      reservedDate: normalizedReservationDate,
      notes: String(formData.get("notes") || ""),
      tableIds: selectedTables.map((table) => table.id),
    };

    setIsSubmitting(true);
    setSubmitError("");
    setSubmitSuccess("");

    if (!normalizedReservationDate) {
      setIsSubmitting(false);
      setSubmitError(localText(language, "Изберете дата за резервацията.", "Choose a reservation date.", "Выберите дату резервации."));
      return;
    }

    if (isDateBeyondReservationWindow(normalizedReservationDate, branding.publicMaxReservationDaysAhead)) {
      setIsSubmitting(false);
      setSubmitError(distantDateMessage);
      return;
    }

    try {
      const latest = await readRoomPlan(AbortSignal.timeout(12000));
      if (!unchangedTable(latest[selectedArea], selectedTables[0])) {
        setLayoutTables(latest);
        setSelectedTables([]);
        setShowBookingForm(false);
        setSelectionChanged(true);
        return;
      }
      const response = await fetch(`${API_BASE_URL}/api/reservations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const rawText = await response.text();
      let result = null;

      try {
        result = rawText ? JSON.parse(rawText) : null;
      } catch {
        result = null;
      }

      if (!response.ok) {
        if (response.status === 409 && result?.code === "RESTAURANT_CLOSED" && result.reopenDate) {
          setSubmitError(closureMessage(language, result.reopenDate));
          return;
        }
        if (response.status === 429) {
          setSubmitSuccess("");
          setSubmitError("");
          setDailyLimitNotice(true);
          return;
        }

        setSubmitSuccess("");
        setSubmitError(getReservationErrorMessage(result, rawText, language));
        return;
      }

      const requiresEmailConfirmation = Boolean(result?.requiresEmailConfirmation || result?.RequiresEmailConfirmation);
      const isReturningCustomer = Boolean(result?.isReturningCustomer || result?.IsReturningCustomer);
      const guestName = result?.guestName || result?.GuestName || payload.guestName;

      saveReservationGuestCookie({
        guestName: payload.guestName,
        phone: payload.phone,
        email: payload.email,
        birthDay,
        birthMonth,
        marketingConsent: payload.marketingConsent,
      });

      setSubmitError("");
      setSubmitSuccess(
        requiresEmailConfirmation
          ? localText(language, "Заявката е записана. Очаква потвърждение.", "Request saved. Confirmation pending.", "Заявка сохранена и ожидает подтверждения.")
          : localText(
              language,
              "Резервацията беше изпратена успешно. Връщаме Ви към началото...",
              "Reservation submitted successfully. Taking you back to the home page...",
              "Резервация успешно отправлена. Возвращаем вас на главную..."
            )
      );

      form?.reset?.();

      if (requiresEmailConfirmation) {
        setEmailConfirmationNotice({
          delivery: result.confirmationDelivery || result.ConfirmationDelivery,
          email: payload.email,
          date: normalizedReservationDate,
          time: selectedTime,
        });
        setShowBookingForm(false);
        setSelectedTables([]);
        setSelectedTime("");
        return;
      }

      if (isReturningCustomer) {
        setAutoConfirmationNotice({
          guestName,
          date: normalizedReservationDate,
          time: selectedTime,
        });
        setShowBookingForm(false);
        setSelectedTables([]);
        setSelectedTime("");
        return;
      }

      setTimeout(() => {
        setShowBookingForm(false);
        setSelectedTables([]);
        setSelectedTime("");
        setSubmitSuccess("");
        setSubmitError("");
        onReservationComplete?.();
      }, 900);
    } catch (error) {
      console.error(error);
      setSubmitSuccess("");
      setSubmitError(
        language === "bg"
          ? "Възникна проблем при връзката със сървъра."
          : language === "ru"
          ? "Возникла проблема с подключением к серверу."
          : "There was a problem connecting to the server."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const zoneTitle =
    selectedArea === "garden"
      ? labels.gardenTitle
      : selectedArea === "openTerrace"
      ? labels.openTerraceTitle
      : labels.indoorTitle;
  const zoneSubtitle =
    selectedArea === "garden"
      ? labels.gardenSubtitle
      : selectedArea === "openTerrace"
      ? labels.openTerraceSubtitle
      : labels.indoorSubtitle;
  const zoneAccent = selectedArea === "indoor" ? t.mainLabel : t.smokeLabel;
  const zonePreviewImage = selectedArea === "indoor" ? "/restaurant-interior.webp" : "/casa/restaurant-terrace-960.webp";
  const partyNotice =
    partyNoticeType === "openTerraceLarge"
      ? {
          kicker: localText(language, "Откритата тераса е до 8 души", "Open terrace fits up to 8", "Открытая терраса до 8 гостей"),
          title: localText(language, "Изберете по-подходяща зона", "Choose a better area", "Выберите более подходящую зону"),
          text:
            language === "bg"
              ? "За тази компания може да резервирате залата за непушачи или покритата тераса. Ако поводът е специален, администраторът ще помогне с най-добрата подредба."
              : language === "ru"
              ? "Для такой компании можно забронировать зал для некурящих или крытую террасу. Если повод особенный, администратор поможет с лучшей рассадкой."
              : "For this party size, you can book the non-smoking hall or the covered terrace. For a special occasion, the administrator can help with the best setup.",
          actions: [
            { area: "indoor", label: localText(language, "Зала / Непушачи", "Hall / Non-smoking", "Зал / Некурящие") },
            { area: "garden", label: localText(language, "Покрита тераса", "Covered terrace", "Крытая терраса") },
          ],
        }
      : partyNoticeType === "openTerraceVeryLarge"
      ? {
          kicker: localText(language, "Голяма компания", "Large party", "Большая компания"),
          title: localText(language, "Най-подходяща е покритата тераса", "The covered terrace is the best fit", "Лучше всего подойдёт крытая терраса"),
          text:
            language === "bg"
              ? "Откритата тераса е малка зона до 8 души, а залата за непушачи се комбинира онлайн до 16 гости. За тази компания може да продължите към покритата тераса или да се обадите на администратор."
              : language === "ru"
              ? "Открытая терраса рассчитана до 8 гостей, а зал для некурящих онлайн бронируется до 16 гостей. Для такой компании можно перейти к крытой террасе или позвонить администратору."
              : "The open terrace is a small area for up to 8 guests, and the non-smoking hall can be booked online for up to 16. For this party size, continue with the covered terrace or call an administrator.",
          actions: [
            { area: "garden", label: localText(language, "Покрита тераса", "Covered terrace", "Крытая терраса") },
          ],
        }
      : partyNoticeType === "indoorTooLarge"
      ? {
          kicker: localText(language, "Голяма компания", "Large party", "Большая компания"),
          title: localText(language, "Преместихме ви към терасата", "We moved you to the terrace", "Мы переместили вас к террасе"),
          text:
            language === "bg"
              ? "В залата за непушачи онлайн могат да се комбинират маси до 16 гости. За по-голяма компания може да разгледате покритата тераса или да се свържете с администратор за събитие."
              : language === "ru"
              ? "В зале для некурящих онлайн можно забронировать до 16 гостей. Для большей компании посмотрите крытую террасу или свяжитесь с администратором для события."
              : "The non-smoking hall can be booked online for up to 16 guests. For a larger party, view the covered terrace or contact an administrator to arrange an event.",
          actions: [
            { area: "garden", label: localText(language, "Виж терасата", "View terrace", "Посмотреть террасу") },
          ],
        }
      : null;

  return (
    <>
      <div className={`reservation-page luxury-shell min-h-screen px-4 pb-0 pt-4 text-white md:p-8 ${branding.isCasa ? "casa-reservation" : ""}`}>
        <div className="mx-auto max-w-7xl space-y-8">
          <div className="luxury-panel rounded-[28px] p-5 md:p-7 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div>
              <img
                src={branding.logoUrl || "/restaurant-generic.svg"}
                alt={branding.name}
                className="brand-logo mb-4 h-16 w-[220px] object-left"
              />
              <div className="section-kicker relative mb-3">
                {branding.isCasa && <OliveSprig />}
                Luxury reservation map
              </div>
              <h1 className="text-4xl font-semibold leading-tight text-[#fff4df] md:text-6xl">{branding.name}</h1>
              <p className="mt-3 max-w-2xl text-sm text-white/70 md:text-base">
                {localText(
                  language,
                  "Изберете зона, дата, час и брой гости, след което ще видите подходящите свободни маси.",
                  "Select area, date, time and number of guests, then view suitable available tables.",
                  "Выберите зону, дату, время и количество гостей, после чего увидите подходящие свободные столы."
                )}
              </p>
            </div>

            <div className="flex flex-wrap gap-3 text-sm">
              {["bg", "en", "ru"].map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLanguage(code)}
                  className={`rounded-full px-4 py-2 ${language === code ? "bg-[#c9a56a] text-black" : "border border-white/15 bg-white/5 text-white"}`}
                >
                  {code.toUpperCase()}
                </button>
              ))}

              {onToggleTheme ? (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="ghost-button flex h-10 w-10 items-center justify-center rounded-full"
                  title={theme === "light" ? "Dark" : "Light"}
                  aria-label={theme === "light" ? "Dark" : "Light"}
                >
                  <ThemeToggleIcon theme={theme} className="h-[18px] w-[18px]" />
                </button>
              ) : null}

              <button type="button" onClick={onBack} className="ghost-button rounded-full px-4 py-2">
                {t.backToSite}
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.3fr_0.8fr]">
            <div className="casa-visit-details luxury-panel order-first rounded-[28px] p-5 md:p-6 lg:order-last">
              <div className="section-kicker mb-2">
                {labels.reservationPreview}
              </div>

              <h3 className="mb-4 text-2xl font-semibold text-[#fff4df]">
                {localText(language, "Данни за посещението", "Visit details", "Данные посещения")}
              </h3>

              <div className="mb-5 grid gap-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm text-white/60">
                    {localText(language, "Зона", "Area", "Зона")}
                  </label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {(!zonesLoaded || zoneOptions.length === 0) && <p role="status" className="col-span-full text-sm text-white/70">{!zonesLoaded ? localText(language, "Зареждане на зоните…", "Loading areas…", "Загрузка зон…") : localText(language, "В момента няма отворени зони за онлайн резервации. Моля, обадете ни се.", "No areas are currently open for online booking. Please call us.", "Сейчас нет открытых зон для онлайн-бронирования. Пожалуйста, позвоните нам.")}{zonesError && <button type="button" onClick={reloadZones} className="ml-2 underline">{localText(language, "Опитай отново", "Retry", "Повторить")}</button>}</p>}
                    {zoneOptions.map((zone) => (
                      <button
                        key={zone.value}
                        type="button"
                        aria-pressed={selectedArea === zone.value}
                        onClick={() => {
                          setSelectedArea(zone.value);
                          setSelectedTables([]);
                        }}
                        className={`rounded-2xl border p-3 text-left transition active:scale-[0.98] ${
                          selectedArea === zone.value
                            ? "border-[#f2d39a]/55 bg-[#c9a56a]/16 shadow-[0_0_28px_rgba(201,165,106,0.16)]"
                            : "border-white/10 bg-white/[0.04] hover:border-[#c9a56a]/35 hover:bg-[#c9a56a]/8"
                        }`}
                      >
                        <span className="block text-sm font-semibold text-[#fff4df]">{zone.title}</span>
                        <span className="mt-1 block text-xs leading-5 text-white/55">{zone.subtitle}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-2 block text-sm text-white/60">
                    {localText(language, "Дата", "Date", "Дата")}
                  </label>
                  <input
                    ref={dateInputRef}
                    type="date"
                    min={today}
                    value={reservationDate}
                    onChange={(event) => handleDateSelect(event.target.value)}
                    onClick={() => {
                      try {
                        dateInputRef.current?.showPicker?.();
                      } catch {
                        dateInputRef.current?.focus();
                      }
                    }}
                    className="quiet-input w-full cursor-pointer rounded-2xl px-4 py-3 [color-scheme:dark]"
                  />
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {[
                      [today, localText(language, "Днес", "Today", "Сегодня"), !isTodayBookable],
                      [tomorrow, localText(language, "Утре", "Tomorrow", "Завтра"), false],
                    ].map(([value, label, disabled]) => (
                      <button
                        key={value}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleDateSelect(value)}
                        className={`rounded-xl px-3 py-2 text-sm transition ${
                          reservationDate === value
                            ? "luxury-button"
                            : disabled
                            ? "cursor-not-allowed border border-white/8 bg-white/[0.02] text-white/30"
                            : "border border-white/10 bg-white/[0.04] text-white/70 hover:border-[#c9a56a]/40"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs leading-5 text-white/45">{distantDateMessage}</p>
                  {dateError && (
                    <p role="alert" className="mt-2 rounded-xl border border-[#f2d39a]/35 bg-[#c9a56a]/12 px-3 py-2 text-sm leading-5 text-[#f2d39a]">
                      {dateError}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-sm text-white/60">
                    {localText(language, "Час", "Time", "Время")}
                  </label>
                  <select
                    ref={timeSelectRef}
                    disabled={!reservationDate || restaurantClosure === undefined || isDateClosed}
                    value={selectedTime}
                    onChange={(e) => {
                      const nextTime = e.target.value;
                      setSelectedTime(nextTime);
                      setGuestCount("");
                      setSelectedTables([]);
                      if (nextTime) openSelectionControl(guestCountSelectRef.current);
                    }}
                    className="quiet-input w-full cursor-pointer rounded-2xl px-4 py-3 disabled:cursor-not-allowed disabled:opacity-45 [color-scheme:dark]"
                  >
                    <option value="">{localText(language, "Избери час", "Select time", "Выберите время")}</option>
                    {availableReservationTimes.map((time) => (
                      <option
                        key={time}
                        value={time}
                      >
                        {time}
                      </option>
                    ))}
                  </select>
                  {!isDateClosed && reservationDate === today && availableReservationTimes.length === 0 && (
                    <p className="mt-2 text-xs text-red-200/80">
                      {localText(
                        language,
                        "За днес няма останали часове за резервация.",
                        "There are no reservation times left for today.",
                        "На сегодня больше нет доступного времени для резервации."
                      )}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-sm text-white/60">
                    {localText(language, "Брой гости", "Guests", "Гостей")}
                  </label>
                  <select
                    ref={guestCountSelectRef}
                    disabled={!selectedTime}
                    value={guestCount}
                    onChange={(e) => {
                      setGuestCount(e.target.value);
                      setSelectedTables([]);
                    }}
                    className="quiet-input w-full cursor-pointer rounded-2xl px-4 py-3 disabled:cursor-not-allowed disabled:opacity-45 [color-scheme:dark]"
                  >
                    <option value="">{localText(language, "Избери", "Select", "Выберите")}</option>
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((count) => (
                      <option key={count} value={count}>
                        {count}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="zone-preview-card relative mb-4 aspect-[4/3] overflow-hidden rounded-[24px] border border-white/10 bg-[#1a1411] shadow-2xl shadow-black/25">
                <img src={zonePreviewImage} alt="Restaurant zone preview" className="absolute inset-0 h-full w-full scale-[1.04] object-cover object-center opacity-55 blur-[1px] transition duration-700" />
                <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
                <div className="absolute bottom-4 left-4 right-4">
                  <div className="mb-2 text-xs uppercase tracking-[0.25em] text-[#d8b377]">
                    {canShowSearchParams
                      ? language === "bg"
                        ? "Свободни маси"
                        : language === "ru"
                        ? "Свободные столы"
                        : "Available tables"
                      : language === "bg"
                      ? "Първо изберете детайли"
                      : language === "ru"
                      ? "Сначала выберите детали"
                      : "Select details first"}
                  </div>
                  <div className="text-2xl font-serif">
                    {selectedTables.length
                      ? getPublicTableLabel(language)
                      : language === "bg"
                      ? "Няма избрана маса"
                      : language === "ru"
                      ? "Стол не выбран"
                      : "No table selected"}
                  </div>
                  <div className="mt-1 text-sm text-white/70">
                    {zoneTitle} · {guestCount || "—"} {t.people}
                  </div>
                </div>
              </div>

              <div className="space-y-3 text-sm">
                <InfoRow label={labels.table} value={selectedTables.length ? getPublicTableLabel(language) : "—"} />
                <InfoRow label={labels.capacity} value={`${totalSeats || 0} / ${guestCount || 0} ${t.people}`} />
              </div>

              {!hasEnoughSeats && selectedTables.length > 0 && (
                <div className="mt-4 rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  {language === "bg"
                    ? "Избраните маси не са достатъчни за броя гости."
                    : language === "ru"
                    ? "Выбранных столов недостаточно для этого количества гостей."
                    : "Selected tables are not enough for the number of guests."}
                </div>
              )}

              <button
                type="button"
                disabled={!canOpenForm}
                onClick={() => {
                  setSubmitError("");
                  setSubmitSuccess("");
                  setShowBookingForm(true);
                }}
                className={`mt-6 hidden w-full rounded-2xl lg:block py-3 font-medium transition-transform ${
                  !canOpenForm
                    ? "reservation-disabled-submit cursor-not-allowed bg-white/10 text-white/40"
                    : "luxury-button"
                }`}
              >
                {!canShowSearchParams
                  ? language === "bg"
                    ? "Избери зона, дата, час и гости"
                    : language === "ru"
                    ? "Выберите зону, дату, время и гостей"
                    : "Choose area, date, time and guests"
                  : !selectedTables.length
                  ? language === "bg"
                    ? "Избери маса"
                    : language === "ru"
                    ? "Выберите стол"
                    : "Choose table"
                  : labels.reserveSelected}
              </button>
            </div>

            {selectionChanged && <p role="status" className="mb-3 text-amber-400">
              {localText(language, "Избраната маса е променена или заета. Изберете отново.", "Table changed or unavailable. Please choose again.", "Стол изменился или занят. Выберите заново.")}
            </p>}
            {canShowSearchParams && planStatus !== "ready" ? (
              <p role="status">{planStatus === "loading" ? "…" : localText(language, "Картата е недостъпна. Опитваме отново.", "Map unavailable. Retrying.", "Карта недоступна. Повторяем загрузку.")}</p>
            ) : requiresPhoneReservation || noSingleTableAvailable ? (
              <div className="flex min-h-[520px] items-center justify-center rounded-[28px] border border-[#c9a56a]/25 bg-[radial-gradient(circle_at_top_left,rgba(201,165,106,0.18),transparent_36%),rgba(0,0,0,0.24)] p-8 text-center">
                <div className="max-w-md">
                  <div className="mb-3 text-xs uppercase tracking-[0.3em] text-[#c9a56a]">
                    {localText(language, "Телефонна резервация", "Phone reservation", "Резервация по телефону")}
                  </div>
                  <h2 className="text-2xl font-serif text-[#fff4df]">
                    {localText(
                      language,
                      "За този брой гости ще Ви помогнем лично.",
                      "For this party size, we will assist you personally.",
                      "Для такого количества гостей мы поможем лично."
                    )}
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-white/65">
                    {localText(
                      language,
                      "Моля, обадете се на администратора, за да изберем най-подходящата маса и час за Вашата компания.",
                      "Please call the host so we can choose the best table and time for your group.",
                      "Пожалуйста, позвоните администратору, чтобы мы подобрали лучший стол и время для вашей компании."
                    )}
                  </p>
                  <a href={`tel:${adminPhone.replace(/\s/g, "")}`} className="luxury-button mt-6 inline-flex rounded-2xl px-6 py-3 font-semibold">
                    {adminPhone}
                  </a>
                </div>
              </div>
            ) : canShowSearchParams ? (
              <div
                ref={mapSectionRef}
                className={`rounded-[30px] transition duration-500 ${
                  selectedTables.length === 0
                    ? "ring-2 ring-[#f2d39a]/70 shadow-[0_0_45px_rgba(201,165,106,0.28)]"
                    : "ring-0 shadow-none"
                }`}
              >
                <ZoneCard title={zoneTitle} subtitle={zoneSubtitle} accent={zoneAccent}>
                  <CasaRoom
                    area={selectedArea}
                    tables={layoutTables[selectedArea] || []}
                    available={selectedArea === "garden" ? visibleGardenTables : selectedArea === "openTerrace" ? visibleOpenTerraceTables : visibleIndoorTables}
                    selectedIds={selectedIds}
                    onSelect={handleSelect}
                    labels={labels}
                  />
                </ZoneCard>
              </div>
            ) : (
              <div className="flex min-h-[520px] items-center justify-center rounded-[28px] border border-[#c9a56a]/20 bg-white/5 p-8 text-center">
                <div>
                  <div className="mb-3 text-xs uppercase tracking-[0.3em] text-[#c9a56a]">
                    {localText(language, "Първа стъпка", "First step", "Первый шаг")}
                  </div>
                  <h2 className="text-2xl font-serif">
                    {localText(
                      language,
                      "Изберете зона, дата, час и брой гости",
                      "Select area, date, time and number of guests",
                      "Выберите зону, дату, время и количество гостей"
                    )}
                  </h2>
                  <p className="mt-3 max-w-md text-sm leading-7 text-white/60">
                    {localText(
                      language,
                      "След това ще откроим подходящите свободни маси.",
                      "Then we will highlight suitable available tables.",
                      "После этого мы выделим подходящие свободные столы."
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {canOpenForm && (
          <div className="sticky bottom-0 z-[60] -mx-4 mt-5 border-t border-white/10 bg-[#0f0b08]/95 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl lg:hidden">
            <button
              type="button"
              onClick={() => {
                setSubmitError("");
                setSubmitSuccess("");
                setShowBookingForm(true);
              }}
              className="w-full rounded-2xl bg-[#c9a56a] py-4 font-semibold text-black"
            >
              {language === "bg"
                ? "Резервирай избраната маса"
                : language === "ru"
                ? "Забронировать выбранный стол"
                : "Reserve selected table"}
            </button>
          </div>
        )}
      </div>

      {partyNotice && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 px-4 backdrop-blur-xl">
          <div className="relative w-full max-w-md overflow-hidden rounded-[30px] border border-[#c9a56a]/24 bg-[radial-gradient(circle_at_top_left,rgba(201,165,106,0.22),transparent_38%),linear-gradient(145deg,rgba(31,24,19,0.98),rgba(11,9,7,0.98))] p-6 text-center text-white shadow-2xl shadow-black/50">
            <button
              type="button"
              onClick={() => setPartyNoticeType("")}
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 transition hover:text-white"
              aria-label={localText(language, "Затвори", "Close", "Закрыть")}
            >
              ×
            </button>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-[#c9a56a]/30 bg-[#c9a56a]/12 text-2xl text-[#f2d39a]">
              {requestedGuests}
            </div>
            <div className="section-kicker mb-3">
              {partyNotice.kicker}
            </div>
            <h3 className="text-2xl font-semibold text-[#fff4df]">
              {partyNotice.title}
            </h3>
            <p className="mt-3 text-sm leading-7 text-white/68">
              {partyNotice.text}
            </p>
            <div className={`mt-6 grid gap-3 ${partyNotice.actions.length > 1 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              {partyNotice.actions.map((action) => (
                <button
                  key={action.area}
                  type="button"
                  onClick={() => {
                    setSelectedArea(action.area);
                    setSelectedTables([]);
                    setPartyNoticeType("");
                  }}
                  className="luxury-button rounded-2xl px-5 py-3 text-sm font-semibold"
                >
                  {action.label}
                </button>
              ))}
              <a
                href={`tel:${branding.phone}`}
                className="ghost-button rounded-2xl px-5 py-3 text-sm font-semibold"
              >
                {localText(language, "Позвъни на администратор", "Call administrator", "Позвонить администратору")}
              </a>
            </div>
          </div>
        </div>
      )}

      {showBookingForm && canOpenForm && (
        <BookingModal
          t={t}
          language={language}
          selectedArea={selectedArea}
          selectedTime={selectedTime}
          reservationDate={reservationDate}
          guestCount={guestCount}
          totalSeats={totalSeats}
          onClose={() => {
            setShowBookingForm(false);
            setSubmitError("");
            setSubmitSuccess("");
          }}
          onSubmit={handleSubmit}
          isSubmitting={isSubmitting}
          submitError={submitError}
          submitSuccess={submitSuccess}
        />
      )}

      {dailyLimitNotice && (
        <CasaDialog
          label="Лимит за резервации"
          onClose={() => setDailyLimitNotice(false)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 px-4 backdrop-blur-md"
        >
          <div className="luxury-panel w-full max-w-md rounded-[28px] p-6 text-center text-white shadow-2xl md:p-8">
            <p className="section-kicker">{branding.name}</p>
            <h2 className="mt-3 text-2xl font-semibold text-[#fff4df]">
              Лимит за резервации
            </h2>
            <p className="mt-4 text-sm leading-7 text-stone-300">
              Опитвате се да направите трета резервация за днес със същия телефон или имейл.
              За повече резервации, моля, свържете се с администратор.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <a
                href={`tel:${branding.phone}`}
                className="luxury-button rounded-2xl px-5 py-3 text-sm font-semibold"
              >
                Позвъни
              </a>
              <button
                type="button"
                onClick={() => setDailyLimitNotice(false)}
                className="ghost-button rounded-2xl px-5 py-3 text-sm font-semibold"
              >
                Разбрах
              </button>
            </div>
          </div>
        </CasaDialog>
      )}

      {emailConfirmationNotice && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 px-4 backdrop-blur-md" role="dialog" aria-modal="true">
          <div className="luxury-panel max-h-[92dvh] overflow-auto wrap-anywhere w-full max-w-md rounded-[30px] p-6 text-center text-white shadow-2xl md:p-8">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#c9a56a]/30 bg-[#c9a56a]/12 text-3xl text-[#f2d39a]">
              ✓
            </div>
            <p className="section-kicker mt-5">{branding.name}</p>
            <h2 className="mt-3 text-2xl font-semibold text-[#fff4df]">
              {emailConfirmationNotice.delivery === "unconfirmed"
                ? localText(language, "Очаква потвърждение", "Confirmation pending", "Ожидает подтверждения")
                : localText(language, "Потвърдете от имейла", "Confirm from your email", "Подтвердите через email")}
            </h2>
            <p className="mt-4 text-sm leading-7 text-stone-300">
              {emailConfirmationNotice.delivery === "unconfirmed"
                ? localText(language,
                  "Заявката е записана, но не успяхме да потвърдим изпращането на имейла. Обадете ни се, без да правите нова резервация.",
                  "Request saved. We could not verify email delivery. Please call us instead of booking again.",
                  "Заявка сохранена. Отправку письма подтвердить не удалось. Позвоните нам, не создавая новую бронь.")
                : localText(language,
                  `Проверете ${emailConfirmationNotice.email} и папката „Спам“. Потвърдете от линка в писмото. Ако не го получите, обадете ни се.`,
                  `Check ${emailConfirmationNotice.email}, including spam. Confirm using the link in the email. Call us if it does not arrive.`,
                  `Проверьте почту ${emailConfirmationNotice.email} и папку «Спам». Подтвердите бронь по ссылке из письма. Если оно не придёт, позвоните нам.`)}
            </p>
            {branding.phone && <a className="mt-3 inline-block font-semibold underline" href={`tel:${branding.phone}`}>{branding.phone}</a>}
            <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-stone-300">
              {emailConfirmationNotice.date} · {emailConfirmationNotice.time}
            </div>
            <button
              type="button"
              onClick={() => {
                setEmailConfirmationNotice(null);
                setSubmitSuccess("");
                onReservationComplete?.();
              }}
              className="luxury-button mt-6 w-full rounded-2xl px-5 py-3 text-sm font-semibold"
            >
              {localText(language, "Разбрах", "Got it", "Понятно")}
            </button>
          </div>
        </div>
      )}

      {autoConfirmationNotice && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 px-4 backdrop-blur-md" role="dialog" aria-modal="true">
          <div className="luxury-panel w-full max-w-md rounded-[30px] p-6 text-center text-white shadow-2xl md:p-8">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300/30 bg-emerald-400/12 text-3xl text-emerald-200">
              ✓
            </div>
            <p className="section-kicker mt-5">{branding.name}</p>
            <h2 className="mt-3 text-2xl font-semibold text-[#fff4df]">
              {localText(
                language,
                `Добре дошли отново, ${autoConfirmationNotice.guestName}!`,
                `Welcome back, ${autoConfirmationNotice.guestName}!`,
                `С возвращением, ${autoConfirmationNotice.guestName}!`
              )}
            </h2>
            <p className="mt-4 text-sm leading-7 text-stone-300">
              {localText(
                language,
                "Вашата резервация е автоматично потвърдена, защото вече сте клиент на нашия ресторант.",
                "Your reservation is automatically confirmed because you are already a guest of our restaurant.",
                "Ваша резервация подтверждена автоматически, потому что вы уже были гостем нашего ресторана."
              )}
            </p>
            <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-stone-300">
              {autoConfirmationNotice.date} · {autoConfirmationNotice.time}
            </div>
            <button
              type="button"
              onClick={() => {
                setAutoConfirmationNotice(null);
                setSubmitSuccess("");
                setSubmitError("");
                onReservationComplete?.();
              }}
              className="luxury-button mt-6 w-full rounded-2xl px-5 py-3 text-sm font-semibold"
            >
              {localText(language, "Готово", "Done", "Готово")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
