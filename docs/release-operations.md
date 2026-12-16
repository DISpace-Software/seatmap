# SeatMap release operations

## Release ownership

One repository, one protected `main`, separate deployment projects. A repository
rename is not a tenant/domain/database rename. Secrets remain with Render/Vercel.

| Target | Root | Build | Runtime |
| --- | --- | --- | --- |
| Casa | repository | `python3 scripts/build-web-release.py casa` | Vercel static |
| Cofein | repository | `python3 scripts/build-web-release.py cofein` | Vercel static |
| Shared admin | repository | `python3 scripts/build-web-release.py admin` | Vercel static |
| Control | `apps/control` | none | Vercel static, all deployments protected |
| API | `backend` | Dockerfile | Render, .NET 8 |

Web installs use `npm --prefix frontend ci` and Node 22. Build Output API v3
contains target-specific routing/headers. `/release.json` identifies the source
commit and application. This is build provenance, not a health check. Do not
publish `frontend/dist` to the Cofein/admin project or reuse another project's ID.

## Verify before release

The packager defaults to preview metadata. In a production build set
`VERCEL_ENV=production` through the deployment environment. To exercise the
same metadata locally on a clean checkout, use the commands below. These
commands only write local artifacts. Each target replaces `.vercel/output`.
Do not promote a preview artifact to a public domain. Check the production
marker, commit and target in `release.json` before assigning the domain.

```sh
npm --prefix frontend ci
frontend/node_modules/.bin/playwright install chromium
for target in casa cofein admin; do
  python3 scripts/build-web-release.py "$target" --production
  python3 scripts/check-web-release.py "$target" --production
  if [ "$target" != admin ]; then
    node frontend/tests/public-sites.browser.mjs "$target" .vercel/output/static
  fi
done
for target in casa cofein; do
  python3 scripts/build-web-release.py "$target"
  python3 scripts/check-web-release.py "$target"
done
```

Public sites allow indexing only in production packages. Keep admin and
previews protected independently of crawler directives. Check the Casa
`/admin` redirect and `/r/<id>/admin` login, including a password reset for
a test owner. Align `Administration__PublicUrl` with the shared admin origin.
Test the catalog city, address and local time zone against that restaurant's
profile before listing it. Keep public directory metadata and branding in sync.

For the API use a clean checkout with PostgreSQL tools on PATH and no live
secrets. The local integration script starts a disposable cluster, selects one
database for initialization, repeats initialization across active restaurants,
checks requests for Casa, Cofein and a synthetic pilot, then restores a logical
Cofein test dump into another database. It compares nine tables including the
EF history, with counts and order-independent content fingerprints. This
covers the local fixture only. Record separate production recovery evidence
for each restaurant and the shared guest database.

```sh
dotnet build backend/backend.sln -c Release
python3 scripts/check-shared-admin-local.py --fixtures-root . --extended --report /tmp/seatmap-integration.json
```

## Review and deployment

1. Open a PR against current `main`. GitHub `Verify` must pass web and backend
   jobs. Check the Flutter analysis and tests in the mobile job as well. Keep production credentials out of these tests.
2. Review schema changes and compatibility with currently deployed clients.
3. Merge only the tested, current PR head. Force pushes/deletion of `main` are
   blocked. Changes by other contributors require approval from Stepan2215, the sole code
   owner. Stepan2215 has a personal PR/review bypass; build checks still apply.
   New commits dismiss stale approvals. See CONTRIBUTING.md.
4. Vercel production aliasing is blocked until both GitHub checks pass. Web projects build independently. Verify the production `/release.json`,
   tenant admin route, site, menu and availability; do not create a real booking.
5. Render uses `checksPass`, with `backend/**` build filtering (excluding Markdown). API release requires the migration assessment below. Keep automatic schema
   mutation disabled. Check the API catalog and each restaurant's read endpoints.
6. Record deployed SHA and deployment IDs. A failed build must leave the previous
   successful deployment serving traffic.

## Database migrations

Production has isolated restaurant database targets and a separate guest account
store. `Tenancy__MigrateOnStartup=false` must remain set. Treat application rollback
and database rollback as different operations.

Before a schema release:

- List migration changes against the currently deployed API commit, not just the
  previous Git commit. Identify affected restaurant/platform databases.
- Confirm a usable recent backup/recovery point and rehearse restoration in an
  isolated database. Record duration, row-count/schema checks and recovery point.
  Never restore into the live target as a test.
- Test the migration on an isolated restored database. Verify both the old and new
  application versions can operate during rollout. Prefer additive changes; defer
  column removal until old versions no longer use it.
- Execute the intended release artifact with exactly one migration mode:
  `dotnet SeatMap.Api.dll --MigratePlatform=true` for platform, or
  `dotnet SeatMap.Api.dll --MigrateRestaurants=true` for active restaurant databases.
  To initialize only one active restaurant add `--MigrationTenant=<id>` to
  the restaurant command. Without a selector it processes all active restaurants.
  New databases require the initial owner email and password configured via
  the tenant-specific keys. The HTTP server does not bootstrap a missing owner
  on login. Verify compatibility tables for menu, blacklist and login before
  switching traffic since their request handlers no longer perform setup.
  Do not combine modes; use a controlled one-off job/shell with server-side config.
- Check exit status and EF migration history, then publish the compatible API.
  If migration fails, stop rollout. Do not run automatic down-migrations.

The verification workflow runs against disposable fixtures and mock email
providers. Never point it at a live database or sender.
Restoration is not claimed verified merely because the provider reports a database
available. HA, backup retention and restore drills are distinct concerns.

## Coordinating the API and clients

1. Confirm backups and apply the additive restaurant migration
   `20261216000100_ConfirmationMails` before enabling any queue. There is no
   platform schema change in this feature. Leave delivery retries off for the
   first rollout. Follow [mail operations](email-operations.md) for a pilot.
2. Avoid a mix of old and new processes writing bills. Drain older writers
   before accepting concurrent payments. Check each test bill against the
   recipe, stock movements and consumption marker. Reconcile any earlier
   discrepancies separately. See [inventory](inventory-module.md).
3. Roll out the shared admin and reload staff clients. Earlier clients can
   omit the stock version check. List endpoints still accept requests without
   the new revision header. On sustained activity they can still return full
   history. Monitor response sizes and query latency as volume grows.
4. Verify the public catalog, public sites, supported mobile versions and
   actual HTTP redirect and indexing headers after a separate release approval.

## Rollback

Drain pending confirmation mail before removing a worker or its keys.
For web apps, promote the previous verified production deployment in the same
Vercel project; check its commit and domain. For API, redeploy the previous known
compatible commit. If the schema is no longer backward compatible, use a reviewed
forward fix or the rehearsed recovery procedure; never assume code rollback
undoes a migration. Keep access protection enabled during rollbacks.

## Email

Resend is called from the API. Casa currently has verified sender domains;
Cofein notifications remain disabled until its intended sender is configured.
A future shared SeatMap sender requires domain ownership/DNS verification,
server-side credentials, tenant-aware branding and Reply-To routing. Do not enable
email merely by wiring the website or renaming a repository. Do not send test mail
to restaurant customers.

## Health checks and current limitations

Render probes `/api/v1/restaurants`, a public read-only catalog endpoint. This
checks HTTP application readiness; it is not a deep probe of every restaurant
database, email delivery or booking transaction. Check tenant-specific read flows
after rollout. Do not report this shallow probe as proof of complete system health.

The restaurant PostgreSQL service previously allowed external access from all IPs.
Before narrowing its allowlist, verify all consumers (including external admin
tools) and internal API connection paths. Live backup restoration requires a separate drill. No database or email credentials are copied into GitHub.
