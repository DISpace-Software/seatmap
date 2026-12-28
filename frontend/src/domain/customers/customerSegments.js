// The server owns regular status, VIP and the rolling no-show threshold.
// Only event filters follow the operator's selected history period.
function unknownCancellation(row) {
  return row.outcome === 'unknown' && row.status === 'Cancelled';
}

const predicates = {
  all: () => true,
  sharedContact: customer => customer.sharedContact === true,
  vip: (customer) => customer.isVip === true,
  regular: (customer) => customer.isRegularCustomer === true,
  upcomingGuests: customer => customer.reservations?.some(row => row.outcome === "upcoming"),
  frequentNoShow: (customer) => customer.frequentNoShow === true,
  noShows: (customer, period) => period === 'all'
    ? customer.noShows > 0
    : customer.periodReservations?.some((row) => row.outcome === 'noShow'),
  cancellations: (customer, period) => period === 'all'
    ? customer.guestCancellations > 0 || customer.adminCancellations > 0 || customer.reservations?.some(unknownCancellation)
    : customer.periodReservations?.some((row) => row.outcome === 'guestCancelled' || row.outcome === 'adminCancelled' || unknownCancellation(row)),
  deleted: (customer, period) => period === 'all'
    ? customer.deletedCount > 0
    : customer.periodReservations?.some((row) => row.outcome === 'deleted'),
};

export const customerSegments = Object.freeze(Object.keys(predicates));

export function filterCustomerSegment(customers, segment, period = 'all') {
  if (segment === 'all' || !Object.hasOwn(predicates, segment)) return customers;
  return customers.filter((customer) => predicates[segment](customer, period));
}

export function customerSegmentCounts(customers, period = 'all') {
  const counts = { all: customers.length };
  for (const segment of customerSegments.slice(1)) {
    counts[segment] = 0;
    for (const customer of customers) {
      if (predicates[segment](customer, period)) counts[segment]++;
    }
  }
  return counts;
}
