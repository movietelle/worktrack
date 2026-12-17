# Upstash Redis (optional)

WorkTrack uses [Upstash Redis](https://upstash.com/docs/redis/overall/getstarted) over the HTTP REST API (`@upstash/redis`). When `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are unset, every Redis-backed feature **fails open**: the app keeps working and reads/writes go straight to Supabase.

See `.env.example` for variable names. Credentials are **server-only**; never expose them to the browser.

## What Redis is used for

| Feature | Code | Behavior when Redis is missing |
| --- | --- | --- |
| Sign-in rate limiting | `src/lib/ratelimit.ts`, `src/modules/auth/actions.ts` | No limit; all login attempts go to Supabase Auth |
| Organization settings cache | `src/modules/attendance/organization-settings-cache.ts` | Every request loads `organization_settings` from Postgres |
| Employee directory lists | `src/modules/employees/employee-directory-cache.ts` | Lists are loaded from Postgres / `employee_directory` on each request |
| Settled past attendance rows | `src/modules/attendance/attendance-records-cache.ts` | Break rows are loaded from Postgres on every history/DTR/analytics read |

Attendance list queries still read `attendance_records` from Postgres under RLS. **Today's** row, anything **in progress**, and days with a **pending correction** never use Redis. For older settled days, record + breaks may be served from Redis (24h TTL, invalidated on clock/break/adjustment/ack writes).

## Caching details

- **Organization settings** — single JSON blob, TTL one hour (`ORGANIZATION_SETTINGS_CACHE_TTL_SECONDS`). Invalidated when managers or admins save work-hours settings (`invalidateOrganizationSettingsCache` after `update_organization_work_hours`).
- **Employee lists** — separate keys for manager-scoped and admin-scoped directory rows, TTL five minutes. Invalidated when employee admin actions change profiles (cache keys in `employee-directory-cache.ts`).

Helpers live in `src/lib/redis-cache.ts` (read/write/delete JSON, shared key prefix).

## Login rate limit

When configured, sign-in uses a **sliding window**: 10 attempts per client identifier per 15 minutes (`worktrack:login` prefix). Over-limit responses are handled in the login server action; they do not change Supabase Auth itself.

## Local development

Redis is optional for local dev. Unit tests mock or omit Redis where needed. To exercise caching locally, create an Upstash database, paste REST URL and token into `.env.local`, and restart `npm run dev`.

## Production notes

- Treat REST token rotation like any other secret: update Vercel (or host) env vars and redeploy.
- Redis outages should not block attendance or auth; worst case is extra Postgres reads and no login throttling until Redis is back.