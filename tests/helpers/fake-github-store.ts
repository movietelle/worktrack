import { normalizeRepository } from "@/modules/github/client";
import type {
  ActivityInsertRow,
  GitHubStore,
  SyncRunInput,
} from "@/modules/github/store";
import type {
  InstallationRef,
  NormalizedInstallation,
  NormalizedRepository,
  PendingDelivery,
  SyncedRepositoryRef,
  WebhookDeliveryInput,
} from "@/modules/github/types";
import type { GitHubSyncStatus } from "@/types/database";

interface FakeRepo {
  uuid: string;
  data: NormalizedRepository;
  installationUuid: string;
  removed: boolean;
  syncEnabled: boolean;
}

interface FakeRun {
  id: string;
  input: SyncRunInput;
  status: string;
  error: string | null;
  stats: Record<string, unknown>;
}

export class FakeGitHubStore implements GitHubStore {
  deliveries = new Map<string, PendingDelivery>();
  activities = new Map<string, ActivityInsertRow>();
  identities = new Map<number, string>();
  mappings = new Map<number, string>();
  repos = new Map<number, FakeRepo>();
  installations = new Map<number, InstallationRef & { status: string }>();
  installStates = new Map<
    string,
    { initiator: string; expiresAt: string; consumed: boolean }
  >();
  syncRuns: FakeRun[] = [];
  failNextUpsert = false;

  private counter = 0;
  private nextId(): string {
    this.counter += 1;
    return `uuid-${this.counter}`;
  }

  seedMapping(githubUserId: number, employeeId: string) {
    this.mappings.set(githubUserId, employeeId);
  }

  async insertDelivery(
    input: WebhookDeliveryInput,
  ): Promise<{ id: string; duplicate: boolean }> {
    for (const existing of this.deliveries.values()) {
      if (existing.deliveryId === input.deliveryId) {
        return { id: existing.id, duplicate: true };
      }
    }
    const delivery: PendingDelivery = {
      ...input,
      id: this.nextId(),
      attempts: 0,
      status: "received",
      receivedAt: new Date().toISOString(),
    };
    this.deliveries.set(delivery.id, delivery);
    return { id: delivery.id, duplicate: false };
  }

  async getPendingDeliveries(limit: number): Promise<PendingDelivery[]> {
    return [...this.deliveries.values()]
      .filter(
        (d) =>
          d.status === "received" || (d.status === "failed" && d.attempts < 3),
      )
      .slice(0, limit);
  }

  async markDelivery(
    id: string,
    status: "processing" | "processed" | "failed" | "ignored",
    opts?: { attempts?: number; error?: string | null },
  ): Promise<void> {
    const delivery = this.deliveries.get(id);
    if (!delivery) throw new Error(`unknown delivery ${id}`);
    delivery.status = status;
    if (opts?.attempts !== undefined) delivery.attempts = opts.attempts;
  }

  async findEmployeeIdByGitHubId(githubUserId: number): Promise<string | null> {
    return this.mappings.get(githubUserId) ?? null;
  }

  async findGitHubUserIdByUsername(username: string): Promise<number | null> {
    for (const [id, name] of this.identities) {
      if (name.toLowerCase() === username.toLowerCase()) return id;
    }
    return null;
  }

  async upsertIdentity(githubUserId: number, username: string): Promise<void> {
    this.identities.set(githubUserId, username);
  }

  async resolveRepositoryUuid(
    githubRepositoryId: number | null,
  ): Promise<string | null> {
    if (githubRepositoryId === null) return null;
    return this.repos.get(githubRepositoryId)?.uuid ?? null;
  }

  async upsertActivities(rows: ActivityInsertRow[]): Promise<number> {
    if (this.failNextUpsert) {
      this.failNextUpsert = false;
      throw new Error("simulated activity upsert failure");
    }
    let created = 0;
    for (const row of rows) {
      if (!this.activities.has(row.dedupe_key)) {
        this.activities.set(row.dedupe_key, row);
        created += 1;
      }
    }
    return created;
  }

  async listExistingActivityKeys(dedupeKeys: string[]): Promise<Set<string>> {
    return new Set(dedupeKeys.filter((k) => this.activities.has(k)));
  }

  async listActivityAttributions(dedupeKeys: string[]): Promise<
    Map<
      string,
      {
        id: string;
        github_actor_id: number | null;
        github_username: string | null;
        employee_id: string | null;
      }
    >
  > {
    const map = new Map();
    for (const key of dedupeKeys) {
      const row = this.activities.get(key);
      if (row) {
        map.set(key, {
          id: key,
          github_actor_id: row.github_actor_id,
          github_username: row.github_username,
          employee_id: row.employee_id,
        });
      }
    }
    return map;
  }

  async updateActivityAttribution(
    id: string,
    attribution: {
      github_actor_id: number | null;
      github_username: string | null;
      employee_id: string | null;
    },
  ): Promise<void> {
    const row = this.activities.get(id);
    if (row) Object.assign(row, attribution);
  }

  async applyInstallationEvent(
    payload: Record<string, unknown>,
  ): Promise<void> {
    const installation = payload.installation as
      | Record<string, unknown>
      | undefined;
    const id = typeof installation?.id === "number" ? installation.id : null;
    if (id === null || !installation) return;
    const action = payload.action;
    const existing = this.installations.get(id);
    if (action === "deleted" && existing) {
      existing.status = "removed";
      for (const repo of this.repos.values()) {
        if (repo.installationUuid === existing.uuid) {
          repo.removed = true;
          repo.syncEnabled = false;
        }
      }
    } else if (action === "suspend" && existing) {
      existing.status = "suspended";
    } else if (action === "unsuspend" && existing) {
      existing.status = "active";
    } else if (
      (action === "created" || action === "new_permissions_accepted") &&
      !existing
    ) {
      const account = installation.account as Record<string, unknown>;
      this.installations.set(id, {
        uuid: this.nextId(),
        githubInstallationId: id,
        accountLogin: String(account.login ?? ""),
        status: "active",
      });
    }
  }

  async applyInstallationRepositoriesEvent(
    payload: Record<string, unknown>,
  ): Promise<void> {
    const removed = (payload.repositories_removed as unknown[]) ?? [];
    for (const item of removed) {
      const repoId = (item as Record<string, unknown>).id;
      const repo =
        typeof repoId === "number" ? this.repos.get(repoId) : undefined;
      if (repo) {
        repo.removed = true;
        repo.syncEnabled = false;
      }
    }
    const added = (payload.repositories_added as unknown[]) ?? [];
    const installationId = (
      payload.installation as Record<string, unknown> | undefined
    )?.id;
    const installation =
      typeof installationId === "number"
        ? this.installations.get(installationId)
        : undefined;
    if (installation) {
      const normalized = added
        .map((item) => normalizeRepository(item))
        .filter((r): r is NormalizedRepository => r !== null);
      await this.upsertRepositories(installation.uuid, normalized);
    }
  }

  async applyRepositoryEvent(payload: Record<string, unknown>): Promise<void> {
    const repo = normalizeRepository(payload.repository);
    if (!repo) return;
    if (payload.action === "deleted") {
      const existing = this.repos.get(repo.githubRepositoryId);
      if (existing) {
        existing.removed = true;
        existing.syncEnabled = false;
      }
      return;
    }
    const installationId = (
      payload.installation as Record<string, unknown> | undefined
    )?.id;
    const installation =
      typeof installationId === "number"
        ? this.installations.get(installationId)
        : undefined;
    if (installation) await this.upsertRepositories(installation.uuid, [repo]);
  }

  async purgeOldPayloads(): Promise<number> {
    let purged = 0;
    for (const delivery of this.deliveries.values()) {
      if (
        (delivery.status === "processed" || delivery.status === "ignored") &&
        Object.keys(delivery.payload).length > 0
      ) {
        delivery.payload = {};
        purged += 1;
      }
    }
    return purged;
  }

  async peekInstallState(stateHash: string): Promise<string | null> {
    const entry = this.installStates.get(stateHash);
    if (!entry || entry.consumed) return null;
    if (new Date(entry.expiresAt).getTime() <= Date.now()) return null;
    return entry.initiator;
  }

  async consumeInstallState(stateHash: string): Promise<string | null> {
    const entry = this.installStates.get(stateHash);
    if (!entry || entry.consumed) return null;
    if (new Date(entry.expiresAt).getTime() <= Date.now()) return null;
    entry.consumed = true;
    return entry.initiator;
  }

  async createInstallState(
    stateHash: string,
    initiatedBy: string,
    expiresAtIso: string,
  ): Promise<void> {
    this.installStates.set(stateHash, {
      initiator: initiatedBy,
      expiresAt: expiresAtIso,
      consumed: false,
    });
  }

  async upsertInstallation(
    info: NormalizedInstallation,
  ): Promise<InstallationRef> {
    const existing = this.installations.get(info.githubInstallationId);
    if (existing) {
      existing.accountLogin = info.accountLogin;
      existing.status = "active";
      return existing;
    }
    const ref: InstallationRef & { status: string } = {
      uuid: this.nextId(),
      githubInstallationId: info.githubInstallationId,
      accountLogin: info.accountLogin,
      status: "active",
    };
    this.installations.set(info.githubInstallationId, ref);
    return ref;
  }

  async upsertRepositories(
    installationUuid: string,
    repos: NormalizedRepository[],
  ): Promise<void> {
    for (const repo of repos) {
      const existing = this.repos.get(repo.githubRepositoryId);
      if (existing) {
        existing.data = repo;
        existing.removed = false;
        existing.installationUuid = installationUuid;
      } else {
        this.repos.set(repo.githubRepositoryId, {
          uuid: this.nextId(),
          data: repo,
          installationUuid,
          removed: false,
          syncEnabled: true,
        });
      }
    }
  }

  async markMissingRepositoriesRemoved(
    installationUuid: string,
    keepGithubIds: number[],
  ): Promise<number> {
    const keep = new Set(keepGithubIds);
    let removed = 0;
    for (const repo of this.repos.values()) {
      if (
        repo.installationUuid === installationUuid &&
        !repo.removed &&
        !keep.has(repo.data.githubRepositoryId)
      ) {
        repo.removed = true;
        repo.syncEnabled = false;
        removed += 1;
      }
    }
    return removed;
  }

  async setInstallationSyncState(
    _installationUuid: string,
    _status: GitHubSyncStatus,
    _error?: string | null,
  ): Promise<void> {}

  async createSyncRun(input: SyncRunInput): Promise<string | null> {
    const run: FakeRun = {
      id: this.nextId(),
      input,
      status: input.status,
      error: input.error ?? null,
      stats: input.stats ?? {},
    };
    this.syncRuns.push(run);
    return run.id;
  }

  async finishSyncRun(
    runId: string | null,
    status: string,
    error: string | null,
    stats: Record<string, unknown>,
  ): Promise<void> {
    const run = this.syncRuns.find((r) => r.id === runId);
    if (run) {
      run.status = status;
      run.error = error;
      run.stats = stats;
    }
  }

  async listActiveInstallations(): Promise<InstallationRef[]> {
    return [...this.installations.values()]
      .filter((i) => i.status === "active")
      .map(({ uuid, githubInstallationId, accountLogin }) => ({
        uuid,
        githubInstallationId,
        accountLogin,
      }));
  }

  async listEnabledRepositories(
    installationUuid: string,
  ): Promise<SyncedRepositoryRef[]> {
    return [...this.repos.values()]
      .filter(
        (r) =>
          r.installationUuid === installationUuid &&
          r.syncEnabled &&
          !r.removed &&
          !r.data.isArchived,
      )
      .map((r) => ({
        id: r.uuid,
        githubRepositoryId: r.data.githubRepositoryId,
        fullName: r.data.fullName,
        ownerLogin: r.data.ownerLogin,
        name: r.data.name,
        installationUuid,
        githubInstallationId: 0,
      }));
  }
}

export function fakeRawRepo(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: 1001,
    name: "api",
    full_name: "acme/api",
    owner: { id: 9001, login: "acme" },
    default_branch: "main",
    visibility: "private",
    archived: false,
    ...overrides,
  };
}

export function fakeNormalizedRepo(
  overrides: Partial<NormalizedRepository> = {},
): NormalizedRepository {
  return {
    githubRepositoryId: 1001,
    name: "api",
    fullName: "acme/api",
    ownerLogin: "acme",
    ownerGithubId: 9001,
    defaultBranch: "main",
    visibility: "private",
    isArchived: false,
    ...overrides,
  };
}
