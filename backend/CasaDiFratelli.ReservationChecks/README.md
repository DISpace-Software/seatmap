# Reservation lifecycle checks

Run `dotnet run --project backend/CasaDiFratelli.ReservationChecks` with .NET 8.
Uses an isolated in-memory SQLite database. Checks trash listing (including cancelled walk-ins), restoring statuses and table assignments, conflict rejection, permanent deletion, archiving linked orders while preserving their amounts and items, unrelated records and role restrictions. No production connections or emails.

`BookingServiceChecks.cs` also exercises shared creation and email confirmation,
CRM rollback, clock-based limits and notification failures. Real HTTP calls run
both legacy and v1 action bodies against two isolated SQLite databases, checking
response compatibility, tenant isolation and forged administrator fields.
Email templates use a local capture handler. No external email/push is sent.
These checks do not establish concurrent booking safety on PostgreSQL.

## Staff list refresh

The default checks include legacy arrays, kitchen and bar item filters, waiter
ownership and the opt-in refresh protocol on SQLite. To also exercise PostgreSQL
write hints, set `SHIFT_TEST_POSTGRES` to a fresh local database on loopback or a Unix socket named
`seatmap_shift_checks_...` on a writable instance with `track_counts=on`.
The check creates its schema and synthetic rows. Discard that disposable
database afterwards. It does not truncate or drop existing tables.

Old clients receive unchanged arrays from the two existing staff GET routes.
The shared admin opts in via `X-SeatMap-Live-Revision: snapshot` and receives
`{role, revision, items}`. It can supply the opaque revision on a timer tick.
An equal marker returns only `{role, revision, unchanged: true}`. Authorization,
tier enforcement and tenant selection still run on every request. Role changes
force a new login. No customer data or revision is persisted by this protocol.

The marker uses [PostgreSQL cumulative statistics](https://www.postgresql.org/docs/current/monitoring-stats.html)
for the tables projected by each list. It can lag a commit or reset. It is
never used for write decisions, concurrency checks or booking availability.
Manual loads, returning to a visible live tab and the first tick at or after
30 seconds from the previous full snapshot bypass the hint. The existing
pauses for editing and hidden tabs still apply. Delayed responses, network
errors and paused refresh may delay that interval. Old servers, SQLite,
standbys and missing counters fall back to complete responses. No migration
or extra grants are required.

The optimization avoids historical reads and payloads on quiet ticks. It does
not reduce the HTTP polling cadence, paginate reports or bound snapshot size
during sustained activity. Measure full response sizes and query time before
moving historical reporting to a separate endpoint.

## Reservation origin and table changes

Staff reservation arrays and revision snapshots include `bookingOrigin`.
`staff` covers staff-created entries, walk-ins, blocks and historical staff
attribution. `waitlist` identifies an accepted system offer by its linked
reservation. `guest` is the public booking path under the stored
`createdByAdmin` convention. The database does not record whether the
guest used the website or Flutter, or which client made a later change.
The field describes the original booking, not proof that the current
tables have never been changed. The unchanged revision reply stays compact.

Both `PATCH /api/reservations/{id}/tables` and `PATCH /api/reservations/{id}`
accept an optional `expectedTableIds` array with the assignment displayed to
the operator. The API compares table sets while holding the restaurant
write lock. Casing, surrounding spaces, order and duplicates do not matter.
Different scripts remain distinct. A mismatch returns HTTP 409 with
`code: "RESERVATION_TABLES_CHANGED"`, `message` and the current `tableIds`.
Reload the booking and ask the operator to confirm the new move. Older
clients omitting this field or passing null keep their previous behavior.
This check covers table assignments only. It is not a full row version.

The SQLite checks cover legacy attribution, waitlist bookings, Cyrillic
table identifiers, both update routes and legacy clients. The optional
`SHIFT_TEST_POSTGRES` run also races an edit against a move from a second
terminal and verifies the winner's guest details, table, bill and audit.
