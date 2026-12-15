import type { GitHubClient } from "./client";
import { processPendingDeliveries } from "./process";
import { reconcileInstallation } from "./reconcile";
import type { GitHubStore } from "./store";
import { MAX_COMMITS_PER_REPO } from "./types";

export interface CronSummary {
  processed: number;
  ignored: number;
  failed: number;
  purgedPayloads: number;
  installations: number;
  reconciliations: Array<{
    installationId: number;
    status: string;
    repositories: number;
    activities: number;
    errors: string[];
  }>;
  skippedReason?: string;
}

/**
 * Scheduled maintenance run (invoked by Supabase Cron / pg_net or any
 * external scheduler with the cron secret):
 * 1. drain pending webhook deliveries,
 * 2. purge raw payloads beyond the retention window,
 * 3. reconcile each active installation (repo metadata + recent commits).
 */
export async function runGitHubCron(
  store: GitHubStore,
  client: GitHubClient | null,
  opts: {
    payloadRetentionDays?: number;
    reconciliationWindowDays?: number;
    maxCommitsPerRepo?: number;
    deliveryLimit?: number;
  } = {},
): Promise<CronSummary> {
  const drained = await processPendingDeliveries(
    store,
    opts.deliveryLimit ?? 50,
  );
  const purgedPayloads = await store.purgeOldPayloads(
    opts.payloadRetentionDays ?? 30,
  );

  const summary: CronSummary = {
    processed: drained.processed,
    ignored: drained.ignored,
    failed: drained.failed,
    purgedPayloads,
    installations: 0,
    reconciliations: [],
  };

  if (!client) {
    summary.skippedReason = "GitHub App is not configured";
    return summary;
  }

  const installations = await store.listActiveInstallations();
  summary.installations = installations.length;
  for (const installation of installations) {
    const outcome = await reconcileInstallation(client, store, installation, {
      windowDays: opts.reconciliationWindowDays ?? 7,
      maxCommitsPerRepo: opts.maxCommitsPerRepo ?? MAX_COMMITS_PER_REPO,
    });
    summary.reconciliations.push({
      installationId: installation.githubInstallationId,
      status: outcome.status,
      repositories: outcome.repositories,
      activities: outcome.activities,
      errors: outcome.errors,
    });
  }
  return summary;
}
