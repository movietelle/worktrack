# Slack notifications

WorkTrack can post to Slack through **Incoming Webhooks** (server env vars only). See the product overview in [`README.md`](../README.md) and environment names in [`.env.example`](../.env.example).

Clock-in, clock-out, break start/end, and correction request/approve/reject post a message to one Slack channel (`SLACK_WEBHOOK_URL`, `src/modules/slack/` — config, message builder/sender, `after()` scheduling), called from the seven attendance actions in `src/modules/attendance/actions.ts` after the RPC succeeds. Hours acknowledgement is not notified.

GitHub push commits post to a second channel (`SLACK_GITHUB_WEBHOOK_URL`, `src/modules/slack/github.ts`): one message per push listing its new commits, sent from GitHub webhook processing in `src/modules/github/process.ts` after the activities are stored. Only commits not already recorded are sent, so redeliveries do not repeat; reconciliation backfill is never notified. Other GitHub activity (PRs, issues, releases) is not notified. Commit lines credit the commit author (username or name from the push payload), falling back to the pusher only when the payload has neither.

Delivery is best-effort: `after()` runs post-response and is not retried. A Slack outage drops the message (logged as `Slack notification failed for <kind>`) and never affects attendance. There is no queue or delivery log. Timestamps come from the RPC rows (database `now()`), rendered in `organization_settings.timezone`.

Status: unit-tested with mocked `fetch`; not yet verified against a real workspace.

## Setup

1. Create a channel in Slack (e.g. `#attendance`).
2. At [api.slack.com/apps](https://api.slack.com/apps), create an app from scratch in the workspace.
3. Enable **Incoming Webhooks**, add a webhook to the channel, and copy its URL.
4. Set it server-side (see `.env.example`; `SLACK_GITHUB_WEBHOOK_URL` for the commits channel) and redeploy:

   ```bash
   SLACK_WEBHOOK_URL=https://hooks.slack.com/services/T0000000000/B0000000000/xxxxxxxxxxxxxxxxxxxxxxxx
   ```

5. Clock in and confirm a message lands. The channel is fixed by the webhook; to post elsewhere, create a webhook for that channel and swap the env var.

Unset or invalid webhook URL disables that channel's notifications entirely (no queries, no scheduling). A failed commit notification is logged as `Slack GitHub notification failed` and does not affect webhook processing.

## Rotation

Regenerate the webhook in the Slack app settings, update `SLACK_WEBHOOK_URL`, redeploy.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| No messages | Env var unset/invalid, or deploy predates the change. Check logs for `Slack notification failed` |
| HTTP 404/410 | Webhook revoked or regenerated. Create a new one and update the env var |
| HTTP 429 | Slack rate limit. Message dropped; nothing queued |
| Wrong channel | Expected: channel is bound at webhook creation. Create a webhook for the right channel |

## Limitations

- One webhook = one channel. No per-team routing.
- Clock-out shows shift length including breaks.
