# EKIPO Render pilot — 3 December 2026

## Deployed resources

- API: https://ekipo-api.onrender.com
- Render service: `srv-dc8dig7lot8c73advfn0`, Ohio, Docker, 512 MB, $7/month.
- Branch: `feat/ekipo-connected-api`; first deployed commit `9c339df`.
- Casa EKIPO database: `dpg-dc8dfmc9v7es738quj40-a`, PostgreSQL 18, 1 GB, Ohio, $6.30/month.
- New baseline cost: $13.30/month, excluding usage charges.
- Existing SeatMap production service and restaurant database access rules were not changed.

## Storage and deployment

`EkipoOnly=true` disables reservation routes and background jobs. Existing Casa employee accounts remain in the restaurant identity database. EKIPO documents, voice attachments and audit records reside in the new dedicated database. No prototype or synthetic test data was copied into production.

The new EKIPO database rejects external internet connections. The service uses Render internal connection URLs. Secrets are only in Render environment configuration; no credentials belong in this document or Control.

Each additional restaurant needs its own identity mapping and dedicated EKIPO database. A restaurant header alone does not grant access. Mobile invitation discovery is not implemented; the Casa pilot uses managed build configuration.

Root `backend`, Dockerfile `./Dockerfile`, Docker build context `.`. Health path `/health`. Pre-deploy command:

```sh
dotnet SeatMap.Api.dll --MigrateEkipo=true
```

Auto-deploy is **Off**. Publish a tested commit to the dedicated branch, then manually deploy that commit. Do not deploy the preview branch over SeatMap production. Restaurant and platform migrations are disabled on this service. The EKIPO migration completed successfully on the initial deploy.

## Verified remotely

- `/health`: 200, EKIPO service.
- `/api/ekipo/workspace` without a session: 401.
- Unknown restaurant: 404.
- Reservation routes on EKIPO: 404.
- Render build, EKIPO migration and startup succeeded.

These smoke checks do not prove a real employee login or complete production workflow. Local acceptance uses synthetic staff and separate PostgreSQL databases; production employee acceptance remains separate. No live booking, marketing email or payroll payment was created.

## Mobile and remaining work

Use `apps/ekipo_mobile/config/casa.production.json` with `--dart-define-from-file`. It contains no secrets. The local browser preview remains connected to the isolated test API for acceptance work. iOS Simulator opens the signed application; physical iPhone acceptance remains blocked by installed Xcode/device OS compatibility. Android and iOS push provisioning remains outstanding.

Before broader rollout, verify backup restore into a separate database, preserve employee IDs across identity/workspace restores, establish retention and capacity alerts, and test real staff acceptance. Reservation JSON exports do not include EKIPO data. This pilot uses transactional JSON aggregates and bounded voice media; normalized history, object storage, invitations, push delivery and statutory payroll are not claimed complete.

## Local verification

- 44 PostgreSQL integration checks passed.
- Flutter static analysis: no issues; 14 tests passed.
- Connected browser acceptance passed with two synthetic identities: task and message synchronization, fake microphone capture/upload/authenticated playback, server clock-in/out, owner payroll view, worker role restriction and logout. Script: `apps/ekipo_mobile/tool/check_connected_web.cjs`. This is not a physical microphone or production acceptance test.
