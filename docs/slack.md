# Slack attendance notifications

WorkTrack posts a message to one Slack channel whenever attendance changes: clock-in, clock-out, break start, break end, and correction request/approve/reject. Delivery uses a Slack **Incoming Webhook** (`src/modules/slack/`), scheduled with Next.js `after()` from the attendance Server Actions (`src/modules/attendance/actions.ts`) after the underlying RPC succeeds.

Status: implemented and unit-tested with a mocked `fetch`. Not yet verified against a real Slack workspace — real-webhook verification still has to be done once after deployment with the production URL.

## Architecture

| Piece | Where |
| --- | --- |
| Config | `src/modules/slack/config.ts` — reads `SLACK_WEBHOOK_URL` |
| Message building + sending | `src/modules/slack/notify.ts` — pure payload builder, POST with 5s timeout |
| Scheduling | `src/modules/slack/schedule.ts` — wraps the send in `after()` |
| Call sites | `src/modules/attendance/actions.ts` — the seven actions below |

Events notified (all seven): `clockInAction`, `clockOutAction`, `startBreakAction`, `endBreakAction`, `requestAdjustmentAction`, `approveAdjustmentAction`, `rejectAdjustmentAction`. Hours acknowledgement is not notified.

Key properties:

- **Best-effort.** `after()` runs after the response and is not retried. If Slack is down or slow, the message is dropped (logged server-side as `Slack notification failed for <kind>`) and attendance still succeeds — the employee always sees their normal success message. There is no delivery queue or retry cron.
- **DB timestamps only.** Messages use the timestamps returned by the attendance RPCs (database `now()`), rendered in `organization_settings.timezone`. The browser clock is never used.
- **Disabled by default.** With `SLACK_WEBHOOK_URL` unset or not a valid `https:` URL, every call site is a no-op — no extra queries, no `after()` registration.

Example messages:

- 🟢 *Ana Cruz* clocked in — Jan 5, 2026, 8:02 AM (Asia/Manila)
- ⚪ *Ana Cruz* clocked out — … · Shift length incl. breaks: 9h 00m
- ⏸️ *Ana Cruz* started a lunch break / ▶️ *Ana Cruz* ended a lunch break · Break length: 45m
- ✏️ *Ana Cruz* requested a correction — requested/original clock-in/out and reason
- ✅/❌ *Reviewer Name* approved/rejected a correction for *Ana Cruz* — reason and reviewer note

## Creating the webhook

1. In Slack, create a channel for attendance (e.g. `#attendance`).
2. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From scratch**, pick the workspace.
3. In the app settings, enable **Incoming Webhooks** and **Add New Webhook to Workspace**, choosing the attendance channel. Copy the webhook URL (`https://hooks.slack.com/services/...`).
4. Set it on the server (never in the repo or database):

   ```bash
   SLACK_WEBHOOK_URL=https://hooks.slack.com/services/T0000000000/B0000000000/xxxxxxxxxxxxxxxxxxxxxxxx
   ```

5. Deploy/redeploy so the server picks up the env var, then clock in and confirm a message lands in the channel. The channel is fixed by the webhook itself — to post elsewhere, create a webhook for that channel and swap the env var.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `SLACK_WEBHOOK_URL` | Incoming Webhook URL (server secret only). Empty/unset disables notifications |

## Rotation

Regenerate the webhook in the Slack app settings (Incoming Webhooks → regenerate), update `SLACK_WEBHOOK_URL` on the host, and redeploy. Messages attempted with the old URL during the switch fail silently (logged) — no attendance impact.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| No messages at all | `SLACK_WEBHOOK_URL` unset/invalid on the server, or the deploy predates the env change. Check server logs for `Slack notification failed` |
| HTTP 404/410 from Slack | Webhook was revoked or regenerated. Create a new webhook URL and update the env var |
| HTTP 429 | Slack rate limit on the webhook. Messages are dropped for that window; nothing is queued |
| Messages in the wrong channel | Expected for webhooks: the channel is bound at creation. Create a webhook for the correct channel |

## Known limitations

- Best-effort only: no retries, no delivery log in the database, no replay.
- One webhook = one channel. Per-department or per-team routing does not exist (there are no departments in WorkTrack).
- Clock-out messages show total shift length including breaks, since breaks are not re-queried for the notification.
