# GitHub App integration (M3)

WorkTrack connects to the organization's GitHub repositories through a
**GitHub App** (never personal access tokens). Repository metadata and
activity (commits, pull requests, reviews, issues, comments, releases)
are synchronized into normalized tables that future milestones (M4
accomplishment reports) can consume without depending on raw webhook
payloads.

> Status: implemented against mocked GitHub responses in automated
> tests. **Not yet verified against a real GitHub App installation** —
> see "Deployment requirements" below.

## Architecture

| Piece | Where |
|---|---|
| App JWT (RS256) + installation tokens | `src/modules/github/jwt.ts`, `client.ts` (server-only) |
| Webhook verification + normalization | `verify.ts`, `normalize.ts` |
| Durable ingestion + async processing | `github_webhook_deliveries` table (the queue), `process.ts`, `webhook-handler.ts`; the route acks after persisting and schedules processing with Next.js `after()` |
| Repository sync | `sync.ts` (keyed by stable GitHub repository ID) |
| Reconciliation | `reconcile.ts` + `cron.ts`, driven by `/api/github/cron/reconcile` |
| Installation callback | `install.ts` + `/api/github/callback` |
| Persistence (service role) | `store.ts` (`SupabaseGitHubStore`) |
| UI queries/actions | `queries.ts` (RLS client), `actions.ts` (admin server actions/RPCs) |
| Admin UI | `/admin/github`, employee view `/github/activity` |

Privileged operations run server-side with the service-role client or
through SECURITY DEFINER RPCs that re-check the actor is an active
administrator. GitHub credentials, private keys, webhook secrets, and
installation tokens never reach the browser:

- `GITHUB_APP_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET` are server env
  vars only.
- Installation access tokens are minted per operation (≤1h lifetime),
  cached only in memory for the request, and never stored.
- Raw webhook payloads live in `github_webhook_deliveries`, readable by
  active admins only, and are blanked by the retention purge
  (`GITHUB_PAYLOAD_RETENTION_DAYS`, default 30).

### Webhook reliability

1. The signature (`X-Hub-Signature-256`, HMAC-SHA256 over the *raw*
   body, timing-safe comparison) is verified first; invalid or missing
   signatures are rejected with 401 and nothing is persisted.
2. The delivery is inserted deduplicated by GitHub's delivery ID
   (`X-GitHub-Delivery`); redeliveries get `200 {duplicate:true}`.
3. Processing is asynchronous (`after()`), then the cron drain picks up
   anything left `received`/`failed` (up to 3 attempts). Failures record
   `last_error` + attempt count on the delivery and can be retried from
   **Admin → GitHub integration → Webhook deliveries** (idempotent —
   activity upserts key on `dedupe_key`, so replays never duplicate).
4. Out-of-order deliveries are safe: activity is keyed by GitHub object
   IDs, not arrival order.

### Repository synchronization

- Repositories are upserted by immutable GitHub repository ID, so
  renames update the same row; repositories that disappear are marked
  `removed_at` (and sync-disabled), never deleted, preserving history.
- Pagination follows the `Link` header at `per_page=100`.
- Rate limits (`x-ratelimit-remaining: 0` / `retry-after`) surface as a
  distinct error recorded on the sync run/installation; a 401 (expired
  token or permission change) triggers exactly one token refresh+retry.
- Admins can toggle sync per repository (**Admin → GitHub
  integration**); disabled/archived/removed repositories are skipped by
  reconciliation.

### Reconciliation

Scheduled every 15 minutes (see SQL below), the cron endpoint:

1. drains pending deliveries,
2. purges webhook payloads older than the retention window,
3. for each active installation: refreshes repository metadata, then
   backfills commits from the last `GITHUB_RECONCILIATION_WINDOW_DAYS`
   days (default 7, capped at 10 commits/repo — fetched with a single
   `per_page=10` request per repo to bound GitHub API and Supabase usage).
   Commit activities use
   the same dedupe keys as push webhooks, so backfill never duplicates
   webhook-delivered activity. Per-repository failures produce a
   `partial` run instead of aborting everything.

### Employee attribution

- Activity stores GitHub's **immutable user ID**; usernames are display
  snapshots that follow renames.
- Administrators link employees to GitHub identities by user ID +
  username at **Admin → GitHub integration → Employee identity
  mapping**. The database enforces one-to-one mapping (`set_employee_github_identity`
  RPC, unique constraints), backfills attribution for existing
  activity, and writes an `audit_logs` row. Unlinking returns activity
  to *unattributed* (still visible to admins/managers, never auto-matched
  by email).
- Employees cannot claim identities themselves; they see only their own
  attributed commits (the 10 most recent) at `/github/activity`. Managers
  get read-only, organization-wide monitoring. Only admins/super admins
  configure.

## Creating the GitHub App

1. Go to the organization's **Settings → Developer settings → GitHub
   Apps → New GitHub App** (or user settings for a personal test org).
2. Fill in:
   - **Webhook URL**: `https://<your-app-domain>/api/github/webhook`
   - **Webhook secret**: a long random value (also set as
     `GITHUB_WEBHOOK_SECRET`).
   - **Setup URL**: `https://<your-app-domain>/api/github/callback`
     (GitHub redirects here after installation with
     `installation_id`, `setup_action`, and the `state` we issued).
   - **Where can this GitHub App be installed?** "Only on this account"
     for the organization deployment.
3. Repository permissions (read-only — the minimum needed):
   - **Contents: Read-only** (commit listing during reconciliation)
   - **Issues: Read-only**
   - **Pull requests: Read-only**
   - **Metadata: Read-only** (mandatory; repository/instance listing)
4. Subscribe to webhook events: **Push, Pull request, Pull request
   review, Issues, Issue comments, Release, Installation, Installation
   repositories, Repository**. (These are exactly the events the
   processor handles; `ping` is acknowledged and ignored.)
5. Create the app, then **Generate a private key** (download the PEM
   once) and note the numeric **App ID**.
6. Install the app on the organization (select repositories or "All
   repositories"). Better: start from WorkTrack (**Admin → GitHub
   integration → Install GitHub App**), which issues a one-time,
   single-use `state` (stored only as a SHA-256 hash, 15-minute expiry)
   that the callback validates before accepting anything.

No GitHub OAuth flow is used; employees never sign in with GitHub.

## Environment variables

See `.env.example`. Required for real operation (all server-side):

| Variable | Purpose |
|---|---|
| `GITHUB_APP_ID` | Numeric GitHub App ID (JWT issuer) |
| `GITHUB_APP_PRIVATE_KEY` | PEM private key (`\n` escapes are normalized) |
| `GITHUB_WEBHOOK_SECRET` | Shared secret for webhook HMAC verification |
| `GITHUB_CRON_SECRET` | Bearer secret for `/api/github/cron/reconcile` |
| `GITHUB_ORG_LOGIN` | Expected installation owner; callbacks for other orgs are rejected |
| `GITHUB_APP_SLUG` / `GITHUB_APP_INSTALL_URL` | Install URL construction (`{state}` placeholder supported). The slug URL (`/apps/<slug>/installations/new`) is preferred — the org-settings fallback URL can 404 for the install flow, so set the slug (visible in your app's settings URL) |
| `GITHUB_PAYLOAD_RETENTION_DAYS` | Raw payload retention (default 30) |
| `GITHUB_RECONCILIATION_WINDOW_DAYS` | Reconciliation look-back (default 7) |

Ordinary tests and local development **do not** require these values:
the app reports "not configured" and the test suite uses mocked GitHub
responses (`tests/helpers/fake-github-store.ts`, mocked `fetch`).

## Deployment requirements

1. Apply migrations: `supabase db push` (adds the M3 tables, RLS
   policies, and RPCs). Never edit applied migrations.
2. Set the environment variables above on the hosting platform
   (Vercel) — never in the database or the repo.
3. Deploy the app; confirm `/api/github/webhook` is reachable by
   GitHub and returns 200 for a test "ping" delivery (GitHub App →
   Advanced → Recent Deliveries).
4. Schedule reconciliation with Supabase Cron (requires the `pg_cron`
   and `pg_net` extensions, available on hosted Supabase). Store the
   cron secret in Vault, then:

   ```sql
   select cron.schedule(
     'worktrack-github-reconcile',
     '*/15 * * * *',
     $$
     select net.http_post(
       url := 'https://<your-app-domain>/api/github/cron/reconcile',
       headers := jsonb_build_object(
         'Authorization',
         'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_cron_secret')
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```

5. Install the app from **Admin → GitHub integration** and confirm the
   overview shows the organization and a successful sync. This is the
   first point at which real GitHub integration is actually exercised.

There are no separate Edge Functions to deploy: privileged GitHub work
runs in Next.js route handlers/server actions (existing server-side
infrastructure), keeping one deployment unit.

## Local development with mocked responses

```bash
npm test          # unit/integration tests incl. mocked GitHub API
npm run db:test   # pgTAP (needs supabase start / Docker)
```

To exercise the webhook endpoint locally, sign a payload yourself:

```bash
BODY='{"zen":"test"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" | sed 's/^.*= //')
curl -i -X POST http://localhost:3000/api/github/webhook \
  -H 'Content-Type: application/json' \
  -H "X-Hub-Signature-256: sha256=$SIG" \
  -H 'X-GitHub-Delivery: local-test-1' \
  -H 'X-GitHub-Event: ping' \
  -d "$BODY"
```

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Webhook 401 | Signature mismatch: secret differs from the GitHub App setting, or a proxy re-serialized the JSON body. Verification runs on the raw body. |
| Webhook 500 "not configured" | `GITHUB_WEBHOOK_SECRET` missing on the server. |
| Callback "invalid state" | State expired (>15 min), was already consumed (double redirect/replay), or installation was started from GitHub's own UI instead of WorkTrack's button. Start again from Admin → GitHub integration. |
| Callback "wrong organization" | `GITHUB_ORG_LOGIN` doesn't match the installation's account. |
| "GitHub App credentials are not configured" | `GITHUB_APP_ID`/`GITHUB_APP_PRIVATE_KEY` missing or the PEM is malformed (keep real newlines or `\n` escapes; no surrounding quotes). |
| Sync shows rate-limit error | GitHub App installation limits hit; the error is recorded and the next cron/manual sync retries. Reduce repository count or wait for reset. |
| Installation suspended/removed in UI | Someone suspended/uninstalled the app on GitHub; reinstall from the org's GitHub Apps settings or WorkTrack's Reconnect button. Repos are marked removed, history is kept. |
| Activity unattributed | The actor's GitHub user ID is not linked to an employee. Admins link by ID at Admin → GitHub integration; attribution backfills automatically. |
| Cron returns 503 | `GITHUB_CRON_SECRET` not set on the server (endpoint fails closed). |

## Secret rotation

- **Webhook secret**: generate a new value, set it in the GitHub App
  settings and `GITHUB_WEBHOOK_SECRET`, deploy. Deliveries signed with
  the old secret during the switch window will 401 and GitHub will
  redeliver them; replay any failures from the admin page afterwards.
- **App private key**: in the GitHub App settings choose "Generate a
  new private key" (old keys stop working), update
  `GITHUB_APP_PRIVATE_KEY`, redeploy. App JWTs are short-lived (≤10 min)
  and installation tokens are never persisted, so nothing else needs
  rotation.
- **Cron secret**: update Vault + `GITHUB_CRON_SECRET` together.

## Authorization summary

| Capability | super_admin/admin | manager | employee |
|---|---|---|---|
| Install/configure, sync toggles, retries | ✅ | ❌ | ❌ |
| Identity mapping (link/unlink) | ✅ | ❌ | ❌ |
| Raw webhook deliveries, install states, sync runs | ✅ (admins) | ❌ | ❌ |
| Repositories + all activity (monitoring) | ✅ | ✅ read-only | ❌ |
| Own attributed activity | ✅ | ✅ | ✅ |

Enforced by RLS + RPC checks in the database, mirrored by UI gating —
never by the frontend alone. Inactive/suspended accounts lose access
even if their role would otherwise qualify.

## Known limitations

- Reconciliation backfills **commits** only; pull requests/issues missed
  while webhooks were down are not backfilled (activity remains correct
  going forward once webhooks flow). Webhook delivery is the primary
  path.
- Push attribution prefers the commit author's GitHub username when
  present in the payload, otherwise the push sender.
- One GitHub App installation is expected (single-organization app);
  additional installations are stored but the UI surfaces the most
  recent one.
- Real-GitHub verification (install → webhook → sync against an actual
  organization) still needs to be performed once after deployment with
  real credentials; automated tests mock all GitHub responses.
