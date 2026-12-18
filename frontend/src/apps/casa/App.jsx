import { useTenantBranding } from "../../context/TenantBrandingContext";
import { brandTranslations } from "../../config/tenantBranding";
import React from "react";
import { usePickup } from "../../components/pickup/usePickup";
import { PickupLayer } from "../../components/pickup/Pickup";
import translations from "../../i18n/translations";
import { tables } from "../../data/tablesData";
import { galleryImages } from "../../data/restaurantData";
import HomePage from "./pages/HomePage";
import { API_BASE_URL } from "../../config/api";
import BackToTopButton from "../../components/layout/BackToTopButton";
import "./casaMotion.css";

const ReservationPage = React.lazy(() => import("./pages/ReservationPage"));
const MenuPage = React.lazy(() => import("./pages/MenuPage"));
const PrivacyPage = React.lazy(() => import("./pages/PrivacyPage"));

const adminUrl = import.meta.env.DEV
  ? "http://127.0.0.1:5176/r/casa-di-fratelli/admin"
  : "https://admin.seatmap.bg/r/casa-di-fratelli/admin";

const COOKIE_CONSENT_COOKIE = "casa_cookie_consent";
const RESERVATION_GUEST_COOKIE = "casa_reservation_guest";

function PageLoader() {
  return (
    <main
      className="flex min-h-screen items-center justify-center bg-[#090705] px-6 text-center text-[#f7ead3]"
      aria-live="polite"
      aria-busy="true"
    >
      <div>
        <div className="mx-auto mb-4 h-10 w-10 motion-safe:animate-spin rounded-full border-2 border-[#c9a56a]/30 border-t-[#c9a56a]" />
        <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[#c9a56a]">Зареждане</p>
      </div>
    </main>
  );
}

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

function deleteCookieValue(name) {
  if (typeof document === "undefined") return;

  document.cookie = `${name}=; max-age=0; path=/; SameSite=Lax`;
}

const safeReadStoredLanguage = () => {
  if (typeof window === "undefined") return "bg";
  const stored = window.localStorage.getItem("restaurant-lang");
  return ["bg", "en", "ru"].includes(stored) ? stored : "bg";
};

const safeReadStoredTheme = () => {
  if (typeof window === "undefined") return "dark";
  const stored = window.localStorage.getItem("restaurant-theme");
  return stored === "light" ? "light" : "dark";
};

const getInitialPage = () => {
  if (typeof window === "undefined") return "home";

  if (window.location.pathname === "/admin") {
    return "admin";
  }

  if (window.location.pathname === "/reservation") {
    return "reservation-map";
  }

  if (window.location.pathname === "/menu") {
    return "menu";
  }

  if (window.location.pathname === "/privacy") {
    return "privacy";
  }

  if (window.location.pathname === "/reservation-confirm") {
    return "reservation-confirm";
  }

  if (window.location.pathname === "/feedback") {
    return "feedback";
  }

  return "home";
};

const runSanityChecks = () => {
  console.assert(typeof translations.bg.navGallery === "string", "BG translation missing navGallery");
  console.assert(typeof translations.en.navReservation === "string", "EN translation missing navReservation");
  console.assert(galleryImages.length > 0, "Gallery should not be empty");
  console.assert(tables.length > 0, "Tables should not be empty");
};

runSanityChecks();

function isInteractiveSwipeTarget(target) {
  return Boolean(target?.closest?.("input, textarea, select, button, a, dialog, [role='button']"));
}

function CookieConsentBanner({ language, onOpenPrivacy }) {
  const [choice, setChoice] = React.useState(() => getCookieValue(COOKIE_CONSENT_COOKIE));

  const banner = React.useRef(null);
  React.useLayoutEffect(() => {
    const element = banner.current;
    if (!element) return;
    const root = document.documentElement;
    const resize = () => root.style.setProperty("--consent-space", `${element.offsetHeight + 24}px`);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--consent-space");
    };
  }, [choice]);

  if (choice) return null;

  const acceptCookies = () => {
    setCookieValue(COOKIE_CONSENT_COOKIE, "accepted", 180);
    setChoice("accepted");
  };

  const rejectCookies = () => {
    setCookieValue(COOKIE_CONSENT_COOKIE, "rejected", 180);
    deleteCookieValue(RESERVATION_GUEST_COOKIE);
    setChoice("rejected");
  };

  return (
    <aside ref={banner} aria-label={language === "en" ? "Cookies" : language === "ru" ? "Файлы cookie" : "Бисквитки"}
      className="fixed inset-x-3 bottom-3 z-[85] mx-auto max-h-[45dvh] max-w-4xl overflow-auto rounded-[20px] border border-white/12 bg-stone-950/95 p-3 text-white shadow-2xl shadow-black/40 backdrop-blur md:p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 text-sm leading-5 text-stone-200">
          {language === "en"
            ? "Allow cookies to autofill booking details on this device?"
            : language === "ru"
            ? "Запомнить данные брони на этом устройстве с помощью cookie?"
            : "Да запомним ли данните за резервация на това устройство чрез бисквитки?"}{" "}
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="py-1 text-sm font-semibold text-[#f2d39a] underline underline-offset-4 transition hover:text-white"
          >
            {language === "en" ? "Privacy Policy" : language === "ru" ? "Политика конфиденциальности" : "Политика за поверителност"}
          </button>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2">
          <button
            type="button"
            onClick={rejectCookies}
            className="ghost-button min-h-11 rounded-2xl px-2 text-sm font-semibold md:px-5"
          >
            {language === "en" ? "Decline" : language === "ru" ? "Отказаться" : "Отказвам"}
          </button>
          <button
            type="button"
            onClick={acceptCookies}
            className="ghost-button min-h-11 rounded-2xl px-2 text-sm font-semibold md:px-5"
          >
            {language === "en" ? "Accept" : language === "ru" ? "Принять" : "Приемам"}
          </button>
        </div>
      </div>
    </aside>
  );
}

function RestaurantClosureModal({ closure, onReserve, onDismiss }) {
  const { branding } = useTenantBranding();
  if (!closure?.isActive) return null;

  const lines = String(closure.message || "").split("\n");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="closure-title"
        className="relative w-full max-w-xl overflow-hidden rounded-[32px] border border-[#e7c98d]/35 bg-[#17120f] p-6 text-center text-white shadow-[0_30px_100px_rgba(0,0,0,0.7)] md:p-10"
      >
        <div className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full bg-[#c9a56a]/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-20 h-64 w-64 rounded-full bg-[#8f5f2d]/15 blur-3xl" />
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Затвори уведомлението"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/25 text-xl text-white/65 transition hover:border-[#e7c98d]/50 hover:text-white"
        >
          ×
        </button>

        <div className="relative">
          <img src={branding.logoUrl || "/restaurant-generic.svg"} alt={branding.name} className="mx-auto h-16 w-52 object-contain" />
          <div className="mx-auto my-6 h-px w-28 bg-gradient-to-r from-transparent via-[#e7c98d] to-transparent" />
          <div id="closure-title" className="space-y-1.5 text-lg leading-7 text-[#fff7e9] md:text-xl md:leading-8">
            {lines.map((line, index) => (
              <p
                key={`${line}-${index}`}
                className={line.trim() === "ГОДИШЕН ОТПУСК."
                  ? "py-2 text-2xl font-bold tracking-[0.12em] text-[#f2d39a] md:text-3xl"
                  : ""}
              >
                {line || "\u00a0"}
              </p>
            ))}
          </div>
          <button
            type="button"
            onClick={onReserve}
            className="luxury-button mt-8 w-full rounded-2xl px-6 py-4 text-base font-bold uppercase tracking-[0.08em]"
          >
            Резервирай от {String(closure.reopenDate || "").split("-").reverse().slice(0, 2).join(".")}
          </button>
        </div>
      </div>
    </div>
  );
}


function ReservationConfirmPage({ onBackHome }) {
  const { branding } = useTenantBranding();
  const [status, setStatus] = React.useState("loading");
  const [message, setMessage] = React.useState("");
  const [reservation, setReservation] = React.useState(null);

  React.useEffect(() => {
    let cancelled = false;

    async function confirmReservation() {
      const params = new URLSearchParams(window.location.search);
      const token = params.get("token") || "";

      if (!token) {
        setStatus("error");
        setMessage("Линкът за потвърждение е невалиден.");
        return;
      }

      try {
        const response = await fetch(`${API_BASE_URL}/api/reservations/confirm?token=${encodeURIComponent(token)}`);
        const payload = await response.json().catch(() => null);

        if (cancelled) return;

        if (!response.ok) {
          setStatus("error");
          setMessage(payload?.message || "Не успяхме да потвърдим резервацията.");
          return;
        }

        setReservation(payload);
        setStatus("success");
        setMessage("Вашата резервация е потвърдена успешно.");
      } catch {
        if (cancelled) return;
        setStatus("error");
        setMessage("Неуспешна връзка със сървъра. Опитайте отново.");
      }
    }

    confirmReservation();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="luxury-shell flex min-h-screen items-center justify-center px-5 py-10 text-white">
      <div className="luxury-panel w-full max-w-lg rounded-[32px] p-6 text-center md:p-9">
        <img
          src={branding.logoUrl || "/restaurant-generic.svg"}
          alt={branding.name}
          className="brand-logo mx-auto mb-7 h-16 w-[230px] object-center"
        />
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full border text-3xl ${
          status === "success"
            ? "border-emerald-300/35 bg-emerald-400/12 text-emerald-200"
            : status === "error"
            ? "border-red-300/35 bg-red-500/12 text-red-100"
            : "border-[#c9a56a]/30 bg-[#c9a56a]/12 text-[#f2d39a]"
        }`}>
          {status === "loading" ? "…" : status === "success" ? "✓" : "!"}
        </div>
        <p className="section-kicker mt-6">{branding.name}</p>
        <h1 className="mt-3 text-3xl font-semibold text-[#fff4df]">
          {status === "loading"
            ? "Потвърждаваме резервацията..."
            : status === "success"
            ? "Резервацията е потвърдена"
            : "Проблем с потвърждението"}
        </h1>
        <p className="mt-4 text-sm leading-7 text-stone-300">{message}</p>

        {reservation && (
          <div className="mt-6 rounded-2xl border border-white/10 bg-black/20 px-5 py-4 text-left text-sm text-stone-300">
            <div><strong className="text-[#fff4df]">Дата:</strong> {reservation.reservedDate || reservation.ReservedDate}</div>
            <div className="mt-2"><strong className="text-[#fff4df]">Час:</strong> {reservation.reservedTime || reservation.ReservedTime}</div>
            <div className="mt-2"><strong className="text-[#fff4df]">Маси:</strong> {(reservation.tableIds || reservation.TableIds || []).join(", ")}</div>
          </div>
        )}

        <button
          type="button"
          onClick={onBackHome}
          className="luxury-button mt-7 w-full rounded-2xl px-5 py-4 text-sm font-semibold"
        >
          Към началото
        </button>
      </div>
    </div>
  );
}

function RatingControl({ label, value, onChange, max = 5, min = 1, compact = false }) {
  const values = Array.from({ length: max - min + 1 }, (_, index) => index + min);

  return (
    <div>
      <div className="mb-2 text-sm font-semibold text-white/70">{label}</div>
      <div className={`grid gap-2 ${max > 5 ? "grid-cols-5 sm:grid-cols-11" : "grid-cols-5"}`}>
        {values.map((rating) => (
          <button
            key={rating}
            type="button"
            onClick={() => onChange(rating)}
            className={`rounded-2xl border px-2 ${compact ? "py-2 text-xs" : "py-3 text-sm"} font-bold transition ${
              Number(value) === rating
                ? "border-[#f2d39a]/60 bg-[#c9a56a]/25 text-[#fff4df]"
                : "border-white/10 bg-black/20 text-white/55 hover:border-[#c9a56a]/35"
            }`}
          >
            {rating}
          </button>
        ))}
      </div>
    </div>
  );
}

function OptionGroup({ label, value, options, onChange }) {
  return (
    <div>
      <div className="mb-2 text-sm font-semibold text-white/70">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
              value === option
                ? "border-[#f2d39a]/70 bg-[#c9a56a]/25 text-[#fff4df]"
                : "border-white/10 bg-black/20 text-white/58 hover:border-[#c9a56a]/35"
            }`}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function FeedbackTextarea({ label, value, onChange, placeholder, important = false }) {
  return (
    <label className="block text-sm font-semibold text-white/64">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={important ? 4 : 2}
        placeholder={placeholder}
        className={`mt-2 w-full rounded-[22px] border px-4 py-3 text-white outline-none transition placeholder:text-white/30 focus:border-[#f2d39a]/55 ${
          important
            ? "border-[#f2d39a]/28 bg-[#c9a56a]/10 shadow-[0_18px_45px_rgba(0,0,0,0.2)]"
            : "border-white/10 bg-black/25"
        }`}
      />
    </label>
  );
}

function FeedbackSection({ number, title, children }) {
  return (
    <section className="rounded-[28px] border border-white/10 bg-white/[0.035] p-4 shadow-[0_18px_40px_rgba(0,0,0,0.16)] md:p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#f2d39a]/30 bg-[#c9a56a]/12 text-sm font-bold text-[#f2d39a]">
          {number}
        </span>
        <h2 className="text-xl font-semibold text-[#fff4df]">{title}</h2>
      </div>
      <div className="grid gap-4">{children}</div>
    </section>
  );
}

function FeedbackPage({ onBackHome }) {
  const { branding } = useTenantBranding();
  const params = React.useMemo(() => {
    if (typeof window === "undefined") return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);
  const [form, setForm] = React.useState({
    reservationId: params.get("reservationId") || "",
    guestName: params.get("name") || "",
    email: params.get("email") || "",
    atmosphereRating: 5,
    atmosphereImpression: "",
    atmosphereChange: "",
    foodRating: 5,
    foodImpression: "",
    foodChange: "",
    serviceRating: 5,
    serviceImpression: "",
    serviceChange: "",
    onlineReservationRating: 5,
    onlineReservationFeedback: "",
    onlineReservationEase: "Изключително лесен",
    tableMapRating: 5,
    tableMapUsefulnessRating: 5,
    tableMapFavoriteFeature: "",
    tableMapReuseIntent: "Да, определено",
    tableChoiceImportance: "Много важно",
    softwareRating: 5,
    softwareFeedback: "",
    mostUsefulDigitalFeature: "Избор на маса от карта",
    clientCareFeedback: "",
    smallDetailsFeedback: "",
    returnLikelihood: 10,
    recommendLikelihood: 10,
    oneThingToChange: "",
    googleReviewClicked: false,
  });
  const [reviewUrl, setReviewUrl] = React.useState("");
  const [status, setStatus] = React.useState("idle");
  const [message, setMessage] = React.useState("");
  const [discountCode, setDiscountCode] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;

    async function loadMeta() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/feedback/meta`);
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled) setReviewUrl(data.reviewUrl || data.ReviewUrl || "");
      } catch {
        // Feedback form still works without the optional Google link.
      }
    }

    loadMeta();
    return () => {
      cancelled = true;
    };
  }, []);

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submitFeedback(event) {
    event.preventDefault();
    setStatus("submitting");
    setMessage("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          reservationId: form.reservationId ? Number(form.reservationId) : null,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setStatus("error");
        setMessage(payload?.message || "Не успяхме да запазим обратната връзка.");
        return;
      }

      setDiscountCode(payload?.discountCode || payload?.DiscountCode || "");
      setReviewUrl(payload?.reviewUrl || payload?.ReviewUrl || reviewUrl);
      setStatus("success");
      setMessage("Благодарим Ви. Вашата обратна връзка е записана.");
    } catch {
      setStatus("error");
      setMessage("Няма връзка със сървъра. Опитайте отново.");
    }
  }

  const completedSignals = [
    form.guestName,
    form.email,
    form.atmosphereImpression,
    form.foodImpression,
    form.serviceImpression,
    form.onlineReservationEase,
    form.tableMapReuseIntent,
    form.mostUsefulDigitalFeature,
    form.oneThingToChange,
  ].filter((value) => String(value || "").trim()).length;
  const progress = Math.min(100, Math.round((completedSignals / 9) * 100));
  const showGooglePrompt =
    Number(form.atmosphereRating) === 5 &&
    Number(form.foodRating) === 5 &&
    Number(form.serviceRating) === 5;

  return (
    <div className="luxury-shell min-h-screen px-4 py-6 text-white md:px-8 md:py-10">
      <form onSubmit={submitFeedback} className="feedback-premium-form luxury-panel mx-auto w-full max-w-6xl rounded-[34px] p-4 md:p-8">
        <div className="sticky top-3 z-20 mb-5 rounded-[24px] border border-white/10 bg-[#14100d]/90 p-3 backdrop-blur md:static md:bg-transparent md:p-0">
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={onBackHome} className="ghost-button rounded-2xl px-4 py-3 text-sm font-semibold">
              ← Към сайта
            </button>
            <div className="min-w-[130px] text-right text-xs font-semibold uppercase tracking-[0.18em] text-[#f2d39a]">
              {progress}% готово
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-[linear-gradient(90deg,#f2d39a,#b8843f)] transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>

        <div className="grid gap-7 lg:grid-cols-[0.8fr_1.2fr]">
          <aside className="lg:sticky lg:top-8 lg:self-start">
            <img src={branding.logoUrl || "/restaurant-generic.svg"} alt={branding.name} className="brand-logo mb-7 h-16 w-[230px] object-left" />
            <p className="section-kicker">Обратна връзка</p>
            <h1 className="mt-3 text-4xl font-semibold leading-tight text-[#fff4df] md:text-5xl">
              Вашето мнение оформя следващото посещение.
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-7 text-white/62">
              Кратка анкета за атмосфера, кухня, обслужване и дигиталното изживяване. Отнема 1-2 минути.
            </p>
            <div className="mt-6 rounded-[26px] border border-[#f2d39a]/22 bg-[#c9a56a]/10 p-5 text-sm leading-7 text-[#f8ddb0]">
              След изпращане ще получите персонален код за 5% отстъпка при следващо посещение.
            </div>

            {status === "success" && (
              <div className="mt-6 rounded-3xl border border-emerald-300/25 bg-emerald-500/12 p-5 text-emerald-50">
                <div className="text-xl font-semibold">{message}</div>
                <p className="mt-2 text-sm leading-6 text-emerald-50/78">
                  Благодарим Ви за отделеното време. Тези отговори помагат на екипа ни да подобрява ресторанта с конкретика, а не с догадки.
                </p>
                {discountCode && (
                  <div className="mt-4 rounded-2xl border border-emerald-200/25 bg-black/20 px-4 py-3">
                    Код за 5% отстъпка: <strong>{discountCode}</strong>
                  </div>
                )}
                <div className="mt-4 grid gap-2 text-sm text-emerald-50/80">
                  <div>Средна оценка ресторант: {((Number(form.atmosphereRating) + Number(form.foodRating) + Number(form.serviceRating)) / 3).toFixed(1)}/5</div>
                  <div>SeatMap изживяване: {((Number(form.onlineReservationRating) + Number(form.tableMapRating) + Number(form.softwareRating)) / 3).toFixed(1)}/5</div>
                  <div>Препоръка: {form.recommendLikelihood}/10</div>
                </div>
                {reviewUrl && (
                  <a
                    href={reviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => updateField("googleReviewClicked", true)}
                    className="mt-4 inline-flex rounded-2xl border border-[#f2d39a]/35 bg-[#c9a56a]/15 px-5 py-3 text-sm font-semibold text-[#f2d39a]"
                  >
                    Остави Google Review
                  </a>
                )}
              </div>
            )}
          </aside>

          <div className="space-y-4">
            <div className="rounded-[28px] border border-white/10 bg-white/[0.035] p-4 md:p-5">
              <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-sm font-semibold text-white/60">
                Име
                <input
                  value={form.guestName}
                  onChange={(event) => updateField("guestName", event.target.value)}
                  required
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-white outline-none focus:border-[#f2d39a]/50"
                />
              </label>
              <label className="block text-sm font-semibold text-white/60">
                Email
                <input
                  type="email"
                  value={form.email}
                  onChange={(event) => updateField("email", event.target.value)}
                  required
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-white outline-none focus:border-[#f2d39a]/50"
                />
              </label>
              </div>
            </div>

            <FeedbackSection number="01" title="Атмосфера">
              <RatingControl label="Атмосфера" value={form.atmosphereRating} onChange={(value) => updateField("atmosphereRating", value)} />
              <FeedbackTextarea label="Какво най-много Ви хареса в атмосферата?" value={form.atmosphereImpression} onChange={(value) => updateField("atmosphereImpression", value)} placeholder="Например: интериорът, музиката, гледката, спокойствието, уютът..." />
              <FeedbackTextarea label="Имаше ли нещо, което намали комфорта Ви по време на посещението?" value={form.atmosphereChange} onChange={(value) => updateField("atmosphereChange", value)} />
            </FeedbackSection>

            <FeedbackSection number="02" title="Храна">
              <RatingControl label="Храна" value={form.foodRating} onChange={(value) => updateField("foodRating", value)} />
              <FeedbackTextarea label="Кое ястие или напитка Ви направи най-силно впечатление?" value={form.foodImpression} onChange={(value) => updateField("foodImpression", value)} />
              <FeedbackTextarea label="Има ли нещо в храната или менюто, което бихте подобрили?" value={form.foodChange} onChange={(value) => updateField("foodChange", value)} />
            </FeedbackSection>

            <FeedbackSection number="03" title="Обслужване">
              <RatingControl label="Обслужване" value={form.serviceRating} onChange={(value) => updateField("serviceRating", value)} />
              <FeedbackTextarea label="Какво най-много Ви хареса в обслужването?" value={form.serviceImpression} onChange={(value) => updateField("serviceImpression", value)} />
              <FeedbackTextarea label="Как можем да направим обслужването още по-добро?" value={form.serviceChange} onChange={(value) => updateField("serviceChange", value)} />
            </FeedbackSection>

            <FeedbackSection number="04" title="Онлайн резервация">
              <RatingControl label="Онлайн резервация" value={form.onlineReservationRating} onChange={(value) => updateField("onlineReservationRating", value)} />
              <OptionGroup label="Как Ви се стори процесът по онлайн резервация?" value={form.onlineReservationEase} onChange={(value) => updateField("onlineReservationEase", value)} options={["Изключително лесен", "Лесен", "Нормален", "Малко объркващ", "Труден"]} />
            </FeedbackSection>

            <FeedbackSection number="05" title="Избор на маса от интерактивна карта">
              <RatingControl label="Избор на маса от интерактивна карта" value={form.tableMapRating} onChange={(value) => updateField("tableMapRating", value)} />
              <RatingControl label="Колко полезна беше възможността сами да изберете конкретна маса?" value={form.tableMapUsefulnessRating} onChange={(value) => updateField("tableMapUsefulnessRating", value)} />
              <FeedbackTextarea label="Какво Ви хареса най-много в избора на маса чрез интерактивната карта?" value={form.tableMapFavoriteFeature} onChange={(value) => updateField("tableMapFavoriteFeature", value)} placeholder="Например: маса до прозореца, любима зона, по-добра ориентация, удобство..." />
              <OptionGroup label="Бихте ли използвали отново възможността сами да изберете маса?" value={form.tableMapReuseIntent} onChange={(value) => updateField("tableMapReuseIntent", value)} options={["Да, определено", "Вероятно да", "Няма значение", "Вероятно не", "Не"]} />
              <OptionGroup label="Колко важно е за Вас да можете сами да избирате къде да седнете в ресторант?" value={form.tableChoiceImportance} onChange={(value) => updateField("tableChoiceImportance", value)} options={["Много важно", "Важно", "Без значение", "Не е важно"]} />
            </FeedbackSection>

            <FeedbackSection number="06" title="Дигитална система">
              <RatingControl label="Дигитална система" value={form.softwareRating} onChange={(value) => updateField("softwareRating", value)} />
              <OptionGroup label="Коя функция Ви беше най-полезна?" value={form.mostUsefulDigitalFeature} onChange={(value) => updateField("mostUsefulDigitalFeature", value)} options={["Онлайн резервация", "Избор на маса от карта", "Дигитално меню", "Информация за ресторанта", "Навигация в сайта", "Друго"]} />
              <FeedbackTextarea label="Какво бихте подобрили в дигиталното изживяване?" value={form.softwareFeedback} onChange={(value) => updateField("softwareFeedback", value)} />
            </FeedbackSection>

            <FeedbackSection number="07" title="Лоялност">
              <RatingControl label={`Колко вероятно е да посетите ${branding.name} отново?`} value={form.returnLikelihood} onChange={(value) => updateField("returnLikelihood", value)} max={10} min={1} compact />
              <RatingControl label={`Колко вероятно е да препоръчате ${branding.name} на приятел или колега?`} value={form.recommendLikelihood} onChange={(value) => updateField("recommendLikelihood", value)} max={10} min={0} compact />
            </FeedbackSection>

            <FeedbackSection number="08" title="Най-важният въпрос">
              <FeedbackTextarea important label={`Ако можехте да промените само едно нещо в ${branding.name}, какво би било то?`} value={form.oneThingToChange} onChange={(value) => updateField("oneThingToChange", value)} placeholder="Един конкретен детайл, който би направил преживяването още по-добро..." />
            </FeedbackSection>

            {showGooglePrompt && reviewUrl && (
              <div className="rounded-[28px] border border-[#f2d39a]/25 bg-[#c9a56a]/12 p-5">
                <div className="text-lg font-semibold text-[#fff4df]">Благодарим Ви!</div>
                <p className="mt-2 text-sm leading-6 text-white/65">
                  Ако сте останали доволни, ще се радваме да споделите мнението си и в Google Maps.
                </p>
                <a href={reviewUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex rounded-2xl border border-[#f2d39a]/35 bg-[#c9a56a]/20 px-5 py-3 text-sm font-semibold text-[#f2d39a]">
                  Остави Google Review
                </a>
              </div>
            )}

            <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 text-sm text-white/70">
              <input
                type="checkbox"
                checked={form.googleReviewClicked}
                onChange={(event) => updateField("googleReviewClicked", event.target.checked)}
              />
              Ще оставя или вече оставих отзив в Google Maps.
            </label>

            {status === "error" && (
              <div className="rounded-2xl border border-red-300/25 bg-red-500/12 px-4 py-3 text-sm text-red-100">
                {message}
              </div>
            )}

            <button
              type="submit"
              disabled={status === "submitting" || status === "success"}
              className="luxury-button w-full rounded-2xl px-5 py-4 text-sm font-semibold disabled:opacity-60"
            >
              {status === "submitting" ? "Изпращаме..." : status === "success" ? "Изпратено" : "Изпрати обратна връзка"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function App() {
  const { branding } = useTenantBranding();
  const [language, setLanguage] = React.useState(safeReadStoredLanguage);
  const [theme, setTheme] = React.useState(safeReadStoredTheme);
  const [currentPage, setCurrentPage] = React.useState(getInitialPage);
  const pickup = usePickup({
    api: API_BASE_URL, tenant: "casa-di-fratelli", language, phone: branding.phone,
    enabled: branding.isCasa && (currentPage === "home" || currentPage === "menu") &&
      !new URLSearchParams(window.location.search).has("token"),
  });
  const [cmsMenuItems, setCmsMenuItems] = React.useState([]);
  const [cmsEvents, setCmsEvents] = React.useState([]);
  const [restaurantClosure, setRestaurantClosure] = React.useState(null);
  const [closureDismissed, setClosureDismissed] = React.useState(false);
  const swipeStartRef = React.useRef(null);
  const pendingHomeSectionRef = React.useRef("");

  const t = brandTranslations(translations[language] || translations.bg, branding, language);

  const loadMenuItems = React.useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/menu`);
      if (!response.ok) return;

      const data = await response.json();
      setCmsMenuItems(Array.isArray(data) ? data : []);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn("Using fallback menu because public menu failed to load.", error);
      }
    }
  }, []);

  const loadEvents = React.useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/events`);
      if (!response.ok) return;

      const data = await response.json();
      setCmsEvents(Array.isArray(data) ? data : []);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn("Using fallback events because public events failed to load.", error);
      }
    }
  }, []);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("restaurant-lang", language);
      document.documentElement.lang = language;
    }
  }, [language]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("restaurant-theme", theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleTheme = React.useCallback(() => {
    setTheme((currentTheme) => (currentTheme === "light" ? "dark" : "light"));
  }, []);

  React.useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  React.useEffect(() => {
    async function loadRestaurantClosure() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/restaurant-closure`);
        if (!response.ok) return;
        setRestaurantClosure(await response.json());
      } catch (error) {
        if (import.meta.env.DEV) console.warn("Failed to load restaurant closure.", error);
      }
    }
    loadRestaurantClosure();
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const pagePaths = {
      admin: "/admin",
      "reservation-map": "/reservation",
      menu: "/menu",
      privacy: "/privacy",
      "reservation-confirm": "/reservation-confirm",
      feedback: "/feedback",
      home: "/",
    };
    const nextPath = pagePaths[currentPage] || "/";
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
  }, [currentPage]);

  React.useEffect(() => {
    if (typeof document === "undefined") return;

    if (currentPage === "admin") {
      window.location.replace(adminUrl);
      return;
    }
    const canonical = branding.isCasa ? "https://casadifratelli.bg" : window.location.origin;
    const url = canonical + window.location.pathname;
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", url);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
    document.querySelectorAll('link[rel="alternate"][hreflang]').forEach(link => link.setAttribute("href", url));

    let robotsMeta = document.querySelector('meta[name="robots"]');
    if (!robotsMeta) {
      robotsMeta = document.createElement("meta");
      robotsMeta.setAttribute("name", "robots");
      document.head.appendChild(robotsMeta);
    }

    robotsMeta.setAttribute(
      "content",
      document.documentElement.dataset.preview === "true" || ["reservation-confirm", "feedback"].includes(currentPage)
        ? "noindex, nofollow, noarchive" : "index, follow, max-image-preview:large"
    );

    const titles = { menu: "Меню", "reservation-map": "Резервация", privacy: "Поверителност",
      "reservation-confirm": "Потвърждение", feedback: "Обратна връзка" };
    document.title = [titles[currentPage], branding.name, branding.city].filter(Boolean).join(" | ");
  }, [currentPage, branding]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePopState = () => {
      const path = window.location.pathname;

      if (path === "/admin") {
        setCurrentPage("admin");
        return;
      }

      if (path === "/reservation") {
        setCurrentPage("reservation-map");
        return;
      }

      if (path === "/menu") {
        setCurrentPage("menu");
        return;
      }

      if (path === "/privacy") {
        setCurrentPage("privacy");
        return;
      }

      if (path === "/reservation-confirm") {
        setCurrentPage("reservation-confirm");
        return;
      }

      if (path === "/feedback") {
        setCurrentPage("feedback");
        return;
      }

      setCurrentPage("home");
    };

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  React.useEffect(() => {
    loadMenuItems();
  }, [loadMenuItems]);

  const openHomeSection = React.useCallback((sectionId) => {
    if (currentPage === "home") {
      window.requestAnimationFrame(() => {
        document.getElementById(sectionId)?.scrollIntoView({ block: "start" });
      });
      return;
    }

    pendingHomeSectionRef.current = sectionId;
    setCurrentPage("home");
  }, [currentPage]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (pendingHomeSectionRef.current) return;

    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
  }, [currentPage]);

  React.useEffect(() => {
    if (currentPage !== "home" || !pendingHomeSectionRef.current) return;

    const sectionId = pendingHomeSectionRef.current;
    pendingHomeSectionRef.current = "";

    window.requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ block: "start" });
    });
  }, [currentPage]);

  React.useEffect(() => {
    if (typeof window === "undefined" || currentPage === "admin") return undefined;
    if (currentPage === "menu") return undefined;

    const pages = ["home", "menu", "reservation-map", "privacy"];

    const handleTouchStart = (event) => {
      if (event.touches.length !== 1 || isInteractiveSwipeTarget(event.target)) {
        swipeStartRef.current = null;
        return;
      }

      const touch = event.touches[0];
      swipeStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
      };
    };

    const handleTouchEnd = (event) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || event.changedTouches.length !== 1) return;

      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      if (Math.abs(deltaX) < 70 || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) return;

      const index = pages.indexOf(currentPage);
      if (index === -1) return;

      const nextIndex = deltaX < 0 ? index - 1 : index + 1;
      if (nextIndex < 0 || nextIndex >= pages.length) return;

      setCurrentPage(pages[nextIndex]);
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [currentPage]);

  const cookieConsentBanner = currentPage !== "admin" ? (
    <CookieConsentBanner language={language} onOpenPrivacy={() => setCurrentPage("privacy")} />
  ) : null;
  const closureModal = currentPage !== "admin" && !closureDismissed ? (
    <RestaurantClosureModal
      closure={restaurantClosure}
      onDismiss={() => setClosureDismissed(true)}
      onReserve={() => {
        setClosureDismissed(true);
        if (restaurantClosure?.reopenDate) {
          window.history.replaceState({}, "", `/reservation?date=${restaurantClosure.reopenDate}`);
        }
        setCurrentPage("reservation-map");
      }}
    />
  ) : null;

  if (currentPage === "admin") {
    return <a href={adminUrl}>Към администрацията</a>;
  }

  if (currentPage === "reservation-map") {
    return (
      <>
        <React.Suspense fallback={<PageLoader />}>
          <ReservationPage
            t={t}
            language={language}
            setLanguage={setLanguage}
            onBack={() => setCurrentPage("home")}
            onOpenPrivacy={() => setCurrentPage("privacy")}
            onReservationComplete={() => setCurrentPage("home")}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </React.Suspense>
        <BackToTopButton />
        {cookieConsentBanner}
        {closureModal}
      </>
    );
  }

  if (currentPage === "menu") {
    return (
      <>
        <React.Suspense fallback={<PageLoader />}>
          <MenuPage
            pickup={pickup}
            t={t}
            language={language}
            setLanguage={setLanguage}
            onOpenReservation={() => setCurrentPage("reservation-map")}
            onBackHome={() => setCurrentPage("home")}
            onOpenSection={openHomeSection}
            onOpenPrivacy={() => setCurrentPage("privacy")}
            cmsMenuItems={cmsMenuItems}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </React.Suspense>
        <PickupLayer pickup={pickup} />
        <BackToTopButton />
        {cookieConsentBanner}
        {closureModal}
      </>
    );
  }

  if (currentPage === "privacy") {
    return (
      <>
        <React.Suspense fallback={<PageLoader />}>
          <PrivacyPage
            t={t}
            language={language}
            setLanguage={setLanguage}
            onOpenReservation={() => setCurrentPage("reservation-map")}
            onOpenMenu={() => setCurrentPage("menu")}
            onOpenSection={openHomeSection}
            onBackHome={() => setCurrentPage("home")}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </React.Suspense>
        <BackToTopButton />
        {cookieConsentBanner}
        {closureModal}
      </>
    );
  }

  if (currentPage === "reservation-confirm") {
    return (
      <>
        <ReservationConfirmPage onBackHome={() => setCurrentPage("home")} />
        <BackToTopButton />
        {cookieConsentBanner}
        {closureModal}
      </>
    );
  }

  if (currentPage === "feedback") {
    return (
      <>
        <FeedbackPage onBackHome={() => setCurrentPage("home")} />
        <BackToTopButton />
        {cookieConsentBanner}
        {closureModal}
      </>
    );
  }

  return (
    <>
      <HomePage
        pickup={pickup}
        t={t}
        language={language}
        setLanguage={setLanguage}
        onOpenReservation={() => setCurrentPage("reservation-map")}
        onOpenMenu={() => setCurrentPage("menu")}
        onOpenSection={openHomeSection}
        onOpenPrivacy={() => setCurrentPage("privacy")}
        cmsMenuItems={cmsMenuItems}
        cmsEvents={cmsEvents}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
      <PickupLayer pickup={pickup} />
      <BackToTopButton />
      {cookieConsentBanner}
      {closureModal}
    </>
  );
}
