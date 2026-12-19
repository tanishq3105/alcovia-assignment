# Alcovia Tools API

## Run

```bash
npm install
npm run dev
```

The server listens on port `3000` (`PORT` overrides it). For production:

```bash
npm run build
npm start
```

Run tests with `npm test`.

## API

- `GET /` welcome message
- `GET /health` health check
- `GET /tools` tool descriptions and argument JSON schemas
- `POST /tools/<tool_name>` authenticated tool call
- `POST /reset` restores the original JSON data and clears `src/data/actions_log.jsonl`

Tool calls use `{ "caller_id": "P007", "role": "parent", "args": {} }`. Success and error response shapes match the assignment.

## Assumptions

- Authentication fields are not implemented because this repository has no auth middleware or logged-in user context. The assignment specifies `caller_id` and `role` as the identity values that would arrive from authentication, so this implementation accepts them in the request body for now. In a real integration, `caller_id` and `role` should come directly from the authenticated principal and must not be supplied or overridden by tool arguments.
- `src/data/meta.json.now` is the only current time.
- Teens access themselves, parents access linked students, and coaches access assigned students.
- Duplicate FAQs use the newest `updated_at` entry. Coaches may see internal FAQs; teens and parents may not.
- The latest rescheduling policy is used: 12 hours' notice and three reschedules per student per month. Winter-break bookings and exact same-time student conflicts are refused.
- Omitted `list_sessions.status` means all sessions; `upcoming` means `scheduled` and `past` means `completed`.
- Reschedule, escalation, and feedback actions are recorded as JSON Lines in `actions_log.jsonl`; rescheduling also updates `sessions.json`.

## Data observations and handling

- The source has inconsistent casing and whitespace: one student name has a leading space and lowercase letters, and one progress entry uses a lowercase student ID. Name matching trims/collapses whitespace and ignores case; progress lookup ignores ID case. Returned names and IDs otherwise preserve source values.
- Progress dates use both `YYYY-MM-DD` and `DD/MM/YYYY`. Both are parsed for range filtering and chronological sorting; caller-supplied range dates must use `YYYY-MM-DD`.
- FAQ entries include older versions of the rescheduling and refund answers, plus internal-only coach entries. Search selects the latest duplicate by question and restricts internal entries to coaches.
- Sessions contain `scheduled`, `completed`, and `cancelled` statuses. `upcoming` selects scheduled sessions, `past` selects completed sessions, and omitting the filter returns all statuses. A paused student is still listed to an authorized caller with their source status; status does not itself grant or revoke access.
- Some students have more than one linked parent. Each listed parent relationship grants access to that student's data and actions.
