# Dedicated EKIPO API and databases on Render

The API can run as a separate Render Web Service using the existing backend Dockerfile, with `EkipoOnly=true`. This mode exposes `/api/ekipo/*`, `/api/admin/login`, `/api/admin/me`, `/api/admin/context` and `/health` only. It registers no restaurant email, waitlist, marketing or backup background jobs and does not migrate or seed restaurant databases at startup. Existing restaurant APIs remain unchanged.

Each active restaurant has **two separate database connections**:

1. Existing restaurant database: user identity, password/session revocation and tenant roles. This API reuses existing restaurant employee accounts, writes login sessions, and reads active employee identity. It does not duplicate passwords into EKIPO.
2. Dedicated EKIPO database for that restaurant: tasks, messages, voice media, schedules, worked time, pay-rate history and compensation audit. Its tables are `EkipoDocuments`, `EkipoAuditEntries` and its own EF migration history. No reservation data lives here.

This implementation deliberately does not support a single shared EKIPO database for multiple tenants: startup rejects repeated storage targets. Separate credentials and backup/restore policies must be configured for each Render database. Keep both services and databases in the same region and use Render internal connection URLs.

## Required service configuration

- Root Directory: `backend`
- Dockerfile Path: `Dockerfile` relative to the backend root (confirm Render's path UI)
- `EkipoOnly=true`
- `Tenancy__MigrateOnStartup=false`
- `Platform__Enabled=false`
- `Tenancy__RequireKnownTenant=true`
- `ASPNETCORE_URLS=http://0.0.0.0:10000` (already set by Dockerfile)
- Health Check Path: `/health`
- Explicit full `Tenancy__Tenants__0__...` configuration for restaurant identity, including its `ConnectionStringKey`, domain and allowed frontend origins. Repeat for each restaurant. Do not invent tenant IDs; use the existing IDs.
- `ConnectionStrings__<restaurant ConnectionStringKey>`: existing restaurant internal PostgreSQL URL/connection string. Each restaurant's auth database remains separate.
- `EKIPO_DATABASE_CASA_DI_FRATELLI`: new EKIPO PostgreSQL URL for tenant `casa-di-fratelli`.
- `EKIPO_DATABASE_COFEIN`: new EKIPO PostgreSQL URL if the actual tenant ID is `cofein` (verify the configured ID).

Alternatively set the tenant's `EkipoConnectionStringKey` and `ConnectionStrings__<that key>`. Environment names normalize tenant IDs to uppercase and replace punctuation with underscores. There is **no implicit fallback** to a reservation database. Unconfigured EKIPO routes return 503. Non-EKIPO restaurant APIs remain available when EKIPO is not enabled.

## Migrate before rollout

Render Pre-Deploy Command, in the built image:

```
dotnet SeatMap.Api.dll --MigrateEkipo=true
```

This command validates target isolation and migrates only explicitly configured EKIPO databases, then exits. It does not copy local prototype data or modify restaurant schema. The separate API's ordinary start command remains `dotnet SeatMap.Api.dll` (Docker entrypoint). Do not set `MigrateEkipo=true` as a persistent service variable: that would make every normal start exit after migration.

An alternative offline migration command uses the EKIPO context explicitly:

```
dotnet ef database update --context EkipoDbContext --project backend/SeatMap.Api --connection <secret connection string>
```

Use a secret-aware deployment runner; never commit connection strings or copy them into documentation. The service requires both databases to be reachable. For rollout, check migrations, login, owner/worker isolation, cross-restaurant token rejection, create/read synchronization, clock-in/out, voice delivery and owner payroll; keep an independent backup/restore check before production payroll use.

## Identity lifecycle and recovery

Account removal now deactivates the existing restaurant account and revokes sessions/device credentials instead of physically deleting its ID. This is necessary because EKIPO retains worked-time history in another database. Changing a rate is audit logged; rates are captured at clock-in. Restaurant and EKIPO restore procedures must preserve employee IDs. Do not restore one database to an unrelated identity state.

## Current storage boundary

The tables currently store a transactional versioned JSON aggregate and bounded voice attachments. This provides durable isolated storage but is not the final high-volume normalized schema. Voice files are capped at2MiB, five per minute per author and50retained clips per restaurant. Native push credentials, invitation onboarding, object storage/transcoding, payroll approval/tax calculation and automated database restore validation remain separate release requirements. `/health` is liveness; it does not claim both databases are ready.
