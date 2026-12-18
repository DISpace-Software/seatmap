import { getValue } from "./wireValue.js";
import { normalizeCustomerHistoryReservation } from "./reservationMappers.js";
import { sofiaDate } from "../../domain/customers/customerActivity.js";

function contactKeys(row) {
  return ["phone", "email"].map(key => String(getValue(row, key) || "").trim().toLowerCase()).filter(Boolean);
}

// The server owns identity attribution, including deleted bookings. Never merge
// different profiles in the browser just because they share a contact.
export function normalizeCustomerProfiles(profiles, blacklist) {
  const blocked = new Set(blacklist.flatMap(contactKeys));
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
      isManualProfile: !count && !reservations.length,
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
