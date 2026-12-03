# EKIPO time off — local implementation

## Workflow

Employees request paid leave, unpaid leave or sickness from their calendar. The default annual company allowance is 20 paid / 60 unpaid days per person. These are configurable business values, not a determination of statutory entitlements. Only an owner or developer can change policies, approve, reject or cancel approved requests. Ordinary managers and chefs cannot approve absence or read medical documents.

Pending requests do not reserve or deduct allowance. Approval checks the remaining balance under the transaction lock. Repeating approval cannot double-charge. The employee can withdraw a pending request; rejection/cancellation by the owner requires a reason. Cancellation restores the allowance without deleting the decision history. Sick leave has a separate calendar-day count and never consumes paid/unpaid allowance.

Each policy specifies working weekdays and excluded holiday dates. Paid/unpaid requests snapshot chargeable dates at submission; later edits to a policy do not rewrite existing requests. Requests must stay within one calendar year: December–January periods need two requests. No automatic carryover, accrual, half-days, sick-pay calculation or leave-pay calculation is implemented. Payroll remains based on recorded work; absence must not be presented as automatically calculated statutory pay.

Overlapping pending/approved requests are rejected. Published shifts must be explicitly reassigned/removed before approval. Approved absences prevent new shift assignments; the web schedule suggestion excludes them. Owners can remove a conflicting server shift with a reason; this does not automatically arrange replacement staffing.

## Boundaries

- Web: local preview in the existing workspace, with per-role simulated workflows. It is not authenticated production access. Medical sample files remain only in tab memory and disappear on reload; use synthetic documents only.
- Flutter: isolated in-memory preview or authenticated API depending on the existing app configuration. No fallback to demo data on API failure. New endpoints must be deployed before connected mode can use this feature.
- API: current tenant identity is resolved independently of client inputs. Leave data and documents live in the dedicated EKIPO database, never in the restaurant reservation database. Existing versioned JSON aggregate and audit tables are reused; no new SQL schema migration is required.

## Medical documents

PDF/PNG/JPEG, maximum 5 MiB. Signature validation is a format check, not malware scanning. Upload is limited to the requesting employee while sickness is pending. Fetch is available only to that employee and owner/developer. Private/no-store responses, no medical text or original filenames in audit logs. At most 100 certificate objects per tenant; certificates are stored as bounded database objects in this first implementation.

The native viewer uses private temporary files, removes previous exports and schedules deletion after five minutes. OS viewers can retain copies; interrupted app processes can leave a temporary export until a later view or OS cache cleanup. Production medical-document retention, consent/access review, encryption/backups, scanning and deletion/export policies must be finalized before collecting real certificates. This implementation is not a compliance certification.

## API

- `GET /api/ekipo/leave?year=YYYY`: personal policy, balances, requests; owner additionally receives team requests, active staff balances and conflicting shifts.
- `POST /api/ekipo/leave`: kind, from, until; actor is server-selected.
- `POST /api/ekipo/leave/{id}/decision`: approve/reject/cancel/withdraw, optional/required reason by transition.
- `PUT /api/ekipo/leave/policy/{userId}/{year}`: paid, unpaid, workdays (Sunday=0), holidays.
- `POST /api/ekipo/leave/{id}/document`: multipart file.
- `GET /api/ekipo/leave/{id}/document`: authorized download.
- `POST /api/ekipo/shifts/{id}/remove`: owner-only explicit removal with reason.

Commands use existing idempotency receipts, tenant lock and transactional audit. No automatic production rollout or real employee data changes are part of this local feature work.

## Verification (2026-12-03)

- Web: 63 domain/application tests; production Vite build; headless Chrome desktop and 390px viewport, no horizontal overflow or runtime errors. Browser scenario: five-day request → owner approval → remaining paid balance 20→15; owner policy controls present.
- API: 70 checks on isolated local PostgreSQL 18, including concurrent clock-in baseline, privacy, leave quotas, duplicate approval, cancellation, certificate requirement and shift conflicts. The pre-existing SQLite runner reaches PostgreSQL-only identity bootstrap SQL in its login checks; use the documented disposable PostgreSQL mode for the complete suite.
- Flutter: 28 tests including leave rules and narrow/large-text layouts at 320/430/768px; analyzer; release iOS build with signing disabled. This artifact was not installed on a physical device or published.
