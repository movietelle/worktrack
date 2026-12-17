<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

# WorkTrack

Single-organization internal app (Next.js 16.5.1 App Router, React 19, Supabase Postgres/Auth/RLS, Tailwind 4, Zod). No departments, no `tenant_id`. Full detail lives in `README.md`, `src/modules/README.md`, and `docs/github.md` — read those before changing attendance, roles, or GitHub sync.

## Commands (npm; no CI workflows in repo — verification is local)

```bash
npm run check        # biome check + oxlint (Biome linting is off; oxlint is the linter)
npm run typecheck    # tsc --noEmit
npm test             # Vitest: tests/unit + tests/integration only (see vitest.config.ts)
npx vitest run tests/unit/permissions.test.ts   # single test file
npm run test:e2e     # Playwright; auto-starts `next dev` on port 3100 unless PLAYWRIGHT_BASE_URL set
npm run build
npm run format       # biome format --write + import organization; format:check to verify only
```

Expect `check -> typecheck -> test` as the default verification chain. Add `test:e2e` for routing/auth changes and `db:test` for DB changes.

DB (needs Docker + Supabase CLI):

```bash
npm run db:start     # supabase start — API :54321, Studio :54323
npm run db:reset     # applies migrations + supabase/seed.sql
npm run db:test      # pgTAP in supabase/tests/ — real local stack, not mocked
npm run db:types     # regenerates src/types/database.ts — never hand-edit that file
```

Local setup: `cp .env.example .env.local`, fill anon/service keys from `supabase status` (`NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`), then `db:start`, `db:reset`, `npm run dev`. Auth signup is disabled (`supabase/config.jsonc`): accounts are provisioned in Studio/Admin API, and the DB trigger creates the `profiles` row as `employee`. Bootstrap the first super admin with SQL per `README.md`.

## Layout

- `src/app/(protected)/` — protected routes; `src/app/api/github/{webhook,callback,cron/reconcile}` are the only API routes.
- `src/modules/{auth,employees,attendance,github,slack,analytics}/` — business logic (queries/actions/validations per module). Planned modules in `src/modules/README.md` (accomplishments, reports, approvals, projects) do not exist yet — don't create stubs unless asked.
- `src/components/ui|layout|shared/` — custom Tailwind components; there is no shadcn/ui.
- `src/lib/supabase/{client,server,service,middleware,env}.ts`, `src/lib/{permissions,validation,dates,seo,redis,redis-cache,ratelimit}/`. Optional Upstash Redis: `docs/redis.md`.

## Next.js 16 quirks in this repo

- Session refresh lives in `src/proxy.ts` (Proxy, formerly Middleware) delegating to `updateSession` in `src/lib/supabase/middleware.ts`. Don't add a `middleware.ts`.
- `next.config.ts` enables `cacheComponents` + `partialPrefetching` and routes Tailwind through `@tailwindcss/turbopack` (no PostCSS config) — follow the local Next docs in `node_modules/next/dist/docs/` before using unfamiliar APIs.
- Private app SEO: only `/login` is indexable. Protected prefixes are listed literally in `next.config.ts` headers — keep that list in sync when adding public/protected routes.

## Auth, RLS, and clients — the usual footguns

- Two Supabase clients: per-request cached cookie client (`server.ts`, RLS as the signed-in user) and service-role (`service.ts`, bypasses RLS). Use service-role only server-side after an explicit authorization check, never from a Client Component, and never for normal attendance operations. It returns `null` when env is unconfigured; callers handle that.
- The proxy is optimistic routing only (`getClaims()`); real authorization is the protected layout + RLS. Never trust role/status from the client — always read `profiles`/DB.
- `SESSION_BYPASS_PREFIXES` in `middleware.ts` skips session checks only for `/api/github/webhook` and `/api/github/cron` (they verify HMAC/shared secret themselves). The GitHub callback is deliberately *not* bypassed — it requires a signed-in admin. Don't widen bypasses casually.
- Roles: `super_admin`, `admin`, `manager`, `employee`. Managers are org-wide for attendance but cannot read others' `profiles` rows (no email/phone/avatar); use the `employee_directory` view for names in manager attendance/DTR/dashboard queries. Inactive/suspended users lose table access via RLS, including getting no self-row from `employee_directory`. `anon` has no DB access.

## Attendance

- All writes go through transactional RPCs (`clock_in`, `clock_out`, `start_break`, `end_break`, `request_attendance_adjustment`, `approve_attendance_adjustment`, `reject_attendance_adjustment`). Server Actions validate with Zod, re-check the active actor, then call the RPC. Never write attendance tables directly, never use the browser clock — timestamps are DB `now()`, and `work_date` derives from `organization_settings.timezone` (default `Asia/Manila`) inside `clock_in()` (helpers: `src/lib/dates/timezone.ts`).
- Attendance tables are SELECT-only for `authenticated`; RLS + RPCs re-check actor/ownership/reviewer. One record per employee/day, one active break at a time; clock-out is blocked during a break. No QR/camera attendance and no per-employee schedules exist — don't invent late/undertime/overtime calculations. Duration math lives in `src/modules/attendance/calculations.ts`. Optional org-wide work hours (`/attendance/work-hours`, `update_organization_work_hours`) gate clock-in timing and early clock-out confirmation only when `work_hours_enforced` is true.
- Optional Redis also caches settled **past** attendance rows (record + breaks, excluding today/in-progress/pending correction) via `attendance-records-cache.ts`, with invalidation on attendance writes. `organization_settings` and employee directory lists use `organization-settings-cache.ts` and `employee-directory-cache.ts`.

## GitHub — see `docs/github.md`

- GitHub App only: no PATs, no GitHub OAuth. App JWTs and installation tokens are minted server-side in `src/modules/github/`, per operation, never stored or sent to the browser. All `GITHUB_*` vars and `SUPABASE_SERVICE_ROLE_KEY` are server-only secrets.
- Webhook route verifies HMAC over the raw body first (401 persists nothing), dedupes on `X-GitHub-Delivery`, persists, then processes via Next `after()`; cron (`/api/github/cron/reconcile`, Bearer secret, fails closed when unconfigured) drains retries. UI reads normalized tables (`dedupe_key` upserts), never raw payloads.
- Employee attribution is by immutable GitHub user ID, linked by an admin — never by email. Real-installation verification is still pending; tests mock GitHub (`tests/helpers/fake-github-store.ts`, mocked `fetch`). Don't claim live verification.

## Database

- Never edit an applied migration; add a new one. Local: `db reset`; remote: `supabase db push`. Regenerate types with `db:types` after schema changes (the generated file is excluded from Biome/oxlint).
- RLS is enabled on every table with explicit grants/policies; authorization helpers are `SECURITY DEFINER` functions in the `private` schema with pinned `search_path`. Profile/settings audit rows are written by DB triggers.

## Testing quirks

- Only unauthenticated Playwright cases run (redirect/login-render); signed-in flows have no e2e coverage until a seeded local Supabase stack is wired into CI.
- pgTAP suites need the local Supabase stack (`db:start`, then `db:test`).
- Validation: Zod schemas in `src/lib/validation/` (shared) or `<module>/validations/` (module-local).
