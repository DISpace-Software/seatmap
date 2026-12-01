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
