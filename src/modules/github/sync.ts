import type { GitHubClient } from "./client";
import type { GitHubStore } from "./store";
import type { InstallationRef } from "./types";

export interface SyncOutcome {
  ok: boolean;
  repositories: number;
  removed: number;
  error?: string;
  runId: string | null;
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > 1000 ? `${raw.slice(0, 999)}…` : raw;
}

/**
 * Synchronize the repositories visible to one installation. Keyed by
 * GitHub's immutable repository ID: renames update the same row,
 * repositories that disappear are marked removed (never deleted, so
 * historical activity keeps its reference). Safe to re-run.
 */
export async function syncInstallationRepositories(
  client: GitHubClient,
  store: GitHubStore,
  installation: InstallationRef,
  opts: { kind?: "repositories" | "manual"; actorId?: string | null } = {},
): Promise<SyncOutcome> {
  const runId = await store.createSyncRun({
    installationUuid: installation.uuid,
    kind: opts.kind ?? "repositories",
    status: "running",
    actorId: opts.actorId ?? null,
  });
  try {
    const repos = await client.listInstallationRepositories(
      installation.githubInstallationId,
    );
    await store.upsertRepositories(installation.uuid, repos);
    const removed = await store.markMissingRepositoriesRemoved(
      installation.uuid,
      repos.map((r) => r.githubRepositoryId),
    );
    await store.setInstallationSyncState(installation.uuid, "succeeded", null);
    await store.finishSyncRun(runId, "succeeded", null, {
      repositories: repos.length,
      removed,
    });
    return { ok: true, repositories: repos.length, removed, runId };
  } catch (error) {
    const message = errorMessage(error);
    await store
      .setInstallationSyncState(installation.uuid, "failed", message)
      .catch(() => undefined);
    await store
      .finishSyncRun(runId, "failed", message, {})
      .catch(() => undefined);
    return { ok: false, repositories: 0, removed: 0, error: message, runId };
  }
}
