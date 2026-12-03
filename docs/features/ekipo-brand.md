# EKIPO brand

EKIPO is the selected name of the restaurant employee operations product within
SeatMap. It covers tasks, shifts, timekeeping, purchasing and documents. This
choice is not a statement of trademark clearance.

## Assets and presentation

- `frontend/public/ekipo/mark.svg`: approved JOIN mark and favicon.
- `frontend/public/ekipo/logo.svg`: outlined vector wordmark, no external fonts.
- `components/Brand.jsx`: shared accessible lockup for navigation and entry.
- Ink `#211b36`, lavender `#c6b0ff`, lime `#dbf59a`.
- Lime is an identity accent; workflow statuses keep their existing semantic colors.
- Default language remains Bulgarian, with English and Russian available.

The repository paths and persistence keys intentionally retain `workspace` and
legacy demo identifiers to preserve saved local data across this visual change.

## Control integration

The EKIPO card lives in `apps/control/catalog.json`, alongside the guest app and
restaurant administration. It is explicitly a local prototype, not a production
employee service. Its local link requires the developer to run `npm run dev:workspace`
in `frontend`. Control previews locally at http://127.0.0.1:5181.
Source links use `feat/workspace-preview` and become available remotely only after
that branch is pushed. No production endpoint, authentication or deployment is
introduced by the rebrand.

## Verification

47 workspace tests pass. Workspace production build and ESLint pass using Node
22.22.2. Browser review covers entry, demo invitation acceptance, owner and staff
shells, and desktop/tablet/mobile widths. No page errors or horizontal document
overflow at 390 and 768 px. Control search finds EKIPO and exposes its local URL.
Screenshots are in `design/ekipo/`.

## Approved identity — JOIN / «Стык»

The approved mark consists of two complementary rounded brackets in lavender and
lime on aubergine. Their stepped joint represents two contributors working as one.
This replaces the earlier E monogram and three-band experiments everywhere in the
local EKIPO interface. Earlier artwork is preserved in `design/ekipo/archive`,
outside the deployed public assets.

Canonical assets: `mark.svg` (static), `mark-animated.svg` (3.2-second one-shot
assembly with reduced-motion support), `logo.svg` (vector lockup), and
`apple-touch-icon.png` (180px home-screen icon). The shared Brand component covers
entry and navigation. The floating chat and Control service card use the static
mark. `/ekipo/identity.html` contains the replayable brand presentation.

SeatMap guest-app branding remains separate. These updates are local; no
production deployment or trademark clearance is implied.
