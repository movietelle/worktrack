# WorkTrack

WorkTrack is a private, single-organization web application for attendance (Daily Time Records),
employee/department management, GitHub development activity, AI-generated accomplishment reports,
and progress analytics.

**Current milestone: M1 — Foundation.** Authentication, employee profiles, departments, roles,
RLS authorization, reusable UI, and tests. Attendance/QR, GitHub, AI reports, and approvals are
planned for later milestones (see `src/modules/README.md`).

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript (strict)
- Supabase (PostgreSQL, Auth, Row Level Security, Edge Functions later)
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

Administrators then manage roles, departments, employment status, and department-manager
assignments from the Employees/Departments pages. Employees can only edit their own
name/display name/phone/job title — role, department, employee number, email, and employment
status are enforced by RLS + a database trigger.

## Scripts

| Command            | Description |
|--------------------|-------------|
| `npm run dev`      | Development server |
| `npm run build`    | Production build |
| `npm run lint`     | ESLint |
| `npm run typecheck`| TypeScript (strict, no emit) |
| `npm test`         | Vitest unit + integration tests |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase |
| `npm run db:test`  | pgTAP RLS tests (`supabase/tests/`) |
| `npm run db:types` | Regenerate DB types into `src/types/database.ts` |

## Database & security model (M1)

Tables: `organization_settings` (exactly one row, default timezone `Asia/Manila`),
`departments`, `profiles`, `department_managers`, `audit_logs`. There is no `tenant_id` —
WorkTrack serves one organization.

- RLS is enabled on every table with explicit grants/policies; `anon` has no access.
- Authorization helpers live in the private schema (`private.is_admin()`, `private.is_super_admin()`,
  `private.manages_department(uuid)`, …) as `SECURITY DEFINER` functions with pinned `search_path`,
  schema-qualified objects, and restricted `EXECUTE` grants.
- Roles: `super_admin`, `admin`, `manager`, `employee`. Managers are scoped to departments via
  `department_managers`. Only a super admin can grant/revoke `super_admin`; the last active
  super admin cannot be demoted or deactivated.
- Administrative changes to profiles/departments/settings/manager assignments are written to
  `audit_logs` by database triggers.
- Inactive/suspended employees lose access to application tables via RLS and are shown a
  restricted-access screen in the app.

## Project structure

```
src/
  app/            routes: /login, /dashboard, /employees, /departments, /profile
  components/     ui/ (primitives), layout/ (shells), shared/ (states)
  modules/        auth, employees, departments (+ planned modules)
  lib/            supabase/, permissions/, validation/, dates/, utils/
  types/          database.ts
supabase/         migrations/, seed.sql, tests/ (pgTAP)
tests/            unit/, integration/, e2e/
```

## Testing

- `tests/unit/` — role predicates, Zod schemas (incl. rejection of privileged self-updates), timezone helpers.
- `tests/integration/` — session route resolution, redirect safety, profile activity gates.
- `tests/e2e/` — login page rendering and unauthenticated redirects (Playwright).
- `supabase/tests/rls_policies.sql` — direct database RLS tests (employee isolation, privilege
  escalation, manager department scope, admin powers, inactive restrictions, anon deny). Run with
  `npm run db:test` against the local stack.

## Environment variables

See `.env.example`. The service-role key is a secret: server-only, never exposed to the browser.

## Roadmap

- **M2** Attendance: DTR, manual + QR check-in/out
- **M3** GitHub App organization activity sync
- **M4** AI accomplishments/reports + manager approvals
- **M5** Projects & analytics
