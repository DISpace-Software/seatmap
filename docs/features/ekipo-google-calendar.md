# EKIPO → Google Calendar

One-way personal synchronization. EKIPO remains the source of shifts and approved leave. The server creates a separate `EKIPO · <restaurant>` calendar. Google personal calendars are not read. No payroll, medical file, illness category, employee name or decision note is exported. All approved absences use the same neutral title. Shift reminders are 60 minutes; all-day absences have none.

## Implementation

- `CalendarProjection` builds stable Google-compatible event IDs; Europe/Sofia wall time, overnight shift support, exclusive all-day end dates.
- `GoogleCalendarSync` uses authorization-code OAuth + PKCE, a ten-minute, one-use handoff, originating-browser secure HttpOnly cookie and tenant/user-bound state. Client never receives a Google token.
- Refresh tokens and pending PKCE verifiers use AES-256-GCM with tenant/user associated data. A stable 32-byte base64 key must be retained across deployments and backed up separately from the database.
- Tenant-specific EKIPO Documents store integration state separately from workspace snapshots. Authenticated endpoints always use the authenticated employee ID, never a request-supplied user ID. Background work checks active employee status before export.
- Reconciliation every five minutes on the EKIPO-only service. Deterministic IDs recover event insert retries; successful event hashes avoid redundant updates. Deleted/cancelled EKIPO entries remove only previously managed Google events. Failure preserves pending changes; revoked grants request reconnection.
- Disconnect stops synchronization and removes the local token before attempting Google revocation. Existing calendars/events remain in the employee's Google account. If network revocation fails, users can revoke EKIPO in Google account settings. Reconnecting creates a fresh calendar (old one may be removed manually).
- Google changes do not modify EKIPO. Unchanged EKIPO events are not overwritten on every pass; a subsequent EKIPO edit replaces the corresponding event. Deleting the calendar requires reconnection.

## Configuration

Google Cloud project: EKIPO (`deft-advice-516612-g5`), created 3 December 2026. Calendar API enabled. OAuth client: `EKIPO Calendar — Render API`, Web application.

Render environment keys (no values in Git):

- `GoogleCalendar__ClientId`
- `GoogleCalendar__ClientSecret`
- `GoogleCalendar__PublicApiUrl=https://ekipo-api.onrender.com`
- `GoogleCalendar__EncryptionKey` (32 random bytes, base64)

Authorized redirect URI for the Casa pilot:

`https://ekipo-api.onrender.com/api/ekipo/google/callback/casa-di-fratelli`

Register each additional restaurant's exact callback path before enabling it. Scope: `https://www.googleapis.com/auth/calendar.app.created`. No Google email/profile scopes requested. OAuth consent remains in Testing until a separate reviewed launch; test users must be listed. Google testing grants can expire after seven days: this is not a permanent production rollout. Do not promise all employees can connect until publishing status and Google's verification requirements are satisfied.

Local secret material is outside the repository in `~/.config/ekipo/google-calendar.env` (0600) and the downloaded OAuth JSON (0600). Never commit, include in screenshots, expose via Control, or print these values.

## Clients

Flutter: My schedule → Google Calendar. External system browser performs consent; app checks status on resume and offers manual refresh/sync/disconnect. Demo mode cannot connect.

React workspace remains a browser-local demo with an explanatory panel, not an authenticated Google client. It must not impersonate a real employee or export synthetic medical/HR records. Production web account/API integration is separate work.

## Verification and release limits

Local PostgreSQL checks include incorrect/replayed state, originating browser, PKCE, encrypted token storage, employee isolation, medical redaction, overnight shifts, all-day end, duplicate prevention, cancellation, retry, revoked grants and disconnect. Google is mocked; no employee data is sent during tests.

Real OAuth consent and event delivery still require a test employee to connect their Google account. A successful build alone is not evidence of live Google synchronization. The worker's calendar creation is not atomically transactional with Google: process failure immediately after calendar creation can leave an empty orphan calendar. No medical certificates are ever exported.

Sources: https://developers.google.com/workspace/calendar/api/auth and https://developers.google.com/identity/protocols/oauth2/web-server
