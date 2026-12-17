# WorkTrack modules

Business logic lives in modules under `src/modules/`. Keep presentation, data access, validation, authorization, and business logic separate inside each one.

| Module | Status | Responsibility |
| --- | --- | --- |
| `auth` | Done | Sign-in/out, optional Redis login rate limit, session and profile resolution, protected layouts, onboarding |
| `employees` | Done | Employee listing, admin role and status administration; optional Redis-backed directory list cache |
| `attendance` | Done | Manual clock-in/out, breaks, DTR (including print), correction workflow, org work-hours settings, optional Redis settings cache. No QR attendance: no tables, components, or routes for it |
| `github` | Done | GitHub App installation, repository sync, webhook activity ingestion, identity attribution, reconciliation. See `docs/github.md` |
| `slack` | Done | Attendance and GitHub-commit notifications to Slack via Incoming Webhooks. See `docs/slack.md` |
| `analytics` | Done | Role-scoped attendance and GitHub-activity summaries at `/analytics` (own data for employees, org-wide for managers/admins) |
| `accomplishments` | Planned | Daily and weekly accomplishment drafts |
| `reports` | Planned | AI-generated report review flow |
| `approvals` | Planned | Manager approval workflows (beyond attendance corrections) |
| `projects` | Planned | Project progress tracking; enables project analytics |

Rules for every module:

- Server Actions re-check authorization on the server. RLS enforces it in the database.
- Never trust role or status from the client. Reads come from `profiles`.
- There are no departments. Managers have organization-wide attendance oversight and no admin privileges. Employees see only their own records, enforced by RLS.
- Managers must not read other employees' `profiles` rows. Identity display for attendance goes through the `employee_directory` view, which has no email, phone, or contact columns. Only active employees get a self row from that view; inactive and suspended users get none.
- Use the service-role client in `src/lib/supabase/service.ts` only after an explicit server-side check, and only for privileged operations.
- Validate input with Zod. Shared schemas live in `src/lib/validation/`; module-local schemas live in the module's `validations/`.
- Attendance mutations go through database RPCs only. Server Actions validate input, re-check the active actor, then call the RPC. Never write attendance tables directly, and never use the service-role client for normal attendance operations. Timestamps come from the database. `work_date` derives from `organization_settings.timezone` through `src/lib/dates/timezone.ts`.
- Optional Redis (`docs/redis.md`) caches organization settings and employee directory lists only. Attendance fact tables are always read from Postgres under RLS.