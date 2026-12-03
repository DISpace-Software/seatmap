# EKIPO server verification

Run `dotnet run --project backend/SeatMap.EkipoChecks` with .NET 8 or later.
The default uses separate isolated SQLite in-memory databases for restaurant identity and EKIPO storage. To check PostgreSQL transaction locking, set `EKIPO_CHECKS_POSTGRES` to a **new disposable database** connection string before running. The check runner creates identity schema, migrates a second database suffixed `_workspace`, and inserts test users; it must never point to a production database. PostgreSQL adds the parallel clock-in check.

## API boundary

All `/api/ekipo/*` routes require a live session from `POST /api/admin/login` and the restaurant's `X-Tenant-Id`. Users must already exist in that restaurant database. Tenant configuration validation requires dedicated databases and checks connection targets. There is no public employee registration, implicit cross-restaurant membership or demo-account fallback. Existing role provisioning remains in the admin API.

`GET /workspace` reads current shared tasks and the latest 500 messages, plus the authenticated person's shifts, completed time sessions, active clock and payroll estimate. Commands return the same snapshot. A client must never upload a replacement workspace. Use `X-Idempotency-Key` on every mutation and reuse it when retrying the same request after transport failure. The server stores the last 500 successful command receipts per employee; this is a bounded retry window, not a permanent event ledger. Reusing a retained key with a different payload yields 409.

- `POST /tasks`: title, department, priority, due.
- `PATCH /tasks/{id}`: status.
- `POST /messages`: text, optional taskId; an attachment-only task reference is permitted.
- `DELETE /messages/{id}`: author only; also deletes associated voice bytes.
- `POST /voice`: multipart file and integer durationSeconds. MP4/WebM/Ogg containers, maximum 2 MiB and declared duration 1–60 seconds. Container magic is checked; this is not transcoding, malware scanning or server-side duration measurement.
- `GET /voice/{messageId}`: private audio bytes, available only while its message exists in this restaurant.
- `POST /time/start`, `POST /time/stop`: server clock timestamps and atomic duplicate/overlap protection.
- `POST /shifts`: userId, date, start/end HH:mm, department. Owner/developer/administrator only. Same-day non-overlapping shifts supported; overnight shifts are not yet supported.
- `PUT /rates/{userId}`: hourlyRate, currency (EUR). Owner/developer only.
- `GET /payroll?month=YYYY-MM`: owner/developer-only team estimates.
- `POST /logout`: revokes the exact bearer session.

## Payroll semantics

The rate is captured at clock-in so later rate edits never silently rewrite historical pay. Unconfigured rates remain unknown, not zero; responses flag unrated sessions. Only completed sessions contribute to estimated gross pay. Sessions crossing a month boundary are clipped to that month in Europe/Sofia. Amounts are rounded once at aggregation, to two decimal places. This is an operational estimate, not legal payroll: tax, overtime, breaks, approvals, corrections, statutory deductions and payments are not implemented.

## Persistence and rollout

The initial version persists a versioned JSON aggregate in dedicated `EkipoDocuments`, and each voice attachment as a separate row in the same dedicated EKIPO database. `EkipoAuditEntries` holds compensation evidence. A separate EKIPO migration is required; see [deployment](../SeatMap.Api/Services/Ekipo/DEPLOYMENT.md). PostgreSQL transaction advisory locking serializes command read/modify/write across API replicas. EKIPO requires its own independent database backup policy; reservation backups do not contain this data. This intentionally small rollout implementation is not a replacement for normalized task/message/time tables and object storage at scale. There is no live push stream: clients refresh snapshots. Production rollout, backup restore verification, media retention, quotas, audit history, invitation onboarding, push credentials and device acceptance remain separate release requirements.

Clock-in, clock-out, shift creation and wage-rate changes append actor/time/before/after audit rows atomically in the dedicated EkipoAuditEntries table. These audit records are not included in employee snapshots. Voice uploads are limited to five clips per minute per author and 50 retained clips per restaurant (at most100MiB raw media). There is no automatic retention purge. The 60-second length is client-declared; server-side duration probing remains a release requirement. Employee removal deactivates the identity and revokes sessions rather than hard-deleting its ID.
