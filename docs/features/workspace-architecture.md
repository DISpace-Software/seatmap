# SeatMap Workspace architecture

Status: local browser demo, December 2026. This document describes implemented boundaries, not a claim that the prototype is production-ready.

## Decision: modular monolith

Keep one application and one transaction boundary. Separate rules by business capability rather than introduce microservices, event buses or class hierarchies without an operational need. Commands are the write API; React renders state and submits intent. Plain functions suit this JavaScript application; dependency injection uses small explicit ports.

```mermaid
flowchart TD
  UI[React screens] --> Service[Application service]
  Service --> Execute[Command transaction]
  Execute --> Domain[Domain command modules]
  Service --> Port[Repository port]
  Adapter[Local storage adapter] --> Port
  Root[Runtime composition root] --> Service
  Root --> Adapter
  UI --> Presentation[Translations and formatters]
```

Dependencies in domain/application point inward. The diagram's adapter-to-port arrow represents implementation of the contract, not a runtime call. `runtime.js` chooses storage, clock and ID source; `application/` does not import it.

## Code map

| Location | Responsibility |
| --- | --- |
| `App.jsx`, `components/` | Navigation, forms, UI state, rendering and command submission |
| `runtime.js` | Browser composition root |
| `application/workspaceService.js` | Load/reset/export and execute → persist → return lifecycle |
| `application/execute.js` | Explicit command registry, cloned working state, revision and audit boundary |
| `domain/commands/tasks.js` | Task ownership, workflow, checklists and shift templates |
| `domain/commands/purchasing.js` | Requests, approval, ordering, receipt and linked stock movements |
| `domain/commands/finance.js` | Invoice reconciliation and payment records |
| `domain/commands/inventory.js` | Stock write-offs and movement journal |
| `domain/commands/documents.js` | Versions and acknowledgements |
| `domain/commands/operations.js` | Handovers, equipment issues and event preparation |
| `domain/commands/scheduling.js` | Department/week publication and availability |
| `domain/schedule.js` | Scheduling constraints and deterministic planning heuristic |
| `domain/timekeeping.js` | Actual time, breaks, corrections, approval and effective-rate calculations |
| `domain/shared/` | Small shared validations and demo actor policies |
| `infrastructure/localStorageRepository.js` | Snapshot validation, persistence and stale-write detection |
| `i18n/` | Labels, currency/time formatting, audit presentation and fixture translation |
| `data/seed.js` | Fictional demo fixtures, not a repository or production master data |

These are business modules inside a shared snapshot, not fully isolated DDD bounded contexts. Procurement receiving deliberately updates inventory atomically; event/equipment workflows create linked tasks. Separate databases would currently make those workflows harder without demonstrated benefit.

## Write lifecycle and invariants

1. React submits a named command and payload with the simulated actor.
2. The application rejects unknown commands and clones the snapshot.
3. The selected domain handler checks rules and changes only the working copy. A single injected timestamp is used for nested records and the audit. IDs are injectable.
4. A successful command advances the revision and appends an audit record.
5. The repository checks snapshot shape and the expected revision, then persists.
6. Only a successful save returns a new snapshot to React. Validation/quota failures never mutate the caller's state.

Statuses are machine values. Task validation uses an explicit enum, so inherited property names such as `constructor` are not valid stages. Currency formatting does not belong to domain calculation. New stage/payment audit records preserve typed facts and render in the current language; legacy string records remain readable without destructive migration.

The scheduling assistant generates stable draft IDs from employee/date/time. Published production shift IDs should be assigned by the server when accepting a draft. The algorithm is deterministic and constraint-aware, not an optimal scheduling solver.

## Repository contract

The synchronous local port exposes `load(tenant)`, `save(next, expectedRevision)`, `reset(tenant)` and `readRaw(tenant)`. `save` must fail rather than report success for a stale snapshot. A fake port can test failure paths without browser globals.

`localStorage` is not a transactional database: sequential revision checks catch stale writes, including a write after reset, but cannot provide atomic compare-and-swap between simultaneous tabs. The synchronous API is intentional for the demo. A network-backed version will require an asynchronous command/result API, pending states, idempotency keys and transactional server enforcement; it is not a drop-in URL change.

## Production gaps identified by the audit

- Roles and employee identity remain simulated. Browser data includes all roles' records. Salaries require authenticated, server-enforced access controls before real data is used.
- Some demo ownership links use employee names and department labels; migrate them to stable IDs before adding real employee management. Do not silently rewrite existing fixtures during an architectural refactor.
- Domain validation still returns legacy Russian message keys in several modules. Presentation translates them. Introduce stable error codes and structured audit events incrementally when defining the server API.
- The snapshot is a local unit of work, not an independently persisted aggregate model. Server design must define aggregate/version boundaries and enforce cross-module transactions explicitly.
- Monetary values currently use rounded EUR decimals except timekeeping's integer cents. A production financial ledger needs a uniform minor-unit money type and currency policy, with migration tests.
- Browser clocks, local files and local exports are demo mechanisms. Production requires server timestamps, object storage, audit retention, backup/recovery and schema migration policies.
- Large screen components still contain presentation forms. Extract them along feature boundaries when changing the respective workflow; moving JSX alone does not establish a domain boundary.

## Verification and maintenance

`npm run test:workspace` includes dependency-boundary guards, deterministic replay, domain rollback, repository failure/stale-write handling, typed audit localization and application-to-repository integration, alongside the existing scheduling, timekeeping, inventory, purchasing and translation tests. Domain/application may not import React, translations, storage adapters or browser APIs. The guard intentionally checks the core layers; it is not a substitute for review or a whole-platform dependency graph.

For a new command: implement its rules in the owning module, register the exact command name, add failure/atomicity tests, then connect a form. For a new storage system: implement the application contract deliberately, keeping storage access outside domain modules. No production deployment or guest-app changes are part of this refactor.

## Briganta identity and membership (local preview)

Briganta is the provisional employee operations brand; SeatMap remains the reservation ecosystem. Brand/trademark clearance is not complete. Existing storage keys and repository paths deliberately remain compatible.

The workspace now receives an immutable demo membership (tenant, person ID, role). Restaurant and role selectors are removed from its normal shell. A separate entry screen demonstrates an invitation with read-only assigned restaurant/person/role. Only fixture IDs are restored from session storage; malformed IDs return to entry. Signing out clears that tab's preview session. Demo profiles are explicitly fictional and never authenticate a real employee.

Production contract, **not implemented by this local preview**:
1. Owner creates an organization and restaurant through a separate business onboarding flow. Managers cannot grant ownership.
2. Authorized manager invites a person to an existing restaurant, specifying verified contact, role and department scope. Server stores a hashed random token with expiry, issuer and pending/revoked/accepted status.
3. Employee opens invitation and verifies the invited email/phone (or signs into the matching account). Server atomically consumes the token and creates membership; repeat acceptance by the same person is idempotent. Wrong identity, expired or revoked invitations cannot join.
4. Authentication identifies the person; server membership determines tenant and permissions on every request. Never accept role or tenant authorization from client storage, URL or form fields.
5. A single membership enters directly. Multiple legitimate employments use a separate account workspace screen, limited to verified memberships, rather than a public restaurant catalog. Revoking employment invalidates access/sessions and retains required audit records.
6. Invitations need resend/revoke/expiry UI, rate limits, delivery integration and audit. No real invitations, passwords, emails, auth API or production permissions are created in this preview.

The separate demo scenario disclosure is for reviewing employee, chef, manager and owner interfaces across fixture restaurants. It must not ship as production authentication. Actor names remain compatibility fields for legacy task ownership; the membership now also passes personId for future ID migration.
