# EKIPO Mobile

Flutter application for restaurant employees. Separate from the SeatMap guest app in `/mobile`.

## Connected mode

The default entry point requires a server configuration and a real existing staff account. The restaurant is provided by managed app configuration, not selected by the employee. The backend validates the session against that restaurant's database.

```sh
flutter pub get
flutter run --dart-define=EKIPO_API_URL=https://YOUR_API_HOST \
  --dart-define=EKIPO_TENANT_ID=casa-di-fratelli
```

Only HTTPS is accepted, except loopback addresses for local development. Never put passwords, session tokens or provider keys into dart-defines. iOS Keychain / Android secure storage hold the session token; the browser preview keeps it in memory. Android backups are disabled. Passwords are never persisted.

Explicit offline demonstration mode: `flutter run --dart-define=EKIPO_DEMO=true`.
The showcase includes sample tasks, chat, shifts, time records and team payroll. It uses memory-only storage, resets on a cold start, and never constructs an API client or uploads examples. Payroll examples are read-only. Install a normal build using `config/casa.production.json` to return to the real workspace; the showcase does not overwrite the saved production session.

## Local acceptance environment

See `backend/SeatMap.EkipoTestHost/README.md` for a loopback-only host with synthetic users and isolated PostgreSQL. It cannot be used in production. Web review uses port 5190 and API port 5188; Android emulator uses API `http://10.0.2.2:5188`; iOS Simulator uses `http://127.0.0.1:5188`.

Connected functions:

- Existing staff login and server session revocation on logout.
- Shared tasks and messages, polling every 8 seconds while foregrounded.
- Text, task attachments, own-message deletion, recorded voice upload and authenticated playback.
- Voice preview before send, retained draft on failure, 60 second / 2 MiB client limit. The server validates size and container signature, not measured duration.
- Own shift calendar, server-timed clock-in/out, own monthly accrual estimate.
- Owner/developer monthly staff payroll view and hourly-rate editing.
- In-app message alerts; Bulgarian default and English interface.

## Boundaries

The dedicated API and Casa EKIPO database were deployed to Render on 3 December 2026. Local acceptance uses synthetic staff and separate databases; a real employee login on the deployed service still requires acceptance. Use `flutter run --dart-define-from-file=config/casa.production.json` for the Casa pilot. This file contains public routing settings only. Other restaurants require their own configured storage and staff membership; they are not implicitly enabled. Existing web EKIPO preview still uses its own demo storage. Invitation onboarding, multi-restaurant membership discovery, push delivery, statutory payroll, tax/overtime calculations and media transcoding are not implemented. Existing restaurant accounts can be provisioned by authorized administrators through the platform's account management.

Native push needs Firebase configuration for Android and paid Apple Developer/APNs provisioning for iOS. The current Apple account is free. Do not equate foreground polling with background push.

Rate changes affect future clock-ins; previous sessions retain their captured rate. Missing-rate time is flagged, not silently priced. Payroll is an estimate, not a payslip. The server protects salary data and audit visibility. Database backups must cover EKIPO; existing reservation exports do not include it.

The server stores a transactionally updated aggregate in a dedicated EKIPO database per restaurant, with a separate write lock and audit table. Restaurant identity remains in its existing database. See [Render deployment](../../backend/SeatMap.Api/Services/Ekipo/DEPLOYMENT.md). Normalized tables, paginated history, a durable outbox and object storage should precede a large rollout. Voice retention is capped at 50 clips per restaurant; delete unneeded recordings to release capacity. Retry keys are remembered in client memory and the server retains 500 receipts per actor; this is not unlimited exactly-once delivery across application reinstalls.

## Architecture and checks

- `lib/core/models.dart`: domain values.
- `lib/core/ekipo_api.dart`: HTTP transport, session header, timeouts, retry identity.
- `lib/core/ekipo_store.dart`: serialized commands/reads and atomic snapshot updates.
- `lib/core/repository.dart`: isolated offline demo adapter.
- `lib/features/server_entry.dart`: login and secure token lifecycle.
- `lib/features/`: tasks, chat, voice and owner payroll.
- `lib/main.dart` composes one application per session. A routine sync refreshes the workspace without reconstructing the app and navigator.
- `lib/ui/` owns both system palettes, shared typography, tablet layout, and the short incoming transition. The branding animation is confined to the login mark. Reduce Motion skips the custom transitions.
- `lib/features/workspace_home.dart` coordinates navigation and lifecycle. The Today, schedule and profile screens own their presentation and local state.

### Session and editing behavior

- Keep the client and store scoped to a single login. Reject cross-origin routes and redirects. A 401 on a download or a secondary page ends the same session as a failed workspace refresh. Close requests and clear temporary previews on exit. Copies made by another app are outside this cleanup.
- The salary summary is opt-in for each visit and hides again when the app loses focus. iOS covers its inactive window, and Android 13+ suppresses the recent-apps preview. These controls do not lock an unlocked device.
- An updated API returns a task revision. PUT and PATCH echo it as `expectedRevision`. An edit conflict keeps the draft open and refreshes the original. Older clients and servers can still operate without revision checks. Use both current components to prevent stale writes.
- Foreground polling does not run when the app is suspended. The active duration updates on minute boundaries while visible. This counter is local display only. Clock-in/out and wage calculations remain server decisions.

Run `flutter analyze` and `flutter test`. Server integration checks: `backend/SeatMap.EkipoChecks/README.md`.

## Casa device build and acceptance

The 0.3.0 build targets the existing EKIPO app identifier. Use the connected build with a provisioned employee account. A demo, a simulator launch or a successful code signature alone does not establish that the physical installation worked.

```sh
flutter build ios --release --config-only --dart-define-from-file=config/casa.production.json
xcodebuild -workspace ios/Runner.xcworkspace -scheme Runner -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -allowProvisioningUpdates BUILD_DIR="$PWD/build/ios" build
codesign --verify --deep --strict build/ios/Release-iphoneos/Runner.app
xcrun devicectl list devices
```

Check the bundle identifier, target restaurant and profile expiry before installing over the existing app. Keep the paired phone connected and unlocked. Do not remove the old app. Verify the installed version, cold start, Keychain restoration, clock and microphone with the restaurant's authorized pilot team. Background push delivery is not implemented.

Use the local acceptance host from `backend/SeatMap.EkipoTestHost/README.md` for automated user flows. The test uses the Flutter web target to exercise the connected app, separately from the browser demo in `frontend/src/apps/workspace`.

## iOS Simulator signing

Keychain access requires Xcode simulated entitlements even for a simulator. An unsigned `flutter build ios --simulator --no-codesign` artifact can launch but cannot access secure storage (securityd error -34018). Build through Xcode with simulator signing enabled:

```sh
cd apps/ekipo_mobile
xcodebuild -workspace ios/Runner.xcworkspace -scheme Runner \
  -configuration Debug -sdk iphonesimulator \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- build
```

Keep production Keychain storage enabled. Do not work around a signing error by persisting tokens in ordinary preferences.
