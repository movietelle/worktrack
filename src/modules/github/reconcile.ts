import type { GitHubClient } from "./client";
import { mapWithConcurrency } from "./concurrency";
import { normalizeApiCommit, normalizeApiPullRequest } from "./normalize";
import type { ActivityInsertRow, GitHubStore } from "./store";
import { syncInstallationRepositories } from "./sync";
import {
  type ActivityDraft,
  type InstallationRef,
  MAX_COMMITS_PER_REPO,
  MAX_PULL_REQUESTS_PER_REPO,
} from "./types";
import { errorMessage } from "./values";

interface ReconcileOutcome {
  ok: boolean;
  status: "succeeded" | "partial" | "failed";
  repositories: number;
  activities: number;
  correctedActivities: number;
  errors: string[];
  runId: string | null;
}

interface ReconcileOptions {
  windowDays?: number;
  maxCommitsPerRepo?: number;
  maxPullRequestsPerRepo?: number;
  actorId?: string | null;
  now?: Date;
}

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
  let correctedActivities = 0;
  let repoCount = 0;

  const sync = await syncInstallationRepositories(client, store, installation, {
    kind: "repositories",
    actorId: opts.actorId ?? null,
  });
  if (!sync.ok && sync.error) {
    errors.push(`Repository sync failed: ${sync.error}`);
  }

  const windowDays = opts.windowDays ?? 30;
  const maxCommits = opts.maxCommitsPerRepo ?? MAX_COMMITS_PER_REPO;
  const maxPullRequests =
    opts.maxPullRequestsPerRepo ?? MAX_PULL_REQUESTS_PER_REPO;
  const now = opts.now ?? new Date();
  const sinceIso = new Date(
    now.getTime() - windowDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  let repos: Awaited<ReturnType<GitHubStore["listEnabledRepositories"]>> = [];
  try {
    repos = await store.listEnabledRepositories(installation.uuid);
  } catch (error) {
    errors.push(`Listing repositories failed: ${errorMessage(error, 500)}`);
  }
  repoCount = repos.length;

  const employeeCache = new Map<number, string | null>();
  const seenActors = new Set<number>();

  let succeededRepos = 0;
  // Shared actor caches mutate only between awaits; a rare concurrent
  // miss repeats an idempotent upsert/lookup, never corrupts.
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
        const pullRequests = await client.listRecentPullRequests(
          installation.githubInstallationId,
          repo.ownerLogin,
          repo.name,
          { sinceIso, maxPullRequests },
        );
        const drafts: ActivityDraft[] = [
          ...commits.map((commit) =>
            normalizeApiCommit(
              commit,
              repo.githubRepositoryId,
              installation.githubInstallationId,
            ),
          ),
          ...pullRequests.map((pr) =>
            normalizeApiPullRequest(
              pr,
              repo.githubRepositoryId,
              installation.githubInstallationId,
            ),
          ),
        ];
        const existing = await store.listActivityAttributions(
          drafts.map((d) => d.dedupeKey),
        );
        const rows: ActivityInsertRow[] = [];
        for (const draft of drafts) {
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
          const existingRow = existing.get(draft.dedupeKey);
          if (existingRow) {
            if (
              hasActor &&
              (existingRow.github_actor_id !== draft.githubActorId ||
                existingRow.github_username !== draft.githubUsername ||
                existingRow.employee_id !== employeeId)
            ) {
              await store.updateActivityAttribution(existingRow.id, {
                github_actor_id: draft.githubActorId,
                github_username: draft.githubUsername,
                employee_id: employeeId,
              });
              correctedActivities += 1;
            }
            continue;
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
        return {
          ok: false,
          error: `${repo.fullName}: ${errorMessage(error, 500)}`,
        };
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
    correctedActivities,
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
    correctedActivities,
    errors,
    runId,
  };
}
