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
  defaultGardenTables,
  defaultIndoorTables,
  defaultOpenTerraceTables,
} from "../../../domain/reservations/tableConfig";
import {
  getAvailableReservationTimesForDate,
  getDateInputValueAfterDays,
  getTodayInputValue,
  isDateBeyondReservationWindow,
  isPastTimeForDate,
} from "../../../domain/reservations/dateTimeRules";
import { getActiveLayoutTables } from "../../../domain/reservations/layoutTables";
import { isBlockedSlotForSelection } from "../../../domain/reservations/availability";
import { getPublicMapTablePoints } from "../../../domain/reservations/publicMapLayout";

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

function MapWindow({ className = "", label, vertical = false }) {
  return (
    <div className={`pointer-events-none absolute z-10 ${className}`}>
      <div
        className={`relative h-full w-full overflow-hidden rounded-full border border-sky-200/35 bg-sky-100/[0.065] shadow-[0_0_26px_rgba(125,211,252,0.14)] backdrop-blur ${
          vertical ? "" : ""
        }`}
      >
        <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.22),transparent_36%),repeating-linear-gradient(90deg,transparent_0_18%,rgba(186,230,253,0.2)_18%_19%,transparent_19%_38%)]" />
        <div className="absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-sky-100/35" />
        <div className="absolute bottom-1 left-3 right-3 h-px bg-white/16" />
        <div
          className={`relative flex h-full w-full items-center justify-center text-[8px] font-bold uppercase tracking-[0.28em] text-sky-100/86 ${
            vertical ? "-rotate-90 whitespace-nowrap" : ""
          }`}
        >
          {label}
        </div>
      </div>
    </div>
  );
}

function TerraceEntry({ label }) {
  return (
    <div className="pointer-events-none absolute bottom-1 left-1/2 z-10 w-[24%] -translate-x-1/2 text-center">
      <div className="mx-auto h-6 w-16 rounded-t-full border-x border-t border-[#d6b278]/55 bg-[radial-gradient(circle_at_50%_100%,rgba(214,178,120,0.28),transparent_62%)] shadow-[0_0_18px_rgba(214,178,120,0.16)]" />
      <div className="mx-auto h-1 w-20 rounded-full bg-[#d6b278]/55" />
      <div className="mx-auto mt-0.5 max-w-[96px] rounded-full border border-[#c9a56a]/28 bg-black/48 px-2 py-0.5 text-[7px] font-bold uppercase tracking-[0.16em] text-[#f2d39a] backdrop-blur">
        {label}
      </div>
    </div>
  );
}

function TopRestaurantEntry({ label }) {
  return (
    <div className="public-open-terrace-entry pointer-events-none absolute left-1/2 top-2 z-10 w-[32%] -translate-x-1/2 text-center">
      <div className="mx-auto h-6 w-16 rounded-b-full border-x border-b border-[#d6b278]/55 bg-[radial-gradient(circle_at_50%_0%,rgba(214,178,120,0.28),transparent_62%)] shadow-[0_0_18px_rgba(214,178,120,0.16)]" />
      <div className="mx-auto h-1 w-20 rounded-full bg-[#d6b278]/55" />
      <div className="mx-auto mt-0.5 max-w-[116px] rounded-full border border-[#c9a56a]/28 bg-black/48 px-2 py-0.5 text-[7px] font-bold uppercase tracking-[0.14em] text-[#f2d39a] backdrop-blur">
        {label}
      </div>
    </div>
  );
}

function SideEntry({ label }) {
  return (
    <div className="pointer-events-none absolute left-1 top-[60%] z-10 flex -translate-y-1/2 items-center">
      <div className="h-14 w-5 rounded-r-full border-y border-r border-[#d6b278]/55 bg-[radial-gradient(circle_at_0%_50%,rgba(214,178,120,0.32),transparent_68%)] shadow-[0_0_18px_rgba(214,178,120,0.16)]" />
      <div className="h-12 w-1 rounded-full bg-[#d6b278]/55" />
      <div className="ml-1 rounded-full border border-[#c9a56a]/28 bg-black/48 px-2 py-1 text-[7px] font-bold uppercase tracking-[0.16em] text-[#f2d39a] backdrop-blur">
        {label}
      </div>
    </div>
  );
}

function IndoorPartitionWall({ label }) {
  return (
    <div className="pointer-events-none absolute right-5 top-[51%] z-10 h-4 w-[50%] -translate-y-1/2">
      <div className="relative h-full w-full rounded-full border border-stone-200/14 bg-[linear-gradient(180deg,rgba(255,244,223,0.18),rgba(63,47,34,0.78),rgba(255,244,223,0.12))] shadow-[0_0_28px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.2)]">
        <div className="absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-[#f2d39a]/20" />
        <div className="absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-white/12" />
      </div>
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-black/35 px-2 py-0.5 text-[7px] font-bold uppercase tracking-[0.18em] text-white/55 backdrop-blur">
        {label}
      </div>
    </div>
  );
}

function IndoorTerraceEntry({ label }) {
  return (
    <div className="pointer-events-none absolute bottom-1 left-[45%] z-10 w-[28%] -translate-x-1/2 text-center">
      <div className="mx-auto h-6 w-16 rounded-t-full border-x border-t border-emerald-200/45 bg-[radial-gradient(circle_at_50%_100%,rgba(110,231,183,0.2),transparent_64%)] shadow-[0_0_18px_rgba(110,231,183,0.14)]" />
      <div className="mx-auto h-1 w-20 rounded-full bg-emerald-200/45" />
      <div className="mx-auto mt-0.5 max-w-[104px] rounded-full border border-emerald-200/20 bg-black/48 px-2 py-0.5 text-[7px] font-bold uppercase tracking-[0.14em] text-emerald-100/90 backdrop-blur">
        {label}
      </div>
    </div>
  );
}

function WallTv({ label }) {
  return (
    <div className="pointer-events-none absolute left-[4%] top-[50%] z-10">
      <div className="relative h-16 w-6 rounded-lg border border-white/18 bg-[#080706] shadow-[0_0_24px_rgba(0,0,0,0.42)]">
        <div className="absolute inset-1 rounded-lg bg-[linear-gradient(160deg,rgba(56,189,248,0.28),rgba(255,255,255,0.08)_42%,rgba(20,184,166,0.16))]" />
        <div className="absolute left-1/2 top-1/2 h-8 w-px -translate-x-1/2 -translate-y-1/2 bg-white/25" />
      </div>
      <div className="mt-1 -translate-x-4 rounded-full border border-white/10 bg-black/30 px-2 py-1 text-[7px] font-bold uppercase tracking-[0.16em] text-white/60">
        {label}
      </div>
    </div>
  );
}

function MergedTableRail({ tables, selectedIds, groups }) {
  const selectedSet = new Set(selectedIds);

  return groups
    .map((group) => {
      const selectedInGroup = group.filter((id) => selectedSet.has(id));
      if (selectedInGroup.length < 2) return null;

      const selectedTables = selectedInGroup
        .map((id) => tables.find((table) => table.id === id))
        .filter(Boolean);

      if (selectedTables.length < 2) return null;

      const x = selectedTables.reduce((sum, table) => sum + table.x, 0) / selectedTables.length;
      const minY = Math.min(...selectedTables.map((table) => table.y));
      const maxY = Math.max(...selectedTables.map((table) => table.y));

      return (
        <div
          key={group.join("-")}
          className="pointer-events-none absolute z-[4] w-9 -translate-x-1/2 rounded-[18px] border border-[#f2d39a]/38 bg-[linear-gradient(180deg,rgba(246,217,158,0.32),rgba(91,64,40,0.56),rgba(246,217,158,0.24))] shadow-[0_0_36px_rgba(201,165,106,0.24),inset_0_1px_0_rgba(255,255,255,0.2)] md:w-11"
          style={{
            left: `${x}%`,
            top: `calc(${minY}% - 24px)`,
            height: `calc(${maxY - minY}% + 48px)`,
          }}
        >
          <div className="absolute inset-1 rounded-[14px] border border-white/10" />
          <div className="absolute left-1/2 top-3 bottom-3 w-px -translate-x-1/2 bg-[#fff4df]/20" />
        </div>
      );
    })
    .filter(Boolean);
}

function MergedHorizontalTableRail({ tables, selectedIds, groups }) {
  const selectedSet = new Set(selectedIds);

  return groups
    .map((group) => {
      const selectedInGroup = group.filter((id) => selectedSet.has(id));
      if (selectedInGroup.length < 2) return null;

      const selectedTables = selectedInGroup
        .map((id) => tables.find((table) => table.id === id))
        .filter(Boolean);

      if (selectedTables.length < 2) return null;

      const y = selectedTables.reduce((sum, table) => sum + table.y, 0) / selectedTables.length;
      const minX = Math.min(...selectedTables.map((table) => table.x));
      const maxX = Math.max(...selectedTables.map((table) => table.x));

      return (
        <div
          key={group.join("-")}
          className="pointer-events-none absolute z-[4] h-10 -translate-y-1/2 rounded-[18px] border border-[#f2d39a]/38 bg-[linear-gradient(90deg,rgba(246,217,158,0.3),rgba(91,64,40,0.56),rgba(246,217,158,0.24))] shadow-[0_0_36px_rgba(201,165,106,0.24),inset_0_1px_0_rgba(255,255,255,0.2)] md:h-11"
          style={{
            left: `calc(${minX}% - 24px)`,
            top: `${y}%`,
            width: `calc(${maxX - minX}% + 48px)`,
          }}
        >
          <div className="absolute inset-1 rounded-[14px] border border-white/10" />
          <div className="absolute left-3 right-3 top-1/2 h-px -translate-y-1/2 bg-[#fff4df]/20" />
        </div>
      );
    })
    .filter(Boolean);
}

function getTableChairPositions(seats) {
  const count = Math.max(1, Math.min(10, Number(seats || 4)));
  if (count === 1) return [{ side: "top", offset: 50 }];
  if (count === 2) return [{ side: "top", offset: 50 }, { side: "bottom", offset: 50 }];
  if (count === 3) return [
    { side: "top", offset: 50 },
    { side: "left", offset: 50 },
    { side: "right", offset: 50 },
  ];

  const positions = [
    { side: "left", offset: 50 },
    { side: "right", offset: 50 },
  ];
  const remaining = count - positions.length;
  const topCount = Math.ceil(remaining / 2);
  const bottomCount = Math.floor(remaining / 2);
  const addSide = (side, sideCount) => {
    for (let index = 0; index < sideCount; index += 1) {
      positions.push({ side, offset: ((index + 1) / (sideCount + 1)) * 100 });
    }
  };
  addSide("top", topCount);
  addSide("bottom", bottomCount);
  return positions;
}

function RestaurantTableVisual({ table, selected, reserved }) {
  const seats = Math.max(1, Number(table.seats || 4));
  const isLong = seats >= 6 || table.wide;
  const isTwoSeat = seats <= 2;
  const width = isTwoSeat ? 40 : isLong ? 58 : 44;
  const height = isTwoSeat ? 30 : isLong ? 39 : 44;
  const chairs = getTableChairPositions(seats);

  return (
    <div className="public-table-fixture relative" style={{ width: width + 24, height: height + 24 }}>
      {chairs.map((chair, index) => {
        const vertical = chair.side === "left" || chair.side === "right";
        const style = vertical
          ? {
              top: `${chair.offset}%`,
              [chair.side]: 0,
              transform: `translate(${chair.side === "left" ? "-10%" : "10%"}, -50%)`,
            }
          : {
              left: `${chair.offset}%`,
              [chair.side]: 0,
              transform: `translate(-50%, ${chair.side === "top" ? "-10%" : "10%"})`,
            };

        return (
          <span
            key={`${chair.side}-${index}`}
            aria-hidden="true"
            className={`public-table-chair ${vertical ? "public-table-chair-side" : ""} ${
              reserved ? "public-table-chair-reserved" : ""
            }`}
            style={style}
          />
        );
      })}

      <span
        className={`public-table-surface absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center ${
          isTwoSeat ? "rounded-[16px]" : isLong ? "rounded-[13px]" : "rounded-[15px]"
        } ${isLong ? "public-table-surface-long" : ""} ${
          selected
            ? "public-table-surface-selected"
            : reserved
            ? "public-table-surface-reserved"
            : ""
        }`}
        style={{ width, height }}
      >
        <span className="public-table-highlight" aria-hidden="true" />
        {selected && (
          <svg className="casa-table-check" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path pathLength="1" d="M2 9l4.5 4.5L16 4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </div>
  );
}

function GardenTable({ table, selected, reserved, onSelect, area = "garden" }) {
  const points = getPublicMapTablePoints(table, area);
  const positionStyle = {
    "--public-table-x": `${points.desktop.x}%`,
    "--public-table-y": `${points.desktop.y}%`,
    "--public-tablet-table-x": `${points.tablet.x}%`,
    "--public-tablet-table-y": `${points.tablet.y}%`,
    "--public-mobile-table-x": `${points.mobile.x}%`,
    "--public-mobile-table-y": `${points.mobile.y}%`,
  };
  const commonClass = `absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300 ${
    reserved
      ? "cursor-not-allowed scale-90 opacity-75 md:scale-100"
      : selected
      ? "scale-95 md:scale-110"
      : "scale-90 hover:scale-95 md:scale-100 md:hover:scale-105"
  }`;

  return (
    <button
      type="button"
      disabled={reserved}
      onClick={() => onSelect(table, area)}
      data-selected={selected ? "true" : "false"}
      aria-pressed={selected}
      className={`public-responsive-table-position reservation-map-table-node ${commonClass}`}
      style={positionStyle}
      aria-label={`${table.id}, ${table.seats} seats`}
    >
      <RestaurantTableVisual table={table} selected={selected} reserved={reserved} />
    </button>
  );
}

function OpenTerraceMap({ tables, selectedIds, onSelect, labels }) {
  return (
    <div className="reservation-map-surface open-terrace-map relative h-[160px] min-h-0 overflow-hidden rounded-[24px] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(110,231,183,0.13),_transparent_34%),radial-gradient(circle_at_50%_100%,rgba(201,165,106,0.13),transparent_38%),linear-gradient(180deg,rgba(30,34,25,0.96),rgba(14,16,11,0.96))] shadow-inner md:h-auto md:min-h-[520px]">
      <div className="map-grid absolute inset-5 rounded-[22px] border border-[#c9a56a]/14 bg-[linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(180deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[length:42px_42px]" />
      <TopRestaurantEntry label={labels.restaurantEntrance} />
      {tables.map((table) => (
        <GardenTable
          key={table.id}
          table={table}
          selected={selectedIds.includes(table.id)}
          reserved={false}
          onSelect={onSelect}
          area="openTerrace"
        />
      ))}
    </div>
  );
}

function GardenMap({ tables, selectedIds, onSelect, labels }) {
  return (
    <div className="reservation-map-surface garden-map relative min-h-[560px] overflow-hidden rounded-[24px] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(60,169,126,0.13),_transparent_34%),linear-gradient(180deg,rgba(34,40,28,0.96),rgba(16,18,13,0.96))] shadow-inner md:min-h-[800px]">
      <div className="map-grid absolute inset-5 rounded-[22px] border border-[#c9a56a]/14 bg-[linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(180deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[length:42px_42px]" />
      <MapWindow className="left-5 right-5 top-3 h-4" label={labels.windows} />
      <MapWindow className="bottom-5 left-3 top-5 w-4" label={labels.windows} vertical />
      <MapWindow className="bottom-5 right-3 top-5 w-4" label={labels.windows} vertical />
      <WallTv label={labels.tv} />
      <TerraceEntry label={labels.terraceEntrance} />
      {tables.map((table) => (
        <GardenTable
          key={table.id}
          table={table}
          selected={selectedIds.includes(table.id)}
          reserved={false}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function IndoorTable({ table, selected, reserved, onSelect, labels }) {
  const points = getPublicMapTablePoints(table, "indoor");

  return (
    <button
      type="button"
      disabled={reserved}
      onClick={() => onSelect(table, "indoor")}
      data-selected={selected ? "true" : "false"}
      aria-pressed={selected}
      className={`public-responsive-table-position reservation-map-table-node absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300 ${
        reserved
          ? "cursor-not-allowed scale-[0.86] opacity-75 md:scale-100"
          : selected
          ? "scale-[0.92] md:scale-110"
          : "scale-[0.86] hover:scale-90 md:scale-100 md:hover:scale-105"
      }`}
      style={{
        "--public-table-x": `${points.desktop.x}%`,
        "--public-table-y": `${points.desktop.y}%`,
        "--public-tablet-table-x": `${points.tablet.x}%`,
        "--public-tablet-table-y": `${points.tablet.y}%`,
        "--public-mobile-table-x": `${points.mobile.x}%`,
        "--public-mobile-table-y": `${points.mobile.y}%`,
      }}
      aria-label={`${table.id}, ${table.seats} ${labels.seats}`}
    >
      <div className="relative flex min-w-[72px] flex-col items-center">
        <RestaurantTableVisual table={table} selected={selected} reserved={reserved} />
        <div className="map-seat-label mt-2 text-center text-[10px] text-white/45">
          {table.seats} {labels.seats}
        </div>
      </div>
    </button>
  );
}

function IndoorMap({ tables, selectedIds, onSelect, labels }) {
  return (
    <div className="reservation-map-surface indoor-map relative min-h-[760px] overflow-hidden rounded-[24px] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(201,165,106,0.16),_transparent_34%),radial-gradient(circle_at_18%_60%,rgba(125,211,252,0.08),transparent_25%),linear-gradient(180deg,rgba(39,27,21,0.96),rgba(16,12,10,0.96))] md:min-h-[830px]">
      <div className="map-grid absolute inset-5 rounded-[22px] border border-[#c9a56a]/14 bg-[linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(180deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[length:42px_42px]" />
      <MapWindow className="left-3 top-5 h-[50%] w-4" label={labels.windows} vertical />
      <MapWindow className="bottom-5 left-3 top-[70%] w-4" label={labels.windows} vertical />
      <SideEntry label={labels.entrance} />
      <IndoorPartitionWall label={labels.wall} />
      <IndoorTerraceEntry label={labels.terraceEntrance} />
      {tables.map((table) => (
        <IndoorTable
          key={table.id}
          table={table}
          selected={selectedIds.includes(table.id)}
          reserved={false}
          onSelect={onSelect}
          labels={labels}
        />
      ))}
    </div>
  );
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
  const [layoutTables, setLayoutTables] = React.useState({
    indoor: defaultIndoorTables,
    garden: defaultGardenTables,
    openTerrace: defaultOpenTerraceTables,
  });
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
    async function loadTableLayout() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/table-layouts`);
        if (!response.ok) return;

        const items = await response.json();
        setLayoutTables({
          indoor: getActiveLayoutTables(items, "indoor", defaultIndoorTables),
          garden: getActiveLayoutTables(items, "garden", defaultGardenTables),
          openTerrace: getActiveLayoutTables(items, "openTerrace", defaultOpenTerraceTables),
        });
      } catch (error) {
        console.warn("Using fallback table layout.", error);
      }
    }

    loadTableLayout();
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
    wall: localText(language, "Стена", "Wall", "Стена"),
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
      capacity: "16",
    },
    {
      value: "garden",
      title: labels.gardenTitle,
      subtitle: localText(language, "Покрита тераса", "Covered terrace", "Крытая терраса"),
      capacity: "24+",
    },
    {
      value: "openTerrace",
      title: labels.openTerraceTitle,
      subtitle: localText(language, "Свежа външна зона", "Open air corner", "Свежая открытая зона"),
      capacity: "8",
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

    const isSelected = selectedTables.some((selected) => selected.id === table.id);

    if (selectedTables.length > 0) {
      return isSelected;
    }

    if (requestedGuests <= 2) return table.seats <= 4;
    return table.seats >= requestedGuests;
  };

  const visibleGardenTables = gardenTables.filter((table) => canShowTable(table, "garden"));
  const visibleIndoorTables = indoorTables.filter((table) => canShowTable(table, "indoor"));
  const visibleOpenTerraceTables = openTerraceTables.filter((table) => canShowTable(table, "openTerrace"));

  const handleSelect = (table, area) => {
    if (!canShowSearchParams) return;
    if (requiresPhoneReservation) return;
    if (blockedTableIds.has(table.id)) return;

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
  const canOpenForm = canShowSearchParams && !requiresPhoneReservation && selectedTables.length === 1 && hasEnoughSeats;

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

            {requiresPhoneReservation || noSingleTableAvailable ? (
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
                  {selectedArea === "garden" ? (
                    <GardenMap tables={visibleGardenTables} selectedIds={selectedIds} onSelect={handleSelect} labels={labels} />
                  ) : selectedArea === "openTerrace" ? (
                    <OpenTerraceMap tables={visibleOpenTerraceTables} selectedIds={selectedIds} onSelect={handleSelect} labels={labels} />
                  ) : (
                    <IndoorMap tables={visibleIndoorTables} selectedIds={selectedIds} onSelect={handleSelect} labels={labels} />
                  )}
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
                      "След това ще покажем само подходящите свободни маси.",
                      "Then we will show only suitable available tables.",
                      "После этого мы покажем только подходящие свободные столы."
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
