# EKIPO task board

## Semantics

Priority is separate from stage and deadline. Four stable values are supported:
`urgent` (red warning), `high` (amber double arrow), `normal` (blue equals),
`low` (green down arrow). Labels accompany all colors in BG, EN and RU.
Existing `high` and `normal` values remain compatible; stored data is not reset.
Only managers may create tasks or change priorities through task commands.
Unknown priority values are rejected before committing any changes.

Overdue means an unfinished task with a calendar due date before today. A task due
today is not overdue; completed tasks are excluded from overdue and urgent queues.
Priority sorting breaks ties by due date; deadline sorting breaks ties by priority.
Completed tasks are placed last in lists. Sorting never mutates the source array.

## Interaction

- Quick queues: all, my open tasks, overdue, urgent, blocked. Counts are scoped to
  the employee's accessible tasks before any other filtering.
- Department and priority filters, localized title/assignee/ID search, deadline or
  priority ordering. The existing top-level search also continues to apply.
- Mobile defaults to list view. Advanced filters collapse behind an accessible
  toggle; quick queues scroll horizontally. Board drag-and-drop and stage selects
  remain available. Stage selects provide touch and keyboard alternatives.
- Cards include department icons, priority, separate deadline/block signals,
  checklist progress, comment counts, a short reference and named assignee.
- Card, detail and list views use the same priority component.

## Verification

52 tests pass including priority command validation, authorization, sorting and
calendar deadline semantics. Build and scoped ESLint pass under Node 22. Browser
checks cover create urgent → edit low → reload → filter; overdue excludes done;
board drag/drop; BG/EN labels; mobile filter toggle/search/reset; 320/390/768 px
without horizontal document overflow; light/dark screenshots. All operate on an
isolated browser's local demo data, without production calls.
