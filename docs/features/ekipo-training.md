# EKIPO training

Training programmes have a department, title, description and 1–20 ordered stages. Each stage contains instructions and an optional HTTPS document/video link. Files are linked, not uploaded; this increment does not add a training file store, quizzes, certificates, deadlines or assigned mandatory courses.

Employees can browse the catalogue and complete their own stages in sequence. Finishing the final stage submits the programme for review. Owner, Developer and Administrator can create/update programmes and review completions. A reviewer cannot approve their own training. Returning training requires feedback; the employee can resubmit after practising. Completion is self-reported until a manager signs off; it is not formal certification.

Every edit creates a new revision and fresh stage identifiers. Previous progress is retained as historical records but never counted for the new version. Stale edits/completions are rejected. Current programme content is replaced; there is no UI for historical course content or historical progress in this increment.

The API uses existing EKIPO tenant databases and the transactional workspace document, including the existing lock, idempotency receipts and audit trail. No schema migration is required. Workspace responses include all courses but only the employee's progress, unless the actor is a manager. Programme catalogue access is restaurant-wide; categories are filters, not permissions.

Endpoints: POST `/api/ekipo/training` (create/edit), POST `/api/ekipo/training/{id}/complete`, `/review`, `/resubmit`. Commands return the workspace snapshot. The server derives employee identity from the authenticated session.

Web remains the browser-local demo with its existing membership fixtures. Flutter supports both isolated demo storage and server commands. Existing local snapshots gain illustrative programmes for cook, waiter, bartender and manager. Demo programmes are not added to production automatically. Mobile entry points: Today and Profile → Training. The web and Flutter demos are independent.

Validation covers role restrictions, sequential progress, rejection of unsafe material links, feedback and resubmission, self-review denial, private progress, stale revisions, persistence failure rollback, and a 390 px mobile opening/completion scenario. Browser visual verification requires a working Chrome window; automation reported `cgWindowNotFound` during this change.
