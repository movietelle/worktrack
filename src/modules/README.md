# WorkTrack modules

Business logic lives in modules under `src/modules/`. Keep presentation, data access, validation, authorization, and business logic separate inside each one.

| Module | Status | Responsibility |
| --- | --- | --- |
| `auth` | Done | Sign-in/out, session and profile resolution, protected layouts |
| `employees` | Done | Employee listing, admin role and status administration |
| `attendance` | Done | Manual clock-in/out, breaks, Daily Time Records, correction workflow. No QR attendance: no tables, components, or routes for it |
| `github` | Done | GitHub App installation, repository sync, webhook activity ingestion, identity attribution, reconciliation. See `docs/github.md` |
| `slack` | Done | Attendance notifications to a Slack channel via Incoming Webhook (clock-in/out, breaks, corrections). Best-effort via `after()`; never blocks attendance. See `docs/slack.md` |
| `accomplishments` | Planned | Daily and weekly accomplishment drafts |
| `reports` | Planned | AI-generated report review flow |
| `approvals` | Planned | Manager approval workflows |
| `projects` | Planned (M5) | Project progress tracking |
| `analytics` | Planned (M5) | Organizational and project analytics |

Rules for every module:

- Server Actions re-check authorization on the server. RLS enforces it in the database.
- Never trust role or status from the client. Reads come from `profiles`.
- There are no departments. Managers have organization-wide attendance oversight and no admin privileges. Employees see only their own records, enforced by RLS.
- Managers must not read other employees' `profiles` rows. Identity display for attendance goes through the `employee_directory` view, which has no email, phone, or contact columns. Only active employees get a self row from that view; inactive and suspended users get none.
- Use the service-role client in `src/lib/supabase/service.ts` only after an explicit server-side check, and only for privileged operations.
- Validate input with Zod. Shared schemas live in `src/lib/validation/`; module-local schemas live in the module's `validations/`.
- Attendance mutations go through database RPCs only. Server Actions validate input, re-check the active actor, then call the RPC. Never write attendance tables directly, and never use the service-role client for normal attendance operations. Timestamps come from the database. `work_date` derives from `organization_settings.timezone` through `src/lib/dates/timezone.ts`.
