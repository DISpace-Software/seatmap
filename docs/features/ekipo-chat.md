# EKIPO local team chat

The Chat navigation entry is available to managers and staff. Restaurant snapshots isolate channels and messages. Default channels: General, Kitchen, Bar and Dining. Managers create custom member groups. The interface supports Bulgarian (default), English and Russian.

Messages support one level of threaded replies, editable own text, manager-controlled pins, reversible acknowledgement reactions, author/text search, and live references to tasks, schedule shifts and documents. Task attachments respect existing owner-only access for staff; create a group containing the assignee and manager to discuss such tasks. Channel drafts survive switching channels during the mounted session.

`domain/chat.js` owns command validation and membership rules. Commands run through the existing cloned-state transaction and local repository, preserving atomic validation and revision checks. Older snapshots derive default channels without a destructive migration. UI is in `components/Chat.jsx`.

This is a local prototype, not a messaging server. No cross-device delivery, presence, push, delivery receipts, file upload, or AI processing is claimed. Production requires authenticated restaurant membership, server-side authorization for every reference, persistent messages, real-time delivery, pagination, attachment scanning/storage and notification preferences. Existing demo identities are not security credentials.

Validation: 57 workspace tests pass, including membership, references, atomic rejection, thread/edit/pin/reaction invariants. Browser checks cover send/reply, pin filtering, reload persistence, group creation and 320/390/768-pixel layouts. Build and scoped lint pass.

## Voice and composer update

The paperclip opens the work-reference picker. Enter sends (except during IME composition); Shift+Enter inserts a newline. Microphone recording requires user permission and a secure context. Recordings stop at 60 seconds, have a 750 KB binary limit, and can be previewed or discarded before sending. Stored voice data has a strict audio MIME allowlist and size/duration validation. Changing the conversation or unmounting cancels recording and invalidates pending permission/read callbacks. Browser storage failures preserve the unsent preview.

Voice recordings are local data URLs for this prototype. Production must replace them with authorized object storage uploads; localStorage is not a suitable long-term audio store. No speech recognition or delivery claims are made.

58 tests pass. Chrome browser checks using its synthetic microphone verify recording, actual audio playback without decoder errors, persistence after reload, cancellation, denied permission, Enter/Shift+Enter and 320/390/768-pixel layouts. Physical iPhone microphone capture remains untested.

## Design review refinement

A separate design audit prioritized usable conversation height, quieter message actions and clearer work attachments. The chat now has day separators, own-message tint, channel icons and latest-message previews, and a message actions disclosure. Attachment selection has category tabs and text search. Full chat uses a bounded conversation with a scrolling message feed and stationary composer. Following new messages is disabled when the reader scrolls back. Mobile removes redundant page headings and keeps five navigation destinations in one row. Shared workspace controls retain consistent typography, radii and semantic priority colors.

Regression verification: 59 tests, build, scoped ESLint, synthetic-microphone playback/recording, permission denial, Enter behavior, floating-window draft preservation and 320/390/768 layouts.
