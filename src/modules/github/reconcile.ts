import type { GitHubClient } from "./client";
import { mapWithConcurrency } from "./concurrency";
import { normalizeApiCommit } from "./normalize";
import type { ActivityInsertRow, GitHubStore } from "./store";
import { syncInstallationRepositories } from "./sync";
import { type InstallationRef, MAX_COMMITS_PER_REPO } from "./types";

export interface ReconcileOutcome {
  ok: boolean;
  status: "succeeded" | "partial" | "failed";
  repositories: number;
  activities: number;
  errors: string[];
  runId: string | null;
}

export interface ReconcileOptions {
  /** Look-back window in days (default 7). */
  windowDays?: number;
  /** Hard cap on commits fetched per repository (default 10). */
  maxCommitsPerRepo?: number;
  actorId?: string | null;
  now?: Date;
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > 500 ? `${raw.slice(0, 499)}…` : raw;
}

/**
 * Reconciliation: refresh repository metadata, then backfill recent
 * commits for sync-enabled repositories within a bounded window. Commit
 * activities use the same dedupe keys as push webhooks, so anything a
 * webhook already delivered is not duplicated. Per-repository failures
 * are collected (partial status) instead of aborting the whole run.
 */
export async function reconcileInstallation(
  client: GitHubClient,
  store: GitHubStore,
  installation: InstallationRef,
  opts: ReconcileOptions = {},
): Promise<ReconcileOutcome> {
  const runId = await store.createSyncRun({
    installationUuid: installation.uuid,
    kind: "reconciliation",
    status: "running",
    actorId: opts.actorId ?? null,
  });

  const errors: string[] = [];
  let activities = 0;
  let repoCount = 0;

  const sync = await syncInstallationRepositories(client, store, installation, {
    kind: "repositories",
    actorId: opts.actorId ?? null,
  });
  if (!sync.ok && sync.error) {
    errors.push(`Repository sync failed: ${sync.error}`);
  }

  const windowDays = opts.windowDays ?? 7;
  const maxCommits = opts.maxCommitsPerRepo ?? MAX_COMMITS_PER_REPO;
  const now = opts.now ?? new Date();
  const sinceIso = new Date(
    now.getTime() - windowDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  let repos: Awaited<ReturnType<GitHubStore["listEnabledRepositories"]>> = [];
  try {
    repos = await store.listEnabledRepositories(installation.uuid);
  } catch (error) {
    errors.push(`Listing repositories failed: ${errorMessage(error)}`);
  }
  repoCount = repos.length;

  // Run-wide caches: identity upserts and employee lookups are shared
  // across repositories instead of repeating per repo.
  const employeeCache = new Map<number, string | null>();
  const seenActors = new Set<number>();

  let succeededRepos = 0;
  // Repositories are independent (same dedupe keys/upserts), so fetch with
  // bounded concurrency instead of one round-trip chain per repository.
  // The shared actor caches are only mutated between awaits; a rare
  // concurrent miss repeats an idempotent upsert/lookup, never corrupts.
  const repoOutcomes = await mapWithConcurrency(
    repos,
    5,
    async (
      repo,
    ): Promise<
      { ok: true; activities: number } | { ok: false; error: string }
    > => {
      try {
        const commits = await client.listRecentCommits(
          installation.githubInstallationId,
          repo.ownerLogin,
          repo.name,
          { sinceIso, maxCommits },
        );
        const drafts = commits.map((commit) =>
          normalizeApiCommit(
            commit,
            repo.githubRepositoryId,
            installation.githubInstallationId,
          ),
        );
        // Skip commits already stored (most hourly runs find none new):
        // no identity writes or activity upserts for known dedupe keys.
        const existingKeys = await store.listExistingActivityKeys(
          drafts.map((d) => d.dedupeKey),
        );
        const rows: ActivityInsertRow[] = [];
        for (const draft of drafts) {
          if (existingKeys.has(draft.dedupeKey)) continue;
          const hasActor =
            draft.githubActorId !== null && Boolean(draft.githubUsername);
          let employeeId: string | null = null;
          if (hasActor && draft.githubActorId !== null) {
            const actorId = draft.githubActorId;
            if (!seenActors.has(actorId)) {
              seenActors.add(actorId);
              await store.upsertIdentity(
                actorId,
                draft.githubUsername as string,
              );
            }
            if (!employeeCache.has(actorId)) {
              employeeCache.set(
                actorId,
                await store.findEmployeeIdByGitHubId(actorId),
              );
            }
            employeeId = employeeCache.get(actorId) ?? null;
          }
          rows.push({
            dedupe_key: draft.dedupeKey,
            activity_type: draft.activityType,
            action: draft.action,
            repository_id: repo.id,
            github_repository_id: draft.githubRepositoryId,
            github_installation_id: draft.githubInstallationId,
            github_actor_id: hasActor ? draft.githubActorId : null,
            github_username: hasActor ? draft.githubUsername : null,
            employee_id: employeeId,
            external_ref_type: draft.externalRefType,
            external_ref_id: draft.externalRefId,
            external_ref_number: draft.externalRefNumber,
            external_ref_url: draft.externalRefUrl,
            title: draft.title,
            occurred_at: draft.occurredAt,
            source: draft.source,
            webhook_delivery_id: null,
            metadata: draft.metadata,
          });
        }
        return { ok: true, activities: await store.upsertActivities(rows) };
      } catch (error) {
        return { ok: false, error: `${repo.fullName}: ${errorMessage(error)}` };
      }
    },
  );
  for (const outcome of repoOutcomes) {
    if (outcome.ok) {
      succeededRepos += 1;
      activities += outcome.activities;
    } else {
      errors.push(outcome.error);
    }
  }

  const status: ReconcileOutcome["status"] =
    errors.length === 0
      ? "succeeded"
      : succeededRepos > 0
        ? "partial"
        : "failed";
  const stats = {
    repositories: repoCount,
    activities,
    errors: errors.length,
    windowDays,
  };
  await store
    .finishSyncRun(
      runId,
      status,
      errors.length > 0 ? errors.join("; ").slice(0, 1000) : null,
      stats,
    )
    .catch(() => undefined);
  return {
    ok: status === "succeeded",
    status,
    repositories: repoCount,
    activities,
    errors,
    runId,
  };
}
