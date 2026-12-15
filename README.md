# WorkTrack

WorkTrack is a private, single-organization web application for attendance (Daily Time Records),
employee management, GitHub development activity, AI-generated accomplishment reports,
and progress analytics. The organization has no departments: a single flat employee list with
organization-wide manager attendance oversight.

**Current milestone: M3 — GitHub App integration and activity synchronization.** Manual
attendance/DTR (M2) remains live, and M3 adds GitHub App installation, repository sync, secure
webhook ingestion with normalized activity, admin-controlled employee↔GitHub identity mapping,
and scheduled reconciliation (see `docs/github.md`). AI reports and approvals remain planned
for later milestones. Real-GitHub verification against an actual installation is still pending
after deployment with real credentials; automated tests mock all GitHub responses.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript (strict)
- Supabase (PostgreSQL, Auth, Row Level Security, Cron) + Next.js route handlers for privileged GitHub operations
- Tailwind CSS 4 (custom components — no shadcn/ui)
- Zod validation, Vitest + Playwright tests
- Deployment: Vercel (frontend) + Supabase (backend/database)

## Prerequisites

- Node.js 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli/getting-started) and Docker (for the local stack)

## Local setup

```bash
cp .env.example .env.local   # then fill in values from `supabase status`
npm install
npx supabase start           # local Postgres + Auth + Studio on :54321
npx supabase db reset        # applies migrations + supabase/seed.sql
npm run dev                  # http://localhost:3000
```

Copy the `anon key` and `service_role key` printed by `supabase status` into `.env.local`
(`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`).

### Provisioning users

Accounts are created in Supabase Auth (Studio → Authentication → Users, or the service-role Admin API).
The `on_auth_user_created` trigger automatically creates a matching `profiles` row with role
`employee` — role information in user metadata is deliberately ignored.

**Bootstrap the first super admin** (SQL editor / `supabase db execute` equivalently via psql):

```sql
update public.profiles
set role = 'super_admin'
where email = 'you@example.com';
```

Administrators then manage roles and employment status from the Employees page. Employees can
only edit their own name/phone — role, employee number, email, and employment status are
enforced by RLS + a database trigger, and job title is derived automatically from role
(`IT Intern` for employees, `Manager` for manager/admin roles).

## Scripts

| Command                                     | Description                                                        |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `npm run dev`                               | Development server                                                 |
| `npm run build`                             | Production build                                                   |
| `npm run lint`                              | oxlint (`.oxlintrc.json`; `lint:fix` to autofix)                   |
| `npm run format`                            | Biome format + import organization (`format:check` to verify only) |
| `npm run check`                             | Biome check (format/imports) + oxlint                              |
| `npm run typecheck`                         | TypeScript (strict, no emit)                                       |
| `npm test`                                  | Vitest unit + integration tests                                    |
| `npm run test:e2e`                          | Playwright end-to-end tests                                        |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase                                                     |
| `npm run db:test`                           | pgTAP RLS tests (`supabase/tests/`)                                |
| `npm run db:types`                          | Regenerate DB types into `src/types/database.ts`                   |

## Attendance & DTR (M2)

Routes: `/attendance` (today + recent; managers/admins also get an organization-wide monitoring panel),
`/attendance/history` (date-range + pagination), `/attendance/dtr` (monthly Daily Time Record),
and `/attendance/adjustments` (correction requests + review queue).

- **Manual only.** Employees clock in/out and start/end breaks from `/attendance`. There is no
  QR/camera attendance in M2, and no attendance tables, components, or routes for it.
- **Server timestamps.** All writes go through transactional RPCs (`clock_in`, `clock_out`,
  `start_break`, `end_break`, `request_attendance_adjustment`,
  `approve_attendance_adjustment`, `reject_attendance_adjustment`) that use `now()` in the
  database — the browser clock is never authoritative. `work_date` is derived from
  `organization_settings.timezone` (default `Asia/Manila`) inside `clock_in()`; reusable helpers
  live in `src/lib/dates/timezone.ts` and handle DST via IANA rules.
- **Tables.** `attendance_records` (one record per employee per workday — an MVP limitation;
  multiple shifts per day arrive later), `attendance_breaks` (one active break at a time,
  non-overlapping, inside the attendance period; clock-out is blocked during a break), and
  `attendance_adjustments` (one pending correction per record, original timestamps snapshotted).
- **Calculations.** Worked duration = clock-out (or now) − clock-in − total break duration,
  implemented in `src/modules/attendance/calculations.ts`. Late/undertime/overtime are **not**
  calculated: there are no per-employee work schedules yet, and none are assumed. The DTR shows
  only recorded days (missing days are counted, never fabricated).
- **Corrections.** Employees request timestamp fixes for their own records; managers and
  admins/super admins review organization-wide. Nobody approves their
  own request, managers never edit records directly, rejections never change the record, and
  approvals apply atomically with the original values preserved in the snapshot + `audit_logs`.
- **Acknowledgement.** Managers/admins can acknowledge a completed day's reported hours
  (never their own record); the acknowledgement (by whom, when) shows on attendance/DTR views
  and is cleared if an approved correction later changes the hours. A monthly DTR can be
  printed (browser print / save-as-PDF) only once every recorded day in that month is
  acknowledged; managers/admins are exempt from the gate. It is enforced in both the DTR
  page button and the print view.
- **Security.** RLS is enabled on all three tables with SELECT-only grants for authenticated
  users; every write is an RPC that re-checks the active actor, ownership, and reviewer role.
  Inactive/suspended accounts cannot read or mutate attendance data. Clock-in, clock-out, break
  start/end, and adjustment submission/approval/rejection are written to `audit_logs`.

## GitHub integration (M3)

Routes: `/admin/github` (integration overview, repository sync toggles, webhook delivery
monitoring/retry, identity mapping — admins; managers get read-only monitoring) and
`/github/activity` (employees see their own attributed activity; managers/admins see all).

- **GitHub App only.** App JWTs (RS256) and short-lived installation tokens are minted
  server-side (`src/modules/github/`); no PATs, no GitHub OAuth, no secrets in the browser.
  Credentials live in server env vars (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`,
  `GITHUB_WEBHOOK_SECRET`, … — see `.env.example` and `docs/github.md`).
- **Webhooks.** `/api/github/webhook` verifies `X-Hub-Signature-256` (HMAC-SHA256,
  timing-safe, over the raw body), persists deliveries deduplicated by GitHub delivery ID,
  acks fast, and processes asynchronously. Failed deliveries are recorded and retryable
  from the admin page; raw payloads are admin-only and retention-purged.
- **Normalized activity.** Commits, pull requests, reviews, issues, comments, and releases
  land in `github_activities` with stable dedupe keys — no frontend dependence on raw
  payloads. Repositories are keyed by stable GitHub ID (renames update in place; removals
  are marked, never deleted).
- **Attribution.** Administrators link employees to GitHub identities by immutable GitHub
  user ID (one-to-one, audited; never by email). Unattributed activity is preserved and
  visible to admins/managers; linking backfills attribution.
- **Reconciliation.** `/api/github/cron/reconcile` (shared-secret protected, scheduled by
  Supabase Cron/pg_net — SQL in `docs/github.md`) drains deliveries, purges old payloads,
  refreshes repositories, and backfills recent commits within a bounded window.

## Database & security model (M1)

Tables: `organization_settings` (exactly one row, default timezone `Asia/Manila`),
`profiles`, `audit_logs`, plus the M2 attendance tables and the M3 `github_*` tables
(installations, repositories, identities/mappings, webhook deliveries, activities, sync
runs, install states). There is no `tenant_id` and there are no departments — WorkTrack
serves one flat organization.

- RLS is enabled on every table with explicit grants/policies; `anon` has no access.
- Authorization helpers live in the private schema (`private.is_admin()`, `private.is_super_admin()`,
  `private.is_manager()`, …) as `SECURITY DEFINER` functions with pinned `search_path`,
  schema-qualified objects, and restricted `EXECUTE` grants.
- Roles: `super_admin` (full administration), `admin` (organization-wide employee and attendance
  administration), `manager` (organization-wide attendance monitoring and correction review —
  no administrative privileges), `employee` (own profile/attendance/DTR/corrections only).
  Only a super admin can grant/revoke `super_admin`; the last active super admin cannot be
  demoted or deactivated.
- **Manager profile visibility.** Managers cannot read other employees' `profiles` rows (RLS:
  self or admin only), so they never receive email/phone/avatar or other personal contact
  details. For attendance identity display they read the `employee_directory` view
  (security-barrier view filtered in-database to active self/managers/admins) exposing only `id`,
  `employee_number`, `first_name`, `last_name`, `job_title`, `role`, and
  `employment_status`. Attendance, DTR, correction, directory, and dashboard-count queries for
  managers go through that view; admins keep full profile access.
- **Department removal migration.** `20261214050000_remove_departments.sql` drops dependent
  policies/functions explicitly (no `CASCADE`) before dropping the department helper
  functions, column, and tables; it previously failed at the helper-function step because
  `department_managers_select_scoped` still depended on `manages_department`. Deploy with the
  normal workflow (`supabase db reset` locally, `supabase db push` for the linked project);
  employee/attendance/audit data is preserved.
- Administrative changes to profiles/settings are written to `audit_logs` by database triggers.
- Inactive/suspended employees lose access to application tables via RLS (including
  `employee_directory`; inactive users cannot read even their own directory row) and are shown a
  restricted-access screen in the app.

## Project structure

```
src/
  app/            routes: /login, /dashboard, /employees, /profile,
                  /attendance (+ history/dtr/adjustments), /github/activity,
                  /admin/github, /api/github/{webhook,callback,cron/reconcile}
  components/     ui/ (primitives), layout/ (shells), shared/ (states)
  modules/        auth, employees, attendance, github
  lib/            supabase/, permissions/, validation/, dates/, utils/
  types/          database.ts
supabase/         migrations/, seed.sql, tests/ (pgTAP)
tests/            unit/, integration/, e2e/
docs/github.md    GitHub App setup, operations, troubleshooting, secret rotation
```

## Testing

- `tests/unit/` — role predicates, Zod schemas (incl. rejection of privileged self-updates), timezone helpers, attendance duration/break/DTR calculations, correction validation; GitHub JWT/client (pagination, rate limits, 401 token refresh), webhook signature/handler security, normalization, idempotent processing (out-of-order, failure+retry, installation removal, repo rename), repository sync, reconciliation dedupe/partial failure, installation callback (replay/wrong-org), attribution rules.
- `tests/integration/` — session route resolution, redirect safety, profile activity gates, GitHub authorization predicates and webhook/cron session-bypass paths.
- `tests/e2e/` — login and attendance pages: unauthenticated redirects run anywhere; signed-in
  clock-in/out, break, DTR, and correction-review flows are `test.fixme` until a seeded local
  Supabase stack is wired into CI.
- `supabase/tests/rls_policies.sql` — direct database RLS tests (employee isolation, privilege
  escalation, manager organization-wide access, admin powers, inactive restrictions, anon deny).
- `supabase/tests/github_rls.sql` — M3 database tests: employee/manager/admin/inactive visibility for installations, deliveries, repositories, activities, and mappings; identity link duplicate rejection and attribution backfill via RPCs.
- `supabase/tests/attendance_rls.sql` — M2 database tests: employee clock workflow, duplicate and
  active-break rejection, break visibility, correction submit/approve/reject authorization,
  admin-read audit trail, inactive denial. Run both with `npm run db:test` against the local stack
  (requires Docker; they are not mocked).

## Environment variables

See `.env.example`. The service-role key is a secret: server-only, never exposed to the browser.

## Roadmap

- **M2** Attendance: DTR + manual check-in/out, breaks, corrections — implemented. Deferred
  without design commitments yet: QR attendance, per-employee shift schedules (required before
  any late/undertime/overtime rules), PDF/Excel DTR export, multiple shifts per day.
- **M3** GitHub App organization activity sync — implemented (mocked tests; real-installation verification pending deployment).
- **M4** AI accomplishments/reports + manager approvals
- **M5** Projects & analytics
