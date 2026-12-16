import { isGitHubSlackConfigured } from "@/modules/slack/config";
import { sendGitHubPushNotification } from "@/modules/slack/github";
import { mapWithConcurrency } from "./concurrency";
import { normalizeWebhookEvent, SUPPORTED_WEBHOOK_EVENTS } from "./normalize";
import type { ActivityInsertRow, GitHubStore } from "./store";
import type { PendingDelivery } from "./types";

export interface ProcessOutcome {
  status: "processed" | "ignored" | "failed";
  activities: number;
  error?: string;
}

const EPOCH = "1970-01-01T00:00:00.000Z";

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > 1000 ? `${raw.slice(0, 999)}…` : raw;
}

export async function processDelivery(
  delivery: PendingDelivery,
  store: GitHubStore,
): Promise<ProcessOutcome> {
  const attempts = delivery.attempts + 1;
  try {
    await store.markDelivery(delivery.id, "processing", { attempts });

    if (delivery.eventType === "installation") {
      await store.applyInstallationEvent(delivery.payload);
      await store.markDelivery(delivery.id, "processed", { attempts });
      return { status: "processed", activities: 0 };
    }
    if (delivery.eventType === "installation_repositories") {
      await store.applyInstallationRepositoriesEvent(delivery.payload);
      await store.markDelivery(delivery.id, "processed", { attempts });
      return { status: "processed", activities: 0 };
    }
    if (delivery.eventType === "repository") {
      await store.applyRepositoryEvent(delivery.payload);
      await store.markDelivery(delivery.id, "processed", { attempts });
      return { status: "processed", activities: 0 };
    }
    if (!SUPPORTED_WEBHOOK_EVENTS.has(delivery.eventType)) {
      await store.markDelivery(delivery.id, "ignored", { attempts });
      return { status: "ignored", activities: 0 };
    }

    const drafts = normalizeWebhookEvent(delivery.eventType, delivery.payload);

    await Promise.all(
      drafts.map(async (draft) => {
        if (draft.githubActorId === null && draft.githubUsername) {
          const resolved = await store.findGitHubUserIdByUsername(
            draft.githubUsername,
          );
          if (resolved !== null) draft.githubActorId = resolved;
        }
      }),
    );

    const repoIds = [...new Set(drafts.map((d) => d.githubRepositoryId))];
    const actorUsernames = new Map<number, string>();
    for (const draft of drafts) {
      if (
        draft.githubActorId !== null &&
        draft.githubUsername &&
        !actorUsernames.has(draft.githubActorId)
      ) {
        actorUsernames.set(draft.githubActorId, draft.githubUsername);
      }
    }
    const [repoUuids, actorIds] = await Promise.all([
      Promise.all(repoIds.map((id) => store.resolveRepositoryUuid(id))),
      Promise.all(
        [...actorUsernames.entries()].map(async ([actorId, username]) => {
          await store.upsertIdentity(actorId, username);
          return store.findEmployeeIdByGitHubId(actorId);
        }),
      ),
    ]);
    const repoUuidCache = new Map<number | null, string | null>(
      repoIds.map((id, i) => [id, repoUuids[i] ?? null]),
    );
    const employeeCache = new Map<number, string | null>(
      [...actorUsernames.keys()].map((id, i) => [id, actorIds[i] ?? null]),
    );

    const rows: ActivityInsertRow[] = [];
    for (const draft of drafts) {
      const hasActor =
        draft.githubActorId !== null && Boolean(draft.githubUsername);
      const employeeId =
        hasActor && draft.githubActorId !== null
          ? (employeeCache.get(draft.githubActorId) ?? null)
          : null;
      rows.push({
        dedupe_key: draft.dedupeKey,
        activity_type: draft.activityType,
        action: draft.action,
        repository_id: repoUuidCache.get(draft.githubRepositoryId) ?? null,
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
        occurred_at:
          draft.occurredAt === EPOCH ? delivery.receivedAt : draft.occurredAt,
        source: draft.source,
        webhook_delivery_id: delivery.id,
        metadata: draft.metadata,
      });
    }

    let newCommitRows: ActivityInsertRow[] = [];
    if (delivery.eventType === "push" && isGitHubSlackConfigured()) {
      const commitRows = rows.filter((r) => r.activity_type === "commit");
      const existing =
        commitRows.length > 0
          ? await store.listExistingActivityKeys(
              commitRows.map((r) => r.dedupe_key),
            )
          : new Set<string>();
      newCommitRows = commitRows.filter((r) => !existing.has(r.dedupe_key));
    }

    const created = await store.upsertActivities(rows);

    if (newCommitRows.length > 0) {
      const repoRecord = delivery.payload.repository;
      const repoFullName =
        repoRecord !== null &&
        typeof repoRecord === "object" &&
        !Array.isArray(repoRecord) &&
        typeof (repoRecord as { full_name?: unknown }).full_name === "string"
          ? (repoRecord as { full_name: string }).full_name
          : null;
      const result = await sendGitHubPushNotification(
        repoFullName,
        newCommitRows.map((r) => {
          const authorUsername =
            typeof r.metadata.authorUsername === "string"
              ? r.metadata.authorUsername
              : null;
          const authorName =
            typeof r.metadata.authorName === "string"
              ? r.metadata.authorName
              : null;
          return {
            sha: r.dedupe_key.startsWith("commit:")
              ? r.dedupe_key.slice("commit:".length)
              : r.dedupe_key,
            title: r.title,
            url: r.external_ref_url,
            authorLogin:
              authorUsername ?? (authorName ? null : r.github_username),
            authorName,
            branch:
              typeof r.metadata.branch === "string" ? r.metadata.branch : null,
          };
        }),
      );
      if (result.status === "failed") {
        const suffix =
          "httpStatus" in result && result.httpStatus
            ? ` (HTTP ${result.httpStatus})`
            : "";
        console.error(`Slack GitHub notification failed${suffix}`);
      }
    }

    await store.markDelivery(delivery.id, "processed", { attempts });
    return { status: "processed", activities: created };
  } catch (error) {
    const message = errorMessage(error);
    try {
      await store.markDelivery(delivery.id, "failed", {
        attempts,
        error: message,
      });
    } catch {
      // Original failure below is the one worth reporting.
    }
    return { status: "failed", activities: 0, error: message };
  }
}

export async function processPendingDeliveries(
  store: GitHubStore,
  limit = 50,
): Promise<{ processed: number; ignored: number; failed: number }> {
  const pending = await store.getPendingDeliveries(limit);
  const outcomes = await mapWithConcurrency(pending, 5, (delivery) =>
    processDelivery(delivery, store),
  );
  let processed = 0;
  let ignored = 0;
  let failed = 0;
  for (const outcome of outcomes) {
    if (outcome.status === "processed") processed += 1;
    else if (outcome.status === "ignored") ignored += 1;
    else failed += 1;
  }
  return { processed, ignored, failed };
}
