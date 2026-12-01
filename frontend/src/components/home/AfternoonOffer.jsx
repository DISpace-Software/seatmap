import { offerChannelLabel, offerAdditionalTerms } from "../../domain/afternoonOffer";
import { useTenantBranding } from "../../context/TenantBrandingContext";
import "./afternoon-offer.css";

const copy = {
  bg: { title: "Следобед по италиански", details: "Виж офертата", reserve: "Резервирай маса", call: "Обади се", terms: "Отстъпката важи за резервации с час на посещение в посочения диапазон, включително крайния час. Часът на създаване на резервацията няма значение. За условията по сметката се обърнете към екипа." },
  en: { title: "An Italian afternoon", details: "View offer", reserve: "Book a table", call: "Call us", terms: "The discount applies to reservations with an arrival time within this range, including the end time. The time you make the booking does not matter. Ask our team about how the discount applies to your bill." },
  ru: { title: "День со вкусом Италии", details: "Об акции", reserve: "Забронировать стол", call: "Позвонить", terms: "Скидка действует для бронирований со временем посещения в указанном диапазоне, включая конечное время. Время создания бронирования не имеет значения. Условия применения скидки к счёту уточняйте у команды ресторана." },
};

// Native disclosure keeps keyboard, touch and screen-reader behaviour consistent.
// The offer scrolls with the page; it never increases the fixed header height.
export default function AfternoonOffer({ language = "bg", onOpenReservation }) {
  const { branding } = useTenantBranding();
  if (!branding.isCasa || !branding.afternoonOfferEnabled) return null;
  const text = copy[language] || copy.bg;
  return <aside className="afternoon-offer" aria-label={text.title}>
    <details className="afternoon-offer__inner">
      <summary className="afternoon-offer__summary">
        <span className="afternoon-offer__badge">−{branding.afternoonOfferPercent}%</span>
        <span className="afternoon-offer__copy">
          <span className="afternoon-offer__title">{text.title}<span className="afternoon-offer__time">{branding.afternoonOfferStart}–{branding.afternoonOfferEnd}</span></span>
          <span className="afternoon-offer__subtitle">{offerChannelLabel(branding, language)}</span>
        </span>
        <span className="afternoon-offer__link">{text.details}<span className="afternoon-offer__arrow" aria-hidden="true">↗</span></span>
      </summary>
      <div className="afternoon-offer__details">
        <p>{text.terms}</p>
        {offerAdditionalTerms(branding, language) && <p className="afternoon-offer__custom-terms">{offerAdditionalTerms(branding, language)}</p>}
        <div className="afternoon-offer__actions">
          {branding.afternoonOfferWebsite && <button type="button" className="luxury-button rounded-full px-5 py-2.5 text-sm" onClick={onOpenReservation}>{text.reserve}</button>}
          {branding.afternoonOfferPhone && branding.phone && <a href={`tel:${branding.phone}`}>{text.call} · {branding.phone}</a>}
        </div>
      </div>
    </details>
  </aside>;
}
