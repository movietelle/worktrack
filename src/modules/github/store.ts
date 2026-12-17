import type { SupabaseClient } from "@supabase/supabase-js";
import type { GitHubSyncStatus } from "@/types/database";
import { normalizeRepository } from "./client";
import type {
  ActivityDraft,
  InstallationRef,
  NormalizedInstallation,
  NormalizedRepository,
  PendingDelivery,
  SyncedRepositoryRef,
  WebhookDeliveryInput,
} from "./types";
import { numOf, recordOf, strOf } from "./values";

export interface ActivityInsertRow {
  dedupe_key: string;
  activity_type: ActivityDraft["activityType"];
  action: string | null;
  repository_id: string | null;
  github_repository_id: number | null;
  github_installation_id: number | null;
  github_actor_id: number | null;
  github_username: string | null;
  employee_id: string | null;
  external_ref_type: string | null;
  external_ref_id: number | null;
  external_ref_number: number | null;
  external_ref_url: string | null;
  title: string | null;
  occurred_at: string;
  source: ActivityDraft["source"];
  webhook_delivery_id: string | null;
  metadata: Record<string, unknown>;
}

interface ActivityAttribution {
  id: string;
  github_actor_id: number | null;
  github_username: string | null;
  employee_id: string | null;
}

interface ActivityAttributionFields {
  github_actor_id: number | null;
  github_username: string | null;
  employee_id: string | null;
}

export interface SyncRunInput {
  installationUuid: string | null;
  kind: "repositories" | "reconciliation" | "manual";
  status: string;
  actorId?: string | null;
  error?: string | null;
  stats?: Record<string, unknown>;
}

export interface GitHubStore {
  insertDelivery(
    input: WebhookDeliveryInput,
  ): Promise<{ id: string; duplicate: boolean }>;
  getPendingDeliveries(limit: number): Promise<PendingDelivery[]>;
  markDelivery(
    id: string,
    status: "processing" | "processed" | "failed" | "ignored",
    opts?: { attempts?: number; error?: string | null },
  ): Promise<void>;
  findEmployeeIdByGitHubId(githubUserId: number): Promise<string | null>;
  findGitHubUserIdByUsername(username: string): Promise<number | null>;
  upsertIdentity(githubUserId: number, username: string): Promise<void>;
  resolveRepositoryUuid(
    githubRepositoryId: number | null,
  ): Promise<string | null>;
  upsertActivities(rows: ActivityInsertRow[]): Promise<number>;
  listExistingActivityKeys(dedupeKeys: string[]): Promise<Set<string>>;
  listActivityAttributions(
    dedupeKeys: string[],
  ): Promise<Map<string, ActivityAttribution>>;
  updateActivityAttribution(
    id: string,
    attribution: ActivityAttributionFields,
  ): Promise<void>;
  applyInstallationEvent(payload: Record<string, unknown>): Promise<void>;
  applyInstallationRepositoriesEvent(
    payload: Record<string, unknown>,
  ): Promise<void>;
  applyRepositoryEvent(payload: Record<string, unknown>): Promise<void>;
  purgeOldPayloads(retentionDays: number): Promise<number>;
  peekInstallState(stateHash: string): Promise<string | null>;
  consumeInstallState(stateHash: string): Promise<string | null>;
  createInstallState(
    stateHash: string,
    initiatedBy: string,
    expiresAtIso: string,
  ): Promise<void>;
  upsertInstallation(
    info: NormalizedInstallation,
    githubAppId: string | null,
  ): Promise<InstallationRef>;
  upsertRepositories(
    installationUuid: string,
    repos: NormalizedRepository[],
  ): Promise<void>;
  markMissingRepositoriesRemoved(
    installationUuid: string,
    keepGithubIds: number[],
  ): Promise<number>;
  setInstallationSyncState(
    installationUuid: string,
    status: GitHubSyncStatus,
    error?: string | null,
  ): Promise<void>;
  createSyncRun(input: SyncRunInput): Promise<string | null>;
  finishSyncRun(
    runId: string | null,
    status: string,
    error: string | null,
    stats: Record<string, unknown>,
  ): Promise<void>;
  listActiveInstallations(): Promise<InstallationRef[]>;
  listEnabledRepositories(
    installationUuid: string,
  ): Promise<SyncedRepositoryRef[]>;
}

export class SupabaseGitHubStore implements GitHubStore {
  constructor(private readonly db: SupabaseClient) {}

  async insertDelivery(
    input: WebhookDeliveryInput,
  ): Promise<{ id: string; duplicate: boolean }> {
    const { data: existing } = await this.db
      .from("github_webhook_deliveries")
      .select("id")
      .eq("delivery_id", input.deliveryId)
      .maybeSingle();
    if (existing) return { id: String(existing.id), duplicate: true };

    const { data, error } = await this.db
      .from("github_webhook_deliveries")
      .insert({
        delivery_id: input.deliveryId,
        event_type: input.eventType,
        action: input.action,
        github_installation_id: input.githubInstallationId,
        github_repository_id: input.githubRepositoryId,
        payload: input.payload,
        payload_hash: input.payloadHash,
        status: "received",
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") {
        const { data: raced } = await this.db
          .from("github_webhook_deliveries")
          .select("id")
          .eq("delivery_id", input.deliveryId)
          .maybeSingle();
        if (raced) return { id: String(raced.id), duplicate: true };
      }
      throw new Error(`Failed to persist webhook delivery: ${error.message}`);
    }
    return { id: String(data.id), duplicate: false };
  }

  async getPendingDeliveries(limit: number): Promise<PendingDelivery[]> {
    const { data, error } = await this.db
      .from("github_webhook_deliveries")
      .select(
        "id, delivery_id, event_type, action, github_installation_id, github_repository_id, payload, payload_hash, attempts, status, received_at",
      )
      .or("status.eq.received,and(status.eq.failed,attempts.lt.3)")
      .order("received_at", { ascending: true })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        deliveryId: String(r.delivery_id),
        eventType: String(r.event_type),
        action: strOf(r.action),
        githubInstallationId: numOf(r.github_installation_id),
        githubRepositoryId: numOf(r.github_repository_id),
        payload: recordOf(r.payload),
        payloadHash: String(r.payload_hash ?? ""),
        attempts: numOf(r.attempts) ?? 0,
        status: String(r.status ?? "received"),
        receivedAt: String(r.received_at ?? new Date().toISOString()),
      };
    });
  }

  async markDelivery(
    id: string,
    status: "processing" | "processed" | "failed" | "ignored",
    opts?: { attempts?: number; error?: string | null },
  ): Promise<void> {
    const patch: Record<string, unknown> = { status };
    if (opts?.attempts !== undefined) patch.attempts = opts.attempts;
    if (opts?.error !== undefined) patch.last_error = opts.error;
    if (status === "processed" || status === "ignored") {
      patch.processed_at = new Date().toISOString();
      patch.last_error = null;
    }
    const { error } = await this.db
      .from("github_webhook_deliveries")
      .update(patch)
      .eq("id", id);
    if (error) throw new Error(error.message);
  }

  async findEmployeeIdByGitHubId(githubUserId: number): Promise<string | null> {
    const { data } = await this.db
      .from("employee_github_identities")
      .select("employee_id")
      .eq("github_user_id", githubUserId)
      .maybeSingle();
    return data ? String(data.employee_id) : null;
  }

  async findGitHubUserIdByUsername(username: string): Promise<number | null> {
    const { data } = await this.db
      .from("github_identities")
      .select("github_user_id")
      .ilike("username", username)
      .maybeSingle();
    return data ? Number(data.github_user_id) : null;
  }

  async upsertIdentity(githubUserId: number, username: string): Promise<void> {
    const { error } = await this.db.from("github_identities").upsert(
      {
        github_user_id: githubUserId,
        username,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "github_user_id" },
    );
    if (error) throw new Error(error.message);
  }

  async resolveRepositoryUuid(
    githubRepositoryId: number | null,
  ): Promise<string | null> {
    if (githubRepositoryId === null) return null;
    const { data } = await this.db
      .from("github_repositories")
      .select("id")
      .eq("github_repository_id", githubRepositoryId)
      .maybeSingle();
    return data ? String(data.id) : null;
  }

  async upsertActivities(rows: ActivityInsertRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    const sanitized = rows.map((r) =>
      r.github_actor_id === null || !r.github_username
        ? { ...r, github_actor_id: null, github_username: null }
        : r,
    );
    const { data, error } = await this.db
      .from("github_activities")
      .upsert(sanitized, {
        onConflict: "dedupe_key",
        ignoreDuplicates: true,
      })
      .select("id");
    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async listActivityAttributions(
    dedupeKeys: string[],
  ): Promise<Map<string, ActivityAttribution>> {
    const map = new Map<string, ActivityAttribution>();
    if (dedupeKeys.length === 0) return map;
    const { data, error } = await this.db
      .from("github_activities")
      .select("id, dedupe_key, github_actor_id, github_username, employee_id")
      .in("dedupe_key", dedupeKeys);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      map.set(String(row.dedupe_key), {
        id: String(row.id),
        github_actor_id: row.github_actor_id,
        github_username: row.github_username,
        employee_id: row.employee_id,
      });
    }
    return map;
  }

  async updateActivityAttribution(
    id: string,
    attribution: ActivityAttributionFields,
  ): Promise<void> {
    const { error } = await this.db
      .from("github_activities")
      .update(attribution)
      .eq("id", id);
    if (error) throw new Error(error.message);
  }

  async listExistingActivityKeys(dedupeKeys: string[]): Promise<Set<string>> {
    if (dedupeKeys.length === 0) return new Set();
    const { data, error } = await this.db
      .from("github_activities")
      .select("dedupe_key")
      .in("dedupe_key", dedupeKeys);
    if (error) throw new Error(error.message);
    return new Set(
      (data ?? []).map((r) =>
        String((r as { dedupe_key: unknown }).dedupe_key),
      ),
    );
  }

  private async installationUuidByGitHubId(
    githubInstallationId: number | null,
  ): Promise<string | null> {
    if (githubInstallationId === null) return null;
    const { data } = await this.db
      .from("github_installations")
      .select("id")
      .eq("github_installation_id", githubInstallationId)
      .maybeSingle();
    return data ? String(data.id) : null;
  }

  async applyInstallationEvent(
    payload: Record<string, unknown>,
  ): Promise<void> {
    const action = strOf(payload.action);
    const installation = recordOf(payload.installation);
    const installationId = numOf(installation.id);
    if (installationId === null) return;
    const account = recordOf(installation.account);

    if (action === "created" || action === "new_permissions_accepted") {
      const accountId = numOf(account.id);
      const login = strOf(account.login);
      if (accountId !== null && login) {
        await this.upsertInstallation(
          {
            githubInstallationId: installationId,
            accountId,
            accountLogin: login,
            accountType: strOf(account.type) ?? "Organization",
          },
          null,
        );
      }
      return;
    }

    const uuid = await this.installationUuidByGitHubId(installationId);
    if (!uuid) return;
    const now = new Date().toISOString();
    if (action === "deleted") {
      await this.db
        .from("github_repositories")
        .update({ removed_at: now, sync_enabled: false })
        .eq("installation_id", uuid)
        .is("removed_at", null);
      await this.db
        .from("github_installations")
        .update({ status: "removed", removed_at: now })
        .eq("id", uuid);
    } else if (action === "suspend") {
      await this.db
        .from("github_installations")
        .update({ status: "suspended", suspended_at: now })
        .eq("id", uuid);
    } else if (action === "unsuspend") {
      await this.db
        .from("github_installations")
        .update({ status: "active", suspended_at: null, removed_at: null })
        .eq("id", uuid);
    }
  }

  async applyInstallationRepositoriesEvent(
    payload: Record<string, unknown>,
  ): Promise<void> {
    const installationId = numOf(recordOf(payload.installation).id);
    const uuid = await this.installationUuidByGitHubId(installationId);
    if (!uuid) return;
    const now = new Date().toISOString();
    const removed = Array.isArray(payload.repositories_removed)
      ? payload.repositories_removed
      : [];
    for (const item of removed) {
      const repoId = numOf(recordOf(item).id);
      if (repoId !== null) {
        await this.db
          .from("github_repositories")
          .update({ removed_at: now, sync_enabled: false })
          .eq("github_repository_id", repoId);
      }
    }
    const added = Array.isArray(payload.repositories_added)
      ? payload.repositories_added
      : [];
    const normalized = added
      .map((item) => normalizeRepository(item))
      .filter((r): r is NormalizedRepository => r !== null);
    if (normalized.length > 0) await this.upsertRepositories(uuid, normalized);
  }

  async applyRepositoryEvent(payload: Record<string, unknown>): Promise<void> {
    const action = strOf(payload.action);
    const repo = normalizeRepository(payload.repository);
    if (!repo) return;
    const installationId = numOf(recordOf(payload.installation).id);
    const uuid = await this.installationUuidByGitHubId(installationId);
    if (!uuid) return;
    if (action === "deleted") {
      await this.db
        .from("github_repositories")
        .update({ removed_at: new Date().toISOString(), sync_enabled: false })
        .eq("github_repository_id", repo.githubRepositoryId);
      return;
    }
    await this.upsertRepositories(uuid, [repo]);
  }

  async purgeOldPayloads(retentionDays: number): Promise<number> {
    const cutoff = new Date(
      Date.now() - retentionDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    const { data, error } = await this.db
      .from("github_webhook_deliveries")
      .select("id")
      .in("status", ["processed", "ignored"])
      .lt("received_at", cutoff)
      .neq("payload", "{}")
      .order("received_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    const ids = (data ?? []).map((row) => String((row as { id: unknown }).id));
    if (ids.length === 0) return 0;
    const { error: updateError } = await this.db
      .from("github_webhook_deliveries")
      .update({ payload: {} })
      .in("id", ids);
    if (updateError) throw new Error(updateError.message);
    return ids.length;
  }

  async peekInstallState(stateHash: string): Promise<string | null> {
    const now = new Date().toISOString();
    const { data, error } = await this.db
      .from("github_install_states")
      .select("initiated_by")
      .eq("state_hash", stateHash)
      .is("consumed_at", null)
      .gt("expires_at", now)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? String((data as Record<string, unknown>).initiated_by) : null;
  }

  async consumeInstallState(stateHash: string): Promise<string | null> {
    const now = new Date().toISOString();
    const { data, error } = await this.db
      .from("github_install_states")
      .update({ consumed_at: now })
      .eq("state_hash", stateHash)
      .is("consumed_at", null)
      .gt("expires_at", now)
      .select("initiated_by")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? String((data as Record<string, unknown>).initiated_by) : null;
  }

  async createInstallState(
    stateHash: string,
    initiatedBy: string,
    expiresAtIso: string,
  ): Promise<void> {
    const { error } = await this.db.from("github_install_states").insert({
      state_hash: stateHash,
      initiated_by: initiatedBy,
      expires_at: expiresAtIso,
    });
    if (error) throw new Error(error.message);
  }

  async upsertInstallation(
    info: NormalizedInstallation,
    githubAppId: string | null,
  ): Promise<InstallationRef> {
    const appIdNum = githubAppId ? Number(githubAppId) : null;
    const row = {
      github_installation_id: info.githubInstallationId,
      github_app_id:
        appIdNum !== null && Number.isFinite(appIdNum) ? appIdNum : null,
      account_id: info.accountId,
      account_login: info.accountLogin,
      account_type: info.accountType,
      status: "active",
      removed_at: null,
      suspended_at: null,
    };
    const { data, error } = await this.db
      .from("github_installations")
      .upsert(row, { onConflict: "github_installation_id" })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return {
      uuid: String(data.id),
      githubInstallationId: info.githubInstallationId,
      accountLogin: info.accountLogin,
    };
  }

  async upsertRepositories(
    installationUuid: string,
    repos: NormalizedRepository[],
  ): Promise<void> {
    if (repos.length === 0) return;
    const now = new Date().toISOString();
    const rows = repos.map((r) => ({
      github_repository_id: r.githubRepositoryId,
      installation_id: installationUuid,
      name: r.name,
      full_name: r.fullName,
      owner_login: r.ownerLogin,
      owner_github_id: r.ownerGithubId,
      default_branch: r.defaultBranch,
      visibility: r.visibility,
      is_archived: r.isArchived,
      removed_at: null,
      last_synced_at: now,
    }));
    const { error } = await this.db
      .from("github_repositories")
      .upsert(rows, { onConflict: "github_repository_id" });
    if (error) throw new Error(error.message);
  }

  async markMissingRepositoriesRemoved(
    installationUuid: string,
    keepGithubIds: number[],
  ): Promise<number> {
    const { data, error } = await this.db
      .from("github_repositories")
      .select("id, github_repository_id")
      .eq("installation_id", installationUuid)
      .is("removed_at", null);
    if (error) throw new Error(error.message);
    const keep = new Set(keepGithubIds);
    const missing = (data ?? [])
      .map((r) => (r as Record<string, unknown>).github_repository_id)
      .filter((id): id is number => typeof id === "number" && !keep.has(id));
    if (missing.length === 0) return 0;
    const { error: updateError } = await this.db
      .from("github_repositories")
      .update({
        removed_at: new Date().toISOString(),
        sync_enabled: false,
      })
      .in("github_repository_id", missing);
    if (updateError) throw new Error(updateError.message);
    return missing.length;
  }

  async setInstallationSyncState(
    installationUuid: string,
    status: GitHubSyncStatus,
    error?: string | null,
  ): Promise<void> {
    const patch: Record<string, unknown> = { last_sync_status: status };
    if (status === "succeeded" || status === "partial") {
      patch.last_synced_at = new Date().toISOString();
      patch.last_sync_error = null;
    }
    if (error !== undefined) patch.last_sync_error = error;
    const { error: dbError } = await this.db
      .from("github_installations")
      .update(patch)
      .eq("id", installationUuid);
    if (dbError) throw new Error(dbError.message);
  }

  async createSyncRun(input: SyncRunInput): Promise<string | null> {
    const { data, error } = await this.db
      .from("github_sync_runs")
      .insert({
        installation_id: input.installationUuid,
        kind: input.kind,
        status: input.status,
        actor_id: input.actorId ?? null,
        error: input.error ?? null,
        stats: input.stats ?? {},
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data ? String(data.id) : null;
  }

  async finishSyncRun(
    runId: string | null,
    status: string,
    error: string | null,
    stats: Record<string, unknown>,
  ): Promise<void> {
    if (!runId) return;
    const { error: dbError } = await this.db
      .from("github_sync_runs")
      .update({
        status,
        error,
        stats,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);
    if (dbError) throw new Error(dbError.message);
  }

  async listActiveInstallations(): Promise<InstallationRef[]> {
    const { data, error } = await this.db
      .from("github_installations")
      .select("id, github_installation_id, account_login")
      .eq("status", "active");
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        uuid: String(r.id),
        githubInstallationId: numOf(r.github_installation_id) ?? 0,
        accountLogin: String(r.account_login ?? ""),
      };
    });
  }

  async listEnabledRepositories(
    installationUuid: string,
  ): Promise<SyncedRepositoryRef[]> {
    const { data, error } = await this.db
      .from("github_repositories")
      .select("id, github_repository_id, full_name, owner_login, name")
      .eq("installation_id", installationUuid)
      .eq("sync_enabled", true)
      .eq("is_archived", false)
      .is("removed_at", null)
      .order("full_name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        githubRepositoryId: numOf(r.github_repository_id) ?? 0,
        fullName: String(r.full_name ?? ""),
        ownerLogin: String(r.owner_login ?? ""),
        name: String(r.name ?? ""),
        installationUuid,
        githubInstallationId: 0,
      };
    });
  }
}
