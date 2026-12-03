# Local-only EKIPO acceptance host

This host runs the real EKIPO controllers, authentication service and PostgreSQL persistence without starting production background jobs, seeders, email or push delivery. It is not a deployable service. Binding is restricted to localhost port 5188; never expose or deploy this project.

Set `EKIPO_TESTHOST_POSTGRES` to a disposable database whose name begins `ekipo_`, then run `dotnet run --project backend/SeatMap.EkipoTestHost`. Identity schema creation uses EnsureCreated only for these disposable tests. A second database suffixed `_workspace` uses the real EKIPO migration. Production uses the existing API and its normal migrations.

Synthetic users are `owner@ekipo.test` and `worker@ekipo.test`, both with the intentionally public test-only password `Ekipo-Test-2026!`. Required header: `X-Tenant-Id: casa-di-fratelli`. The host only maps login and EKIPO routes. CORS allows localhost:5190 browser acceptance builds.

During implementation a temporary PostgreSQL cluster was created at `/tmp/ekipo-checks-pg`, listening on localhost:55439 with test-only trust authentication. Stop after acceptance with `pg_ctl -D /tmp/ekipo-checks-pg stop -m fast`. This cluster contains no production data. Do not copy its trust configuration to production.
