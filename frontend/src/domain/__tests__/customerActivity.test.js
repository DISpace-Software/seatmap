import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCustomerProfiles } from "../../admin/api/customerProfiles.js";
import { normalizeReservation } from "../../admin/api/reservationMappers.js";
import { selectCustomerPeriod, customerSummary, sofiaDate, newGuestAlerts } from "../customers/customerActivity.js";
import { searchCustomers } from "../customers/customerDirectory.js";

const today = "2026-12-19";
const profiles = normalizeCustomerProfiles([
  { Id: 2, GuestName: "Anna", CrmRevision: 0, Visits: 1, NoShows: 1, Phone: "+359 888 000 111",
    Reservations: [
      { Id: 1, ReservedDate: "2026-12-13", Outcome: "visit", IsArrived: true, CreatedByAdmin: true },
      { Id: 2, ReservedDate: "2026-12-12", Outcome: "noShow", IsNoShow: true, CreatedByAdmin: true },
      { Id: 3, ReservedDate: "2026-12-20", Outcome: "upcoming", CreatedByAdmin: false },
    ] },
  { id: 3, phone: "+359 888 000 111", email: "shared@example.test", crmRevision: 2,
    reservations: [
      { id: 4, reservedDate: today, outcome: "adminCancelled", createdByAdmin: false },
      { id: 5, reservedDate: today, outcome: "guestCancelled", createdByAdmin: false },
      { id: 6, reservedDate: today, outcome: "deleted", isDeleted: true },
      { id: 7, reservedDate: today, status: "Cancelled" },
    ] },
  { id: 4, email: "shared@example.test", firstReservationAtUtc: "2026-12-18T22:30:00", crmRevision: 0 },
], []);

test("directory keeps distinct IDs, including contacts with no visits, even with shared contacts", () => {
  assert.deepEqual(profiles.map(c => c.profileId), [2,3,4]);
  assert.ok(profiles.every(c => c.hasCrm));
  assert.equal(profiles[0].reservations.at(-1).isNoShow, true);
  assert.equal(profiles[1].reservations.at(-1).outcome, "unknown");
  assert.equal(profiles[2].firstReservation, today);
  assert.equal(sofiaDate("2026-06-11T21:15:00Z"), "2026-06-12");
  assert.equal(sofiaDate("invalid"), "");
  assert.equal(searchCustomers(profiles, "0888000111").length, 2);
  assert.equal(searchCustomers([{ phone: "0888000111" }], "00359 888 000111").length, 1);
});

test("period boundaries include seven Sofia dates, not tomorrow or the eighth day", () => {
  const week = selectCustomerPeriod(profiles, "customers", "week", today);
  assert.deepEqual(week.map(c => c.periodCount), [1,0,0]);
  assert.deepEqual(week[0].periodReservations.map(r => r.id), [1]);
  assert.deepEqual(customerSummary(week), {
    visits: 1, noShow: 0, guestCancelled: 1, adminCancelled: 1, deleted: 1, added: 1, attendanceRate: 100,
  });
  assert.equal(customerSummary(selectCustomerPeriod(profiles, "customers", "today", today)).attendanceRate, null);
  assert.equal(customerSummary(selectCustomerPeriod(profiles, "customers", "all", today)).attendanceRate, 50);
  assert.deepEqual(selectCustomerPeriod(profiles, "website", "week", today).map(c => c.profileId), [3]);
});

test("new booking alert requires a new active online booking with server-provided risk flag", () => {
  const base = { ReservedDate: today, Status: "Approved", FrequentNoShow: true, CreatedByAdmin: false, RecentNoShows: 3, IsVip: true };
  const rows = [{}, { CreatedByAdmin: true }, { IsWalkIn: true }, { Status: "Cancelled" }, { FrequentNoShow: false },
    { ReservedDate: "2026-12-18" }, { IsHallBlock: true }, { IsArrived: true }, { Status: "Pending" }]
    .map((values, id) => normalizeReservation({ Id: id, ...base, ...values }));
  assert.equal(rows[0].recentNoShows, 3);
  assert.equal(rows[0].isVip, true);
  assert.deepEqual(newGuestAlerts(null, rows, today), []);
  assert.deepEqual(newGuestAlerts(new Set([0]), rows, today), [8]);
});

test("added date is independent of future visits and manual profile origin", () => {
  const people = normalizeCustomerProfiles([{ id: 8, addedAtUtc: today + 'T09:00:00Z', isManualProfile: false,
    firstReservationAtUtc: '2026-12-21T11:00:00Z',
    reservations: [{ id: 1, reservedDate: "2026-12-21", outcome: "upcoming", bookingOrigin: "waitlist" }] }], []);
  const current = selectCustomerPeriod(people, 'customers', 'today', today);
  assert.equal(customerSummary(current).added, 1);
  assert.equal(current[0].periodCount, 0);
  assert.equal(customerSummary(selectCustomerPeriod(people, 'customers', 'today', '2026-12-21')).added, 0);
  assert.equal(selectCustomerPeriod(people, 'website', 'all', today).length, 0);
});

test("blacklist matches Bulgarian contact formats without suffix collisions", () => {
  const list = normalizeCustomerProfiles([{ phone: '+359 888 000 111' }, { phone: '00359888000111' },
    { phone: '+40888000111' }, { email: 'GUEST@example.test' }, { phone: '' }],
    [{ phone: '0888000111' }, { email: 'guest@example.test' }]);
  assert.deepEqual(list.map(row => row.sharedContact), [true, true, false, false, false]);
  assert.deepEqual(list.map(row => row.isBlacklisted), [true, true, false, true, false]);
});
