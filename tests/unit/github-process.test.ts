import { describe, expect, it } from "vitest";
import type { GitHubClient } from "@/modules/github/client";
import {
  processDelivery,
  processPendingDeliveries,
} from "@/modules/github/process";
import { reconcileInstallation } from "@/modules/github/reconcile";
import { syncInstallationRepositories } from "@/modules/github/sync";
import type { PendingDelivery } from "@/modules/github/types";
import {
  FakeGitHubStore,
  fakeNormalizedRepo,
  fakeRawRepo,
} from "../helpers/fake-github-store";

async function seedInstallation(store: FakeGitHubStore) {
  return store.upsertInstallation({
    githubInstallationId: 555001,
    accountId: 9001,
    accountLogin: "acme",
    accountType: "Organization",
  });
}

function delivery(
  overrides: Partial<PendingDelivery> & { payload: Record<string, unknown> },
): PendingDelivery {
  return {
    id: "delivery-uuid-1",
    deliveryId: "delivery-1",
    eventType: "push",
    action: null,
    githubInstallationId: 555001,
    githubRepositoryId: 1001,
    attempts: 0,
    status: "received",
    receivedAt: "2026-12-14T09:00:00Z",
    payloadHash: "hash",
    ...overrides,
  };
}

const PUSH = {
  ref: "refs/heads/main",
  repository: { id: 1001, full_name: "acme/api" },
  installation: { id: 555001 },
  sender: { id: 9999, login: "pusher-gh" },
  commits: [
    {
      id: "aaa111",
      message: "feat: endpoint",
      timestamp: "2026-12-14T09:00:00Z",
      url: "https://github.com/acme/api/commit/aaa111",
      author: { name: "Eve", username: "eve-gh" },
    },
  ],
};

describe("processDelivery", () => {
  it("attributes mapped activity and records the GitHub identity", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);
    await store.upsertIdentity(1001, "eve-gh");
    store.seedMapping(1001, "employee-eve");

    const row = delivery({ payload: PUSH });
    store.deliveries.set(row.id, row);
    const outcome = await processDelivery(row, store);

    expect(outcome.status).toBe("processed");
    expect(store.activities.size).toBe(1);
    const activity = [...store.activities.values()][0];
    expect(activity?.employee_id).toBe("employee-eve");
    expect(activity?.github_actor_id).toBe(1001);
    expect(store.identities.get(1001)).toBe("eve-gh");
    expect(store.deliveries.get(row.id)?.status).toBe("processed");
  });

  it("keeps unmapped activity unattributed", async () => {
    const store = new FakeGitHubStore();
    const row = delivery({ payload: PUSH });
    store.deliveries.set(row.id, row);
    const outcome = await processDelivery(row, store);
    expect(outcome.status).toBe("processed");
    const activity = [...store.activities.values()][0];
    expect(activity?.employee_id).toBeNull();
    expect(activity?.github_username).toBeNull();
  });

  it("is idempotent when the same delivery is reprocessed", async () => {
    const store = new FakeGitHubStore();
    const row = delivery({ payload: PUSH });
    store.deliveries.set(row.id, row);
    await processDelivery(row, store);
    const again = await processDelivery(
      { ...row, status: "received", attempts: 0 },
      store,
    );
    expect(again.status).toBe("processed");
    expect(again.activities).toBe(0);
    expect(store.activities.size).toBe(1);
  });

  it("handles out-of-order delivery (older event arriving later)", async () => {
    const store = new FakeGitHubStore();
    const newer = delivery({
      id: "d-new",
      deliveryId: "d-new",
      eventType: "pull_request",
      payload: {
        action: "closed",
        repository: { id: 1001 },
        installation: { id: 555001 },
        sender: { id: 1001, login: "eve-gh" },
        pull_request: {
          id: 7001,
          number: 42,
          title: "Add sync",
          html_url: "https://example.test/pr",
          created_at: "2026-12-14T10:00:00Z",
          updated_at: "2026-12-14T12:00:00Z",
          merged_at: "2026-12-14T12:00:00Z",
          closed_at: "2026-12-14T12:00:00Z",
          merged: true,
        },
      },
    });
    const older = delivery({
      id: "d-old",
      deliveryId: "d-old",
      eventType: "pull_request",
      payload: {
        action: "opened",
        repository: { id: 1001 },
        installation: { id: 555001 },
        sender: { id: 1001, login: "eve-gh" },
        pull_request: {
          id: 7001,
          number: 42,
          title: "Add sync",
          html_url: "https://example.test/pr",
          created_at: "2026-12-14T10:00:00Z",
          updated_at: "2026-12-14T10:00:00Z",
          merged: false,
        },
      },
    });
    store.deliveries.set(newer.id, newer);
    store.deliveries.set(older.id, older);
    await processDelivery(newer, store);
    await processDelivery(older, store);
    expect(store.activities.size).toBe(2);
  });

  it("records failures and succeeds on retry", async () => {
    const store = new FakeGitHubStore();
    const row = delivery({ payload: PUSH });
    store.deliveries.set(row.id, row);
    store.failNextUpsert = true;
    const first = await processDelivery(row, store);
    expect(first.status).toBe("failed");
    expect(store.deliveries.get(row.id)?.status).toBe("failed");
    expect(store.deliveries.get(row.id)?.attempts).toBe(1);

    const second = await processDelivery(
      { ...row, status: "failed", attempts: 1 },
      store,
    );
    expect(second.status).toBe("processed");
    expect(store.activities.size).toBe(1);

    const drained = await processPendingDeliveries(store);
    expect(drained.failed).toBe(0);
  });

  it("marks unsupported events as ignored", async () => {
    const store = new FakeGitHubStore();
    const row = delivery({ eventType: "ping", payload: { zen: "test" } });
    store.deliveries.set(row.id, row);
    const outcome = await processDelivery(row, store);
    expect(outcome.status).toBe("ignored");
    expect(store.deliveries.get(row.id)?.status).toBe("ignored");
  });

  it("handles installation removal by marking repos removed", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);
    const row = delivery({
      eventType: "installation",
      action: "deleted",
      githubRepositoryId: null,
      payload: {
        action: "deleted",
        installation: {
          id: 555001,
          account: { id: 9001, login: "acme", type: "Organization" },
        },
      },
    });
    store.deliveries.set(row.id, row);
    await processDelivery(row, store);
    expect(store.installations.get(555001)?.status).toBe("removed");
    expect(store.repos.get(1001)?.removed).toBe(true);
  });

  it("handles repository rename without duplicating the repository", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);
    const row = delivery({
      eventType: "repository",
      action: "renamed",
      payload: {
        action: "renamed",
        installation: { id: 555001 },
        repository: fakeRawRepo({ name: "api-v2", full_name: "acme/api-v2" }),
        changes: { url: { from: "https://api.github.com/repos/acme/api" } },
      },
    });
    store.deliveries.set(row.id, row);
    await processDelivery(row, store);
    expect(store.repos.size).toBe(1);
    expect(store.repos.get(1001)?.data.fullName).toBe("acme/api-v2");
  });
});

function clientWith(repos: ReturnType<typeof fakeNormalizedRepo>[]) {
  return {
    listInstallationRepositories: async () => repos,
  } as unknown as GitHubClient;
}

describe("syncInstallationRepositories", () => {
  it("syncs repositories and is idempotent on repeat", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    const client = clientWith([fakeNormalizedRepo()]);
    const first = await syncInstallationRepositories(
      client,
      store,
      installation,
    );
    const second = await syncInstallationRepositories(
      client,
      store,
      installation,
    );
    expect(first).toMatchObject({ ok: true, repositories: 1 });
    expect(second.ok).toBe(true);
    expect(store.repos.size).toBe(1);
  });

  it("updates the same row on rename and marks missing repos removed", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await syncInstallationRepositories(
      clientWith([fakeNormalizedRepo()]),
      store,
      installation,
    );
    await syncInstallationRepositories(
      clientWith([
        fakeNormalizedRepo({ name: "api-v2", fullName: "acme/api-v2" }),
      ]),
      store,
      installation,
    );
    expect(store.repos.size).toBe(1);
    expect(store.repos.get(1001)?.data.fullName).toBe("acme/api-v2");

    const outcome = await syncInstallationRepositories(
      clientWith([]),
      store,
      installation,
    );
    expect(outcome.removed).toBe(1);
    expect(store.repos.get(1001)?.removed).toBe(true);
  });

  it("records failures without throwing", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    const client = {
      listInstallationRepositories: async () => {
        throw new Error("rate limited");
      },
    } as unknown as GitHubClient;
    const outcome = await syncInstallationRepositories(
      client,
      store,
      installation,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("rate limited");
    expect(store.syncRuns.at(-1)?.status).toBe("failed");
  });
});

describe("reconcileInstallation", () => {
  it("backfills commits without duplicating webhook activity", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);
    store.seedMapping(1001, "employee-eve");

    // Simulate the push webhook having already delivered commit aaa111.
    const row = delivery({ payload: PUSH });
    store.deliveries.set(row.id, row);
    await processDelivery({ ...row }, store);
    expect(store.activities.size).toBe(1);

    let seenMaxCommits: number | undefined;
    const client = {
      listInstallationRepositories: async () => [fakeNormalizedRepo()],
      listRecentPullRequests: async () => [],
      listRecentCommits: async (
        _id: number,
        _owner: string,
        _repo: string,
        opts: { maxCommits?: number },
      ) => {
        seenMaxCommits = opts.maxCommits;
        return [
          {
            sha: "aaa111",
            htmlUrl: "https://example.test/aaa111",
            message: "feat: endpoint",
            authorLogin: "eve-gh",
            authorId: 1001,
            authorName: "Eve",
            committedAt: "2026-12-14T09:00:00Z",
          },
          {
            sha: "ccc333",
            htmlUrl: "https://example.test/ccc333",
            message: "feat: missed",
            authorLogin: "eve-gh",
            authorId: 1001,
            authorName: "Eve",
            committedAt: "2026-12-14T15:00:00Z",
          },
        ];
      },
    } as unknown as GitHubClient;

    const outcome = await reconcileInstallation(client, store, installation, {
      now: new Date("2026-12-14T16:00:00Z"),
    });
    expect(outcome.status).toBe("succeeded");
    expect(seenMaxCommits).toBe(100);
    expect(outcome.activities).toBe(1);
    expect(outcome.correctedActivities).toBe(1);
    expect(store.activities.get("commit:aaa111")?.employee_id).toBe(
      "employee-eve",
    );
    expect(store.activities.size).toBe(2);
    expect(store.activities.get("commit:ccc333")?.employee_id).toBe(
      "employee-eve",
    );
    expect(store.activities.get("commit:ccc333")?.source).toBe(
      "reconciliation",
    );
  });

  it("backfills pull requests for reconciliation", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);

    const client = {
      listInstallationRepositories: async () => [fakeNormalizedRepo()],
      listRecentCommits: async () => [],
      listRecentPullRequests: async () => [
        {
          id: 9001,
          number: 7,
          htmlUrl: "https://example.test/pr/7",
          title: "Open feature",
          state: "open",
          merged: false,
          createdAt: "2026-12-10T09:00:00Z",
          updatedAt: "2026-12-16T09:00:00Z",
          closedAt: null,
          mergedAt: null,
          authorLogin: "eve-gh",
          authorId: 1001,
        },
      ],
    } as unknown as GitHubClient;

    const outcome = await reconcileInstallation(client, store, installation);
    expect(outcome.status).toBe("succeeded");
    expect(outcome.activities).toBe(1);
    const row = [...store.activities.values()].find(
      (a) => a.activity_type === "pull_request",
    );
    expect(row?.external_ref_id).toBe(9001);
    expect(row?.external_ref_number).toBe(7);
    expect(row?.source).toBe("reconciliation");
  });

  it("reports partial status when one repository fails", async () => {
    const store = new FakeGitHubStore();
    const installation = await seedInstallation(store);
    await store.upsertRepositories(installation.uuid, [
      fakeNormalizedRepo(),
      fakeNormalizedRepo({
        githubRepositoryId: 1002,
        name: "web",
        fullName: "acme/web",
      }),
    ]);
    const client = {
      listInstallationRepositories: async () => [
        fakeNormalizedRepo(),
        fakeNormalizedRepo({
          githubRepositoryId: 1002,
          name: "web",
          fullName: "acme/web",
        }),
      ],
      listRecentPullRequests: async () => [],
      listRecentCommits: async (_id: number, _owner: string, repo: string) => {
        if (repo === "web") throw new Error("boom");
        return [];
      },
    } as unknown as GitHubClient;
    const outcome = await reconcileInstallation(client, store, installation);
    expect(outcome.status).toBe("partial");
    expect(outcome.errors).toHaveLength(1);
  });
});
