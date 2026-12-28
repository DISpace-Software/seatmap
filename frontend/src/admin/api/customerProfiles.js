import { getValue } from "./wireValue.js";
import { normalizeCustomerHistoryReservation } from "./reservationMappers.js";
import { sofiaDate } from "../../domain/customers/customerActivity.js";

function contactKeys(row) {
  const email = String(getValue(row, "email") || "").trim().toLowerCase();
  const phone = String(getValue(row, "phone") || "");
  let digits = /\p{L}/u.test(phone) ? "" : phone.replace(/[^0-9]/g, "").replace(/^00/, "");
  if (/^3590\d{8,9}$/.test(digits)) digits = digits.slice(3);
  else if (/^359\d{8,9}$/.test(digits)) digits = "0" + digits.slice(3);
  return [/^[^@\s]+@[^@\s]+$/.test(email) && email, /^\d{6,15}$/.test(digits) && !/^0+$/.test(digits) && digits].filter(Boolean);
}

// The server owns identity attribution, including deleted bookings. Never merge
// different profiles in the browser just because they share a contact.
export function normalizeCustomerProfiles(profiles, blacklist) {
  const blocked = new Set(blacklist.flatMap(contactKeys));
  const counts = new Map();
  for (const profile of profiles) {
    for (const contact of contactKeys(profile)) counts.set(contact,(counts.get(contact) || 0)+1);
  }
  return profiles.map(profile => {
    const read = key => getValue(profile, key);
    const profileId = read("id");
    const reservations = (read("reservations") || []).map(normalizeCustomerHistoryReservation)
      .filter(row => row.id)
      .sort((a, b) => b.reservedDate.localeCompare(a.reservedDate) || b.reservedTime.localeCompare(a.reservedTime));
    const count = Number(read("reservationCount") ?? reservations.length);
    return {
      key: String(profileId), profileId, reservations, count,
      guestName: read("guestName") || "—", phone: read("phone") || "", email: read("email") || "",
      birthDate: read("birthDate") || "", birthdayEmailLastSentAtUtc: read("birthdayEmailLastSentAtUtc") || null,
      marketingConsent: Boolean(read("marketingConsent")),
      firstReservation: sofiaDate(read("firstReservationAtUtc")),
      lastReservation: sofiaDate(read("lastReservationAtUtc") || read("firstReservationAtUtc")),
      addedDate: sofiaDate(read("addedAtUtc") || read("firstReservationAtUtc")),
      isManualProfile: read("isManualProfile") ?? (!count && !reservations.length),
      sharedContact: contactKeys(profile).some(key => counts.get(key)>1),
      isBlacklisted: contactKeys(profile).some(key => blocked.has(key)),
      hasCrm: Number.isInteger(read("crmRevision")),
      crmRevision: read("crmRevision"), isVip: read("isVip") === true, staffNote: read("staffNote") || "",
      isRegularCustomer: read("isRegularCustomer") === true,
      frequentNoShow: read("frequentNoShow") === true, recentNoShows: Number(read("recentNoShows") || 0),
      visits: Number(read("visits") || 0), noShows: Number(read("noShows") || 0),
      guestCancellations: Number(read("guestCancellations") || 0),
      adminCancellations: Number(read("adminCancellations") || 0),
      deletedCount: Number(read("deletedCount") || 0), attendanceRate: read("attendanceRate") ?? null,
    };
  });
}
