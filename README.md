# WorkTrack

WorkTrack is an internal web app for a single organization: attendance and Daily Time Records (DTR), employee management, GitHub activity, and (later) AI accomplishment reports and analytics. There are no departments. Managers oversee attendance organization-wide; employees see only their own records.

Status: Attendance/DTR is live. GitHub App sync is implemented and tested against mocked GitHub responses; verification against a real installation is still pending. See [`docs/github.md`](docs/github.md). AI reports/approvals and projects are planned.

## Stack

- Next.js 16 (App Router), React 19, TypeScript (strict)
- Supabase: PostgreSQL, Auth, Row Level Security, Cron
- Tailwind CSS 4, custom components (no shadcn/ui)
- Zod, Vitest, Playwright
- Deployed on Vercel (frontend) and Supabase (backend)

## Prerequisites

- Node.js 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli/getting-started) and Docker, for the local stack

## Local setup

```bash
cp .env.example .env.local   # then fill in values from `supabase status`
npm install
npx supabase start           # local Postgres + Auth + Studio on :54321
npx supabase db reset        # applies migrations + supabase/seed.sql
npm run dev                  # http://localhost:3000
```

Copy the `anon key` and `service_role key` from `supabase status` into `.env.local`, with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`.

### Provisioning users

Create accounts in Supabase Auth (Studio, Authentication, Users, or the service-role Admin API). The `on_auth_user_created` trigger creates a matching `profiles` row with role `employee`. Role data in user metadata is ignored. If the trigger did not receive a first and last name (user metadata `first_name`/`last_name`), the profile starts nameless and the first sign-in redirects to `/onboarding`, where the employee must enter both names (phone optional) before any protected page or action is reachable.

Bootstrap the first super admin in the SQL editor:

```sql
update public.profiles
set role = 'super_admin'
where email = 'you@example.com';
```

After that, admins manage roles and employment status on the Employees page. Employees can edit only their own name and phone. Role, employee number, email, and employment status are enforced by RLS and a database trigger. Job title is derived from role: `IT Intern` for employees, `Manager` for manager and admin roles.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | oxlint (`lint:fix` to autofix) |
| `npm run format` | Biome format (write) |
| `npm run check` | Biome check plus oxlint |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit and integration tests |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase |
| `npm run db:test` | pgTAP RLS tests in `supabase/tests/` |
| `npm run db:types` | Regenerate DB types into `src/types/database.ts` |

## Attendance and DTR

Routes: `/attendance`, `/attendance/history`, `/attendance/dtr`, `/attendance/adjustments`. Managers and admins also get an organization-wide monitoring panel on `/attendance`.

Attendance is manual only. Employees clock in/out and start/end breaks from `/attendance`. There is no QR or camera attendance, and no tables, components, or routes for it.

All writes go through transactional RPCs (`clock_in`, `clock_out`, `start_break`, `end_break`, `request_attendance_adjustment`, `approve_attendance_adjustment`, `reject_attendance_adjustment`) that stamp times with the database `now()`. The browser clock is never used. `work_date` comes from `organization_settings.timezone` (default `Asia/Manila`) inside `clock_in()`. Helpers in `src/lib/dates/timezone.ts` handle DST through IANA rules.

Tables:

- `attendance_records`: one record per employee per workday. Multiple shifts per day are not supported yet.
- `attendance_breaks`: one active break at a time, non-overlapping, inside the attendance period. Clock-out is blocked during a break.
- `attendance_adjustments`: one pending correction per record, with the original timestamps snapshotted.

Worked duration is clock-out (or now) minus clock-in minus total break time, in `src/modules/attendance/calculations.ts`. Late, undertime, and overtime are not calculated, because there are no per-employee schedules yet. The DTR lists recorded days only; missing days are counted, not filled in.

Employees request corrections to their own records. Managers and admins review them organization-wide. Nobody approves their own request, managers cannot edit records directly, and a rejection changes nothing. An approval applies in one transaction and keeps the original values in the snapshot and `audit_logs`.

A forgotten clock-out shows as Incomplete on the next day, with no clock-out button (the panel offers "Clock in for today" and a prefilled correction link instead). Clocking in on a later day marks the stale day `incomplete` in `clock_in()` — no clock-out time is invented, the day stays correctable afterwards, and `clock_out`/`start_break`/`end_break` only act on `in_progress` records. A stale record with an active break is not auto-completed: the break must be ended first. There is no automatic clock-out job. An incomplete day's worked time is unknown (shown as "—" and excluded from totals) until a correction supplies a clock-out.

Managers and admins can acknowledge a completed day's hours, never their own. The acknowledgement (who, when) shows on attendance and DTR views and is cleared if an approved correction changes the hours. A monthly DTR can be printed only after every recorded day in that month is acknowledged. Managers and admins are exempt from that gate, which is enforced in both the DTR page and the print view.

RLS is on for all three tables, with SELECT-only grants for authenticated users. Every write is an RPC that re-checks the actor, ownership, and reviewer role. Inactive or suspended accounts cannot read or change attendance data. Clock events and adjustment decisions are written to `audit_logs`.

## GitHub integration

Routes: `/github/activity` (commit feed — employees see their own; managers and admins see all) and `/admin/github` (connection health and delivery logs for managers; install, sync, and identity mapping for admins). Both appear in the sidebar for managers and admins.

GitHub access is through a GitHub App only. App JWTs and installation tokens are minted server-side in `src/modules/github/`. No PATs, no GitHub OAuth, no GitHub secrets in the browser. Webhooks land in normalized tables with stable dedupe keys, so the UI never depends on raw payloads. Employees are linked to GitHub identities by immutable GitHub user ID, by an admin, never by email.

Setup, webhook handling, reconciliation, troubleshooting, and secret rotation are documented in [`docs/github.md`](docs/github.md).

## Database and security

Tables: `organization_settings` (one row, default timezone `Asia/Manila`), `profiles`, `audit_logs`, the three attendance tables, and the `github_*` tables (installations, repositories, identities and mappings, webhook deliveries, activities, sync runs, install states). There is no `tenant_id` and there are no departments.

- RLS is enabled on every table with explicit grants and policies. `anon` has no access.
- Authorization helpers (`private.is_admin()`, `private.is_super_admin()`, `private.is_manager()`, and so on) are `SECURITY DEFINER` functions in the private schema, with a pinned `search_path`, schema-qualified objects, and restricted `EXECUTE` grants.
- Roles: `super_admin` (full administration), `admin` (employee and attendance administration), `manager` (organization-wide attendance monitoring and correction review, no admin rights), `employee` (own profile, attendance, DTR, and corrections only). Only a super admin can grant or revoke `super_admin`, and the last active super admin cannot be demoted or deactivated.
- Managers cannot read other employees' `profiles` rows, so they never get email, phone, or avatar data. For names on attendance screens they use the `employee_directory` view, which exposes only `id`, `employee_number`, `first_name`, `last_name`, `job_title`, `role`, and `employment_status` for active employees. Manager attendance, DTR, correction, directory, and dashboard-count queries go through that view. Admins keep full profile access.
- Administrative changes to profiles and settings are written to `audit_logs` by database triggers.
- Inactive or suspended employees lose access to application tables through RLS, including `employee_directory` (they get no row, not even their own), and see a restricted-access screen.

One migration is worth knowing about: `20261214050000_remove_departments.sql` drops dependent policies and functions explicitly, without `CASCADE`, before dropping the department helpers, column, and tables. It exists because an earlier version of that migration failed at the helper step: `department_managers_select_scoped` still depended on `manages_department`. Deploy it with the normal workflow (`supabase db reset` locally, `supabase db push` for the linked project). Employee, attendance, and audit data is preserved.

## Project structure

```
src/
  app/            routes: /login, /dashboard, /employees, /profile,
                  /attendance (+ history/dtr/adjustments), /analytics, /github/activity,
                  /admin/github, /api/github/{webhook,callback,cron/reconcile}
  components/     ui/ (primitives), layout/ (shells), shared/ (states)
  modules/        auth, employees, attendance, github, slack, analytics
  lib/            supabase/, permissions/, validation/, dates/, utils/
  types/          database.ts
supabase/         migrations/, seed.sql, tests/ (pgTAP)
tests/            unit/, integration/, e2e/
docs/github.md    GitHub App setup, operations, troubleshooting, secret rotation
docs/slack.md     Slack webhook setup and troubleshooting
```

Module rules are in [`src/modules/README.md`](src/modules/README.md).

## Testing

- `tests/unit/`: role predicates, Zod schemas, timezone helpers, attendance and DTR calculations, correction validation, plus GitHub JWT/client, webhook signing and handling, normalization, idempotent processing, sync, reconciliation, the install callback, and attribution.
- `tests/integration/`: session route resolution, redirect safety, profile activity gates, GitHub authorization and webhook/cron session bypass.
- `tests/e2e/`: login and attendance pages. Unauthenticated redirects run anywhere; signed-in flows have no e2e coverage until a seeded local Supabase stack is wired into CI.
- `supabase/tests/rls_policies.sql`, `attendance_rls.sql`, `github_rls.sql`: pgTAP tests against the local stack. Run them with `npm run db:test`. They need Docker and are not mocked.

## SEO and crawling

WorkTrack is private, so search engines should only ever see `/login`. Authenticated pages and `/api/*` routes are `noindex` (metadata in `src/lib/seo/site.ts`, plus an `X-Robots-Tag` header from `next.config.ts`) and disallowed in `robots.txt`. `sitemap.xml` lists only `/login`. The login page has a canonical URL, which consolidates `/login?next=...` variants.

Set `NEXT_PUBLIC_SITE_URL` to the production origin (see `.env.example`). It feeds `metadataBase`, canonical and Open Graph URLs, `robots.txt`, and `sitemap.xml`. Without it, canonicals fall back to `VERCEL_URL` on Vercel previews and `http://localhost:3000` locally.

## Environment variables

See `.env.example`. The service-role key is a secret. It stays server-side and is never exposed to the browser.

## Roadmap

- Attendance: done. Deferred: QR attendance, per-employee schedules (needed before any late/undertime/overtime rules), PDF/Excel DTR export, multiple shifts per day.
- GitHub sync: done, mocked tests only. Real-installation verification is pending deployment with real credentials.
- AI accomplishment reports and manager approvals.
- Analytics (`/analytics`): done for attendance and GitHub activity. Project analytics waits on projects.
