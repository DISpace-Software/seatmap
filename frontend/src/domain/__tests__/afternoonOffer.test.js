import test from "node:test";
import assert from "node:assert/strict";
import { offerChannelLabel, offerAdditionalTerms, offerDaysLabel } from "../afternoonOffer.js";
import { CASA_BRANDING, normalizeTenantBranding, brandingPayload } from "../../config/tenantBranding.js";

test("channel copy accurately distinguishes website, phone and both", () => {
  for (const language of ["bg", "en", "ru"]) {
    const labels = [[true, true], [true, false], [false, true]].map(([website, phone]) => offerChannelLabel({ afternoonOfferWebsite: website, afternoonOfferPhone: phone }, language));
    assert.equal(new Set(labels).size, 3);
    assert.ok(labels.every(Boolean));
  }
  assert.equal(offerChannelLabel({}), "");
});
test("hidden offer preserves conditions and selected channels for later reuse", () => {
  const input = { ...CASA_BRANDING, afternoonOfferEnabled: false, afternoonOfferPhone: false, afternoonOfferTermsBg: "Без алкохол.\nНе се комбинира с други оферти." };
  const saved = brandingPayload(normalizeTenantBranding(input));
  assert.equal(saved.afternoonOfferPhone, false);
  assert.equal(saved.afternoonOfferTermsBg, input.afternoonOfferTermsBg);
  assert.equal(saved.afternoonOfferEnabled, false);
});
test("conditions use requested translation, then Bulgarian, with plain text preserved", () => {
  const offer = { afternoonOfferTermsBg: "Условия", afternoonOfferTermsEn: "Terms" };
  assert.equal(offerAdditionalTerms(offer, "en"), "Terms");
  assert.equal(offerAdditionalTerms(offer, "ru"), "Условия");
  assert.equal(offerAdditionalTerms({}, "en"), "");
});
test("no-channel or phone-without-number campaigns cannot be displayed", () => {
  for (const patch of [{ afternoonOfferWebsite: false, afternoonOfferPhone: false }, { phone: "" }]) {
    assert.equal(normalizeTenantBranding({ ...CASA_BRANDING, afternoonOfferEnabled: true, ...patch }).afternoonOfferEnabled, false);
  }
  assert.equal(normalizeTenantBranding({ ...CASA_BRANDING, phone: "", afternoonOfferPhone: false, afternoonOfferEnabled: true }).afternoonOfferEnabled, true);
});

test("restaurant offers are independent and do not inherit Casa's enabled campaign", () => {
  const casa = normalizeTenantBranding({ ...CASA_BRANDING, afternoonOfferEnabled: true }, { tenantId: "casa-di-fratelli" });
  const cofein = normalizeTenantBranding({ ...CASA_BRANDING, name: "Cofein", afternoonOfferEnabled: true, afternoonOfferPercent: 10, afternoonOfferPhone: false, afternoonOfferTermsBg: "Само през сайта" }, { tenantId: "cofein" });
  const other = normalizeTenantBranding({ name: "New restaurant" }, { tenantId: "new-restaurant" });
  assert.equal(casa.afternoonOfferPercent, 15);
  assert.equal(cofein.afternoonOfferPercent, 10);
  assert.equal(cofein.isCasa, false);
  assert.equal(cofein.afternoonOfferEnabled, true);
  assert.equal(offerChannelLabel(cofein), "Само при резервация през сайта");
  assert.equal(other.afternoonOfferEnabled, false);
  assert.equal(other.phone, "");
});

test("weekday schedules survive saving and exclude weekend labels in all languages", () => {
  const saved = brandingPayload(normalizeTenantBranding({ ...CASA_BRANDING, afternoonOfferEnabled: true, afternoonOfferDays: 31 }));
  assert.equal(saved.afternoonOfferDays, 31);
  assert.equal(saved.afternoonOfferEnabled, true);
  assert.equal(offerDaysLabel(saved, "bg"), "Понеделник–петък");
  assert.equal(offerDaysLabel(saved, "en"), "Monday–Friday");
  assert.equal(offerDaysLabel(saved, "ru"), "Понедельник–пятница");
  assert.equal(offerDaysLabel({ afternoonOfferDays: 96 }), "Съб, Нед");
  assert.equal(offerDaysLabel({ afternoonOfferDays: 5 }), "Пон, Ср");
});
test("legacy daily schedules stay daily; invalid schedules never advertise an offer", () => {
  const legacy = { ...CASA_BRANDING, afternoonOfferEnabled: true };
  delete legacy.afternoonOfferDays;
  assert.equal(normalizeTenantBranding(legacy).afternoonOfferDays, 127);
  for (const mask of [0, -1, 128, 1.5, null, "31"]) {
    assert.equal(normalizeTenantBranding({ ...legacy, afternoonOfferDays: mask }).afternoonOfferEnabled, false);
  }
  for (let index = 0; index < 7; index++) assert.ok(offerDaysLabel({ afternoonOfferDays: 1 << index }));
});
