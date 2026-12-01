const channels = {
  bg: { both: "При резервация през сайта или по телефона", website: "Само при резервация през сайта", phone: "Само при резервация по телефона" },
  en: { both: "When booking online or by phone", website: "Only when booking on our website", phone: "Only when booking by phone" },
  ru: { both: "При бронировании на сайте или по телефону", website: "Только при бронировании на сайте", phone: "Только при бронировании по телефону" },
};

export function offerChannelLabel(offer, language = "bg") {
  const text = channels[language] || channels.bg;
  if (offer.afternoonOfferWebsite && offer.afternoonOfferPhone) return text.both;
  if (offer.afternoonOfferWebsite) return text.website;
  if (offer.afternoonOfferPhone) return text.phone;
  return "";
}

// Keep the restaurant's authoritative Bulgarian conditions visible if no
// translation exists. Never inject HTML from this public, editable content.
export function offerAdditionalTerms(offer, language = "bg") {
  const suffix = language === "en" ? "En" : language === "ru" ? "Ru" : "Bg";
  return offer[`afternoonOfferTerms${suffix}`]?.trim() || offer.afternoonOfferTermsBg?.trim() || "";
}

// ISO weekday bits describe the restaurant-local visit day, never the booking day.
export function offerDaysLabel(offer, language = "bg") {
  const labels = {
    bg: { all: "Всеки ден", weekdays: "Понеделник–петък", days: ["Пон", "Вт", "Ср", "Чет", "Пет", "Съб", "Нед"] },
    en: { all: "Every day", weekdays: "Monday–Friday", days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
    ru: { all: "Каждый день", weekdays: "Понедельник–пятница", days: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] },
  };
  const text = labels[language] || labels.bg;
  const mask = offer.afternoonOfferDays ?? 127;
  if (!Number.isInteger(mask) || mask < 1 || mask > 127) return "";
  if (mask === 127) return text.all;
  if (mask === 31) return text.weekdays;
  return text.days.filter((_, index) => mask & (1 << index)).join(", ");
}
