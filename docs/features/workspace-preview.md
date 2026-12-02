# SeatMap Workspace — local review version

## Run and inspect

This version is an interactive product prototype, not a production operations system.
It is isolated from the guest app and existing restaurant administration.

```sh
cd frontend
npm ci # Node 22, only needed on a fresh checkout
npm run dev:workspace
```

Open http://127.0.0.1:5180. The dev server binds only to loopback. No authentication
or environment secrets are required. No production API requests are made.

```sh
npm run test:workspace
npm run build:workspace
```

The build is written to `frontend/dist-workspace`, independently from all restaurant
builds. Do not deploy this demo as an authenticated staff application.

## Review walkthrough

1. Open Today and inspect tasks, shift handover, team and activity.
2. In Tasks, create a task, assign an owner, complete its checklist, send it for
   review and confirm completion as manager. Edit owner/deadline in the drawer.
3. In Purchasing, open PO-1042 and receive only part of the products, with a reason.
   Check the actual quantity in Stock. Receive the remainder; a repeated completed
   receipt must be rejected.
4. Add an invoice to that order. Approve it, record a partial payment and then the
   balance. Overpayments, duplicate supplier invoice numbers and unapproved payments
   are rejected. **No money is sent.**
5. Create a purchase request from a low stock product; approve and mark ordered.
   **No supplier messages are sent.**
6. Add a document (text or PDF/PNG/JPEG up to 1 MiB), acknowledge it, then create a
   new version. Old content remains in history, acknowledgements reset.
7. Use Team to edit the demo shift or acknowledge a handover; report an equipment
   problem; generate the three preparation tasks for the demo event.
8. Switch to employee mode: Martin sees his own tasks and limited navigation.
   This is a UI simulation, not a security boundary.
9. Switch restaurant: each restaurant has separate browser data. Reload the page:
   recorded operations remain. Use Data and capabilities for JSON export/reset.

## Code boundaries

- `src/apps/workspace/App.jsx`: local shell, navigation, demo identity and drawers.
- `components/`: presentation and command forms, grouped by workflow.
- `application/execute.js` and `domain/commands/`: command transaction and business modules; validate transitions, task ownership,
  receipt quantities, invoice reconciliation and payments. Copies state first, so
  an invalid multi-line receipt cannot partially mutate inventory.
- `data/seed.js`: fictional fixtures; dates relative to local day on first creation.
- `infrastructure/localStorageRepository.js`: browser-only persistence, namespaced by tenant. Saves before
  rendering success, rejects stale revision writes and surfaces quota errors.
- `tests/`: business invariants and tenant persistence checks.

The local repository is intentionally replaceable. It is not a shared database,
file vault, security mechanism, or accounting integration. Files consume browser
storage and are included in demo JSON exports. Use fictional material only.

## Implemented boundaries and deliberate limits

Tasks: five fixed stages, checklist, comments, assignment/deadline editing, review,
manual opening/closing template creation (one per template/date), activity history.
Procurement: requests, approval, ordered state, multiple partial receipts, delivery
cost, actual stock movements. Demo has one invoice per order; multiple invoices,
returns, credit notes, currencies and unit conversions are not implemented.
Finance: invoice review, explicit reason for receipt/amount mismatch, partial
payments and remaining balance. No bank connectivity, tax accounting or payment execution.
Documents: local uploads, text, versions and acknowledgement, not electronic signatures.
Operations: simple shift text, handover, linked repair tasks, event preparation tasks.
Reports: actual counts from demo records; no forecast or invented sales metrics.

## Production integration plan

Keep Workspace a bounded module in the shared staff application. Replace demo
identity with the existing server-verified session and explicit tenant context.
Expose application commands through authenticated API endpoints with per-module
permissions. Never trust the tenant or role supplied by the browser.

Persist receipt + stock movement + audit atomically; use idempotency keys and row
versions on commands. Keep order, receipt, supplier invoice and payment distinct
entities. Represent amounts as decimal/minor units with currency, not JS floats.
Integrate with the existing inventory source of truth instead of duplicating stock.

Use private object storage with server-authorized short-lived file URLs, upload
validation and scanning. Use durable scheduling/outbox for recurring tasks and
notifications. Implement review limits and separate payment approval permissions.
Bank connections, supplier messages and financial movements need explicit execution
flows, reconciliation and independently tested audit trails.

Next scope: multi-invoice orders, returns, batches/expiry, stock transfers, custom
boards, permissions by department, document access classes, automatic recurrence,
notifications, supplier editing/import, booking links, POS/bank connectors and OCR.
No claim is made that these future capabilities are present in this preview.

## Verification

- 15 initial automated tests passed for receipts, invoice/payment invariants, staff
  restrictions, task checklists, template/event deduplication, versions, repair links,
  tenant separation and stale persistence writes.
- Production bundle built successfully.
- Browser inspected Today and Purchasing; full receipt and linked invoice creation
  completed successfully. Reload/hot refresh retained the recorded operations.
- Payment logic is covered by automated tests; bank delivery is outside this version.

### Task board interaction update

Tasks can be dragged between stages with a mouse. Each card also provides a native stage selector usable with touch or a keyboard. Both routes use `task.stage`; local persistence must succeed before the new stage is rendered. Blocking requests a reason, review/completion require the checklist, and only the demo manager may complete a task. Dropping into the same stage is a no-op. Horizontal board scrolling is assisted near its edges. This implementation changes stage, not rank within a column.

On an initial phone-width visit the task list is selected. Board view remains available. Mobile navigation uses a section selector; forms become single-column and task details occupy the full viewport. These are responsive web changes, not changes to the Flutter guest app.

Verification: 17 domain/repository tests pass, Vite build and ESLint pass. Desktop board rendering inspected in Chrome. The actual pointer-drag check was interrupted by the computer tool reporting `noWindowsAvailable`; physical phone/tablet testing remains outstanding. Do not equate unit tests with device acceptance testing.

### Weekly scheduling

The Graph/График section supports manual shifts, a deterministic scheduling assistant, draft review and explicit publication. Managers plan each department; the demo chef can publish only kitchen shifts. Employees see their own published calendar and may mark days unavailable unless a published shift already exists. Availability records do not collect private absence reasons.

The assistant fills selected days/time ranges with employees of the department, prioritizing lower weekly hours. It preserves current assignments, checks unavailability, overlapping shifts, minimum rest including adjacent weeks, and a weekly hours cap. It explicitly returns staffing shortages. It is a greedy heuristic, not a mathematically optimal solver. Publication validates the entire department/week atomically and preserves other departments and weeks. Constraints are demo configuration, not legal compliance checks. Shifts are same-day, at most 12 hours; overnight shifts, breaks/payroll, leave approval, swapping, individual contract limits and notifications are not implemented. Dates/times are restaurant civil dates; holiday/DST elapsed payroll calculation is outside scope.

Drafts remain in memory until published; leaving the page/week/department or reloading prompts about unsaved changes. Published shifts persist in the existing tenant-local repository. There is still no server authentication or multi-device distribution: roles are simulations and publication is local only.

Validation: 25 unit tests pass including 8 scheduling cases. Chrome UI walkthrough generated 5 shifts, displayed a 24/16-hour distribution and successfully published the demo week. Mobile CSS provides a day-by-day agenda, but physical phone/tablet testing remains outstanding.

### Mobile navigation and calendar refinement

The calendar toolbar now uses a unified previous/range/next control, a date disclosure and department tabs. At phone widths, a seven-day strip selects a single day's agenda; dots indicate days with shifts. Bottom navigation exposes Today, Tasks, Schedule and More, with remaining sections in the existing accessible dialog. Safe-area padding keeps content and notifications above navigation. Build and ESLint pass; these latest responsive visual changes still require real-device acceptance testing.

### Timekeeping and preliminary earnings

“Часы и начисления” records the current demo user's start, unpaid breaks, resume and stop. An open shift is unique per employee. Finished entries await review; owner approval snapshots civil-day segments, effective hourly rates and rounded EUR cents. Unscheduled work, clock deviations over 15 minutes or more than 16 worked hours require a review reason. Rates are effective-dated; adding a later rate does not rewrite approved earnings. Corrections retain original values/history, require a reason and invalidate approval. Month totals split actual time and breaks at Europe/Sofia month boundaries. No automatic clock-out or automatic payment occurs.

The owner role is a UI/demo permission model only, NOT authorization: all local records are in the same browser storage/export. Production must provide authenticated employee identity, server timestamps, protected salary APIs, audit storage, payroll-period locking and explicit permissions. The demo uses browser time. Do not enter real payroll/personnel data. Taxes, net pay, overtime multipliers, paid leave, bonuses, actual payouts, lawful rounding rules and collective/individual contract rules are not implemented. Rates can change within a month; approved totals retain the original rate snapshots. Clock transitions and local date parsing are tested including Sofia DST and month splits.

Calendar now has month/week/day modes. Month uses a full date grid; managers' desktop week uses employee rows; phone day selection retains its compact agenda. Browser verified start → break → finish and pending-review status. Automated checks total 31 tests; owner calculation/approval tested in domain tests, not yet as a complete browser walkthrough. Physical device verification remains outstanding.

### Bulgarian, English and Russian interface

Workspace defaults to Bulgarian, irrespective of the browser language. The header language selector offers BG / EN / RU. Its selection is stored separately from tenant records under `seatmap-workspace-language`; switching language rerenders the current screen without remounting it or discarding a schedule draft. `document.lang`, display dates, EUR amounts and timekeeping decimals follow the selection. Native date/month input chrome follows the browser/OS locale.

`i18n/catalog.js` contains explicit Bulgarian and English translations keyed by the existing Russian system messages. `i18n/messages.js` resolves presentation messages and legacy activity templates. Form option values, department IDs and commands remain unchanged. Preserve this distinction when adding fields: translate the label, never the persisted value. Domain errors retain stable source messages and are translated where displayed. Interpolation values are rendered as ordinary React text, not HTML.

`i18n/demoText.js` translates only untouched known demo fixtures and built-in checklist items. Employee names, user-created tasks/comments/documents and edited fixture content stay verbatim. Existing records require no migration. Browser storage failures fall back to Bulgarian and language selection remains usable for the current session.

Verification: default Bulgarian and live English switching inspected in Chrome, including timekeeping; Bulgarian also observed for Cofein. Automated checks cover complete BG/EN catalogs and placeholder parity, defaults and blocked storage, persistence, locale formatting, legacy activity and preservation of user content. Full device acceptance testing remains outstanding. This change is local to Workspace; it does not deploy or modify the guest mobile app.

### Architecture refactor

See [Workspace architecture](workspace-architecture.md) for implemented module boundaries, command/repository contracts, audit findings, limitations and the production migration path.
