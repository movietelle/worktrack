# GitHub App integration

WorkTrack reads the organization's GitHub repositories through a GitHub App (never personal access tokens) and stores commits, pull requests, reviews, issues, comments, and releases in normalized tables. Analytics at `/analytics` and the activity feed at `/github/activity` read these normalized tables, not raw webhook payloads. New commits from push webhooks are also posted to Slack when `SLACK_GITHUB_WEBHOOK_URL` is set (see [`docs/slack.md`](slack.md)).

Status: implemented and tested against mocked GitHub responses. Not yet verified against a real GitHub App installation. See [Deployment requirements](#deployment-requirements) and the status table in [`README.md`](../README.md).

## Architecture

| Piece | Where |
| --- | --- |
| App JWT (RS256) and installation tokens | `src/modules/github/jwt.ts`, `client.ts` (server-only) |
| Webhook verification and normalization | `verify.ts`, `normalize.ts` |
| Ingestion and async processing | `github_webhook_deliveries` table (the queue), `process.ts`, `webhook-handler.ts`. The route persists the delivery, acks, and schedules processing with Next.js `after()` |
| Repository sync | `sync.ts`, keyed by stable GitHub repository ID |
| Reconciliation | `reconcile.ts`, `cron.ts`, driven by `/api/github/cron/reconcile` |
| Installation callback | `install.ts`, `/api/github/callback` |
| Persistence (service role) | `store.ts` (`SupabaseGitHubStore`) |
| UI queries and actions | `queries.ts` (RLS client), `actions.ts` (admin server actions and RPCs) |
| Admin UI | `/admin/github`; employee view at `/github/activity` |

Privileged work runs server-side, either with the service-role client or through SECURITY DEFINER RPCs that re-check the actor is an active administrator. GitHub credentials, private keys, webhook secrets, and installation tokens never reach the browser.

- `GITHUB_APP_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET` are server env vars only.
- Installation tokens are minted per operation (lifetime at most 1 hour), kept in memory for the request, and never stored.
- Raw webhook payloads are stored in `github_webhook_deliveries`, readable by active admins only, and blanked by the retention purge (`GITHUB_PAYLOAD_RETENTION_DAYS`, default 30).

### Webhook reliability

1. The signature (`X-Hub-Signature-256`, HMAC-SHA256 over the raw body, timing-safe comparison) is checked first. A missing or invalid signature gets a 401 and nothing is persisted.
2. The delivery is inserted with GitHub's delivery ID as the dedupe key (`X-GitHub-Delivery`). Redeliveries return `200 {duplicate:true}`.
3. Processing runs async via `after()`. The cron drain retries anything left in `received` or `failed` (up to 3 attempts). Failures record `last_error` and the attempt count, and can be retried from Admin, GitHub integration, Webhook deliveries. Retries are idempotent: activity upserts key on `dedupe_key`, so replays do not duplicate rows.
4. Out-of-order deliveries are safe. Activity is keyed by GitHub object IDs, not arrival order.

### Repository synchronization

- Repositories are upserted by immutable GitHub repository ID. A rename updates the same row. A repository that disappears is marked `removed_at` and sync-disabled, never deleted, so history is kept.
- Pagination follows the `Link` header at `per_page=100`.
- Rate limits (`x-ratelimit-remaining: 0`, `retry-after`) produce a distinct error on the sync run and installation. A 401 (expired token or permission change) triggers one token refresh and retry.
- Admins toggle sync per repository on the GitHub integration page. Disabled, archived, and removed repositories are skipped by reconciliation.

### Reconciliation

Hourly (SQL below), the cron endpoint:

1. drains pending deliveries,
2. purges webhook payloads older than the retention window,
3. for each active installation, refreshes repository metadata and backfills commits and pull requests from the last `GITHUB_RECONCILIATION_WINDOW_DAYS` days (default 30, capped at 100 commits and 100 pull requests per repo). Open pull requests are always included; recently updated closed pull requests are included when their `updated_at` falls in the window. Existing commit rows whose stored attribution disagrees with the API author are corrected in place.

Backfilled commits use the same dedupe keys as push webhooks, so they never duplicate delivered activity. A failing repository produces a `partial` run instead of aborting the rest.

### Employee attribution

- Activity stores GitHub's immutable user ID. Usernames are display snapshots and follow renames.
- Admins link employees to GitHub identities (user ID plus username) under Admin, GitHub integration, Employee identity mapping. The `set_employee_github_identity` RPC enforces one-to-one mapping with unique constraints, backfills attribution for existing activity, and writes an `audit_logs` row. Unlinking returns the activity to unattributed. It stays visible to admins and managers. Activity is never matched by email.
- Employees cannot claim identities. They see their own attributed commits (10 most recent) at `/github/activity`. Managers get read-only, organization-wide monitoring. Only admins and super admins configure.

## Creating the GitHub App

1. Go to Settings, Developer settings, GitHub Apps, New GitHub App (or your user settings for a personal test org).
2. Fill in:
   - Webhook URL: `https://<your-app-domain>/api/github/webhook`
   - Webhook secret: a long random value, also set as `GITHUB_WEBHOOK_SECRET`.
   - Setup URL: `https://<your-app-domain>/api/github/callback`. GitHub redirects here after installation with `installation_id`, `setup_action`, and the `state` we issued.
   - "Where can this GitHub App be installed?": "Only on this account" for the organization deployment.
3. Repository permissions, read-only:
   - Contents (commit listing during reconciliation)
   - Issues
   - Pull requests
   - Metadata (mandatory; needed to list repositories)
4. Webhook events: Push, Pull request, Pull request review, Issues, Issue comments, Release, Installation, Installation repositories, Repository. `ping` is acknowledged and ignored.
5. Create the app, generate a private key (download the PEM once), and note the numeric App ID.
6. Install the app on the organization, on selected repositories or all of them. Prefer starting from WorkTrack (Admin, GitHub integration, Install GitHub App). That path issues a one-time `state`, stored as a SHA-256 hash with a 15-minute expiry, which the callback validates before accepting anything.

No GitHub OAuth flow is used. Employees never sign in with GitHub.

## Environment variables

See `.env.example`. All of these are server-side only.

| Variable | Purpose |
| --- | --- |
| `GITHUB_APP_ID` | Numeric GitHub App ID (JWT issuer) |
| `GITHUB_APP_PRIVATE_KEY` | PEM private key. `\n` escapes are normalized |
| `GITHUB_WEBHOOK_SECRET` | Shared secret for webhook HMAC verification |
| `GITHUB_CRON_SECRET` | Bearer secret for `/api/github/cron/reconcile` |
| `GITHUB_ORG_LOGIN` | Expected installation owner. Callbacks for other orgs are rejected |
| `GITHUB_APP_SLUG` / `GITHUB_APP_INSTALL_URL` | Install URL construction, `{state}` placeholder supported. Prefer the slug URL (`/apps/<slug>/installations/new`, from your app's settings URL). The org-settings fallback URL can 404 |
| `GITHUB_PAYLOAD_RETENTION_DAYS` | Raw payload retention, default 30 |
| `GITHUB_RECONCILIATION_WINDOW_DAYS` | Reconciliation look-back, default 30 |
| `GITHUB_API_BASE_URL` | GitHub API base URL override, default `https://api.github.com` |

Local development and tests do not need these. The app reports "not configured" and tests use mocked GitHub responses (`tests/helpers/fake-github-store.ts`, mocked `fetch`).

## Deployment requirements

1. Apply migrations with `supabase db push`. Never edit applied migrations.
2. Set the env vars above on the host (Vercel), never in the database or the repo.
3. Deploy, and confirm GitHub can reach `/api/github/webhook`: send a test "ping" and check for a 200 under GitHub App, Advanced, Recent Deliveries.
4. Schedule reconciliation with Supabase Cron (needs `pg_cron` and `pg_net`, available on hosted Supabase). Store the cron secret in Vault, then:

   ```sql
   select cron.schedule(
     'worktrack-github-reconcile',
     '0 * * * *',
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

5. Install the app from Admin, GitHub integration, and confirm the overview shows the organization and a successful sync. This is the first time real GitHub integration is exercised.

There are no Edge Functions to deploy. Privileged GitHub work runs in Next.js route handlers and server actions, in the same deployment as the rest of the app.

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
| --- | --- |
| Webhook 401 | Signature mismatch: the secret differs from the GitHub App setting, or a proxy re-serialized the JSON body. Verification runs on the raw body |
| Webhook 500 "not configured" | `GITHUB_WEBHOOK_SECRET` missing on the server |
| Callback "invalid state" | State expired (over 15 min), already consumed (double redirect or replay), or the install was started from GitHub's UI instead of WorkTrack's button. Start again from Admin, GitHub integration |
| Callback "wrong organization" | `GITHUB_ORG_LOGIN` does not match the installation's account |
| "GitHub App credentials are not configured" | `GITHUB_APP_ID` or `GITHUB_APP_PRIVATE_KEY` missing, or the PEM is malformed. Use real newlines or `\n` escapes, with no surrounding quotes |
| Sync shows a rate-limit error | GitHub App installation limits hit. The error is recorded, and the next cron or manual sync retries. Reduce the repository count or wait for the reset |
| Installation suspended or removed in UI | The app was suspended or uninstalled on GitHub. Reinstall from the org's GitHub Apps settings or WorkTrack's Reconnect button. Repositories are marked removed and history is kept |
| Activity unattributed | The actor's GitHub user ID is not linked to an employee. An admin links by ID under Admin, GitHub integration; attribution backfills automatically |
| Cron returns 503 | `GITHUB_CRON_SECRET` is not set on the server. The endpoint fails closed |

## Secret rotation

- Webhook secret: generate a new value, set it in the GitHub App settings and in `GITHUB_WEBHOOK_SECRET`, deploy. Deliveries signed with the old secret during the switch will 401 and GitHub will redeliver them. Replay failures from the admin page afterwards.
- App private key: generate a new private key in the GitHub App settings (old keys stop working), update `GITHUB_APP_PRIVATE_KEY`, redeploy. App JWTs live at most 10 minutes and installation tokens are never persisted, so nothing else needs rotating.
- Cron secret: update Vault and `GITHUB_CRON_SECRET` together.

## Authorization summary

| Capability | super_admin / admin | manager | employee |
| --- | --- | --- | --- |
| Install and configure, sync toggles, retries | Yes | No | No |
| Identity mapping (link/unlink) | Yes | No | No |
| Raw webhook deliveries, install states, sync runs | Yes (admins) | No | No |
| Repositories and all activity (monitoring) | Yes | Yes, read-only | No |
| Repository names only (`repository_directory` view) | Yes | Yes | Yes, names only |
| Own attributed activity | Yes | Yes | Yes |

Enforced by RLS and RPC checks in the database, mirrored by UI gating. Never by the frontend alone. Inactive or suspended accounts lose access even if their role would otherwise qualify.

## Known limitations

- Reconciliation backfills commits only. Pull requests and issues missed while webhooks were down are not backfilled. Webhooks are the primary path.
- Push commits are attributed to the commit author (by GitHub user ID when the payload carries one, otherwise by resolving the author's username against known identities). The pusher is never credited for someone else's commit; unresolved authors stay unattributed.
- One installation is expected (single-organization app). Additional installations are stored, but the UI surfaces the most recent one.
- Real-GitHub verification (install, webhook, sync against an actual organization) still has to be done once after deployment with real credentials. Automated tests mock all GitHub responses.
