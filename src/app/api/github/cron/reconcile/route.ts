import { runGitHubCron } from "@/modules/github/cron";
import { createGitHubServerDeps } from "@/modules/github/server";
import { timingSafeSecretEquals } from "@/modules/github/verify";

/**
 * Scheduled reconciliation endpoint. Invoked by Supabase Cron (pg_cron +
 * pg_net) or any external scheduler with the shared cron secret in the
 * `Authorization: Bearer …` or `x-cron-secret` header. Fails closed when
 * GITHUB_CRON_SECRET is not configured.
 */
async function handle(request: Request) {
  const { config, store, client } = createGitHubServerDeps();
  if (!store) {
    return Response.json(
      { error: "Server is not configured" },
      { status: 503 },
    );
  }
  if (!config.cronSecret) {
    return Response.json(
      { error: "Cron secret is not configured" },
      { status: 503 },
    );
  }
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : null;
  const provided = bearer ?? request.headers.get("x-cron-secret");
  if (!timingSafeSecretEquals(provided, config.cronSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await runGitHubCron(store, client, {
    payloadRetentionDays: config.payloadRetentionDays,
    reconciliationWindowDays: config.reconciliationWindowDays,
  });
  return Response.json({ ok: true, ...summary });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
