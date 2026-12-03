# EKIPO task details and files

Mobile task cards open an editable full-screen form: title, description, active employee assignment, department, priority, date/time and up to three PDF/JPEG/PNG files (2 MiB each). The sticky save action retains the draft on errors and confirms discarding edits. Images support zoom; native PDF uses a private temporary file and the OS viewer. Demo profiles use local examples and never construct an API client.

The API accepts atomic task creation/update with file bytes in the command, stores bytes separately in EKIPO Documents and returns metadata only in workspace snapshots. Downloads require employee authentication and the matching parent task. File signatures, count, size and active assignee are validated. Removing an attachment removes its stored bytes. Storage is limited to 300 attachments per tenant. Existing task-stage commands retain added fields. Current task permissions remain team-wide, consistent with the existing task API; assignment is not a private visibility boundary. There is no malware scanning or general office-document support in this increment.

The desktop React workspace remains a local demo. Creation and editing accept PDF/JPEG/PNG, three files and 2 MiB combined, because documents are stored in browser localStorage. Quota errors retain the form and report failure. Files download through temporary Blob URLs. This demo is not synchronized with the Flutter demo or production API.

Verification: mobile form save/reopen and persistence, stage retention, local write failure; server assignment validation, parent binding, byte exclusion, unsupported types and removal; web atomic validation and roundtrip. Do not equate passing mocked/local tests with uploaded real employee documents.
