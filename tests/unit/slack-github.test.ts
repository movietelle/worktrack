import { afterEach, describe, expect, it, vi } from "vitest";
import { processDelivery } from "@/modules/github/process";
import type { PendingDelivery } from "@/modules/github/types";
import {
  buildGitHubPushMessage,
  type GitHubCommitNotification,
  sendGitHubPushNotification,
} from "@/modules/slack/github";
import {
  FakeGitHubStore,
  fakeNormalizedRepo,
} from "../helpers/fake-github-store";

const commit = (
  over: Partial<GitHubCommitNotification> = {},
): GitHubCommitNotification => ({
  sha: "aaa111bbb222",
  title: "feat: endpoint",
  url: "https://github.com/acme/api/commit/aaa111bbb222",
  authorLogin: "eve-gh",
  authorName: "Eve",
  branch: "main",
  ...over,
});

describe("buildGitHubPushMessage", () => {
  it("lists commits with linked short SHAs, repo, and branch", () => {
    const message = buildGitHubPushMessage("acme/api", [
      commit(),
      commit({
        sha: "ccc333ddd444",
        title: "fix: typo",
        authorLogin: "sam-gh",
      }),
    ]);
    expect(message.text).toBe("2 new commits pushed to acme/api");
    const section = message.blocks[0]?.text?.text ?? "";
    expect(section).toContain("*acme/api*");
    expect(section).toContain("`main`");
    expect(section).toContain(
      "<https://github.com/acme/api/commit/aaa111bbb222|aaa111b>",
    );
    expect(section).toContain("feat: endpoint (@eve-gh)");
    expect(section).toContain("fix: typo (@sam-gh)");
  });

  it("caps listed commits and summarizes the rest", () => {
    const commits = Array.from({ length: 12 }, (_, i) =>
      commit({ sha: `sha${i}`.padEnd(10, "0"), title: `c${i}` }),
    );
    const section =
      buildGitHubPushMessage("acme/api", commits).blocks[0]?.text?.text ?? "";
    expect(section).toContain("c9");
    expect(section).not.toContain("c10");
    expect(section).toContain("…and 2 more");
  });

  it("escapes mrkdwn in titles and falls back without url/login", () => {
    const section =
      buildGitHubPushMessage("acme/api", [
        commit({ title: "a < b & c > d", url: null, authorLogin: null }),
      ]).blocks[0]?.text?.text ?? "";
    expect(section).toContain("a &lt; b &amp; c &gt; d");
    expect(section).toContain("(Eve)");
  });
});

describe("sendGitHubPushNotification", () => {
  it("skips when the GitHub webhook is not configured", async () => {
    let called = false;
    const fetchFn = (async () => {
      called = true;
      return new Response("ok");
    }) as typeof fetch;
    const result = await sendGitHubPushNotification("acme/api", [commit()], {
      config: {
        webhookUrl: "https://hooks.slack.com/services/T1/B1/x",
        githubWebhookUrl: null,
      },
      fetchFn,
    });
    expect(result.status).toBe("skipped");
    expect(called).toBe(false);
  });

  it("posts to the GitHub webhook URL, not the attendance one", async () => {
    const urls: string[] = [];
    const fetchFn = (async (url: string) => {
      urls.push(url);
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const result = await sendGitHubPushNotification("acme/api", [commit()], {
      config: {
        webhookUrl: "https://hooks.slack.com/services/T1/B1/attendance",
        githubWebhookUrl: "https://hooks.slack.com/services/T1/B1/commits",
      },
      fetchFn,
    });
    expect(result).toEqual({ status: "sent", httpStatus: 200 });
    expect(urls).toEqual(["https://hooks.slack.com/services/T1/B1/commits"]);
  });
});

function pushDelivery(): PendingDelivery {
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
    payload: {
      ref: "refs/heads/main",
      repository: { id: 1001, full_name: "acme/api" },
      installation: { id: 555001 },
      sender: { id: 1001, login: "eve-gh" },
      commits: [
        {
          id: "aaa111bbb222",
          message: "feat: endpoint",
          timestamp: "2026-12-14T09:00:00Z",
          url: "https://github.com/acme/api/commit/aaa111bbb222",
          author: { name: "Eve" },
        },
      ],
    },
  };
}

async function seedStore() {
  const store = new FakeGitHubStore();
  const installation = await store.upsertInstallation({
    githubInstallationId: 555001,
    accountId: 9001,
    accountLogin: "acme",
    accountType: "Organization",
  });
  await store.upsertRepositories(installation.uuid, [fakeNormalizedRepo()]);
  return store;
}

describe("processDelivery Slack notifications", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("notifies once for a new push and not again on redelivery", async () => {
    vi.stubEnv(
      "SLACK_GITHUB_WEBHOOK_URL",
      "https://hooks.slack.com/services/T1/B1/commits",
    );
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ""));
      return new Response("ok", { status: 200 });
    });
    const store = await seedStore();
    const row = pushDelivery();
    store.deliveries.set(row.id, row);

    const outcome = await processDelivery(row, store);
    expect(outcome.status).toBe("processed");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("acme/api");
    expect(bodies[0]).toContain("feat: endpoint");
    expect(bodies[0]).toContain("(Eve)");
    expect(bodies[0]).not.toContain("@eve-gh");

    await processDelivery({ ...row, status: "received", attempts: 0 }, store);
    expect(bodies).toHaveLength(1);
  });

  it("does not call Slack when the GitHub webhook is unset", async () => {
    vi.stubEnv("SLACK_GITHUB_WEBHOOK_URL", "");
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      calls += 1;
      return new Response("ok");
    });
    const store = await seedStore();
    const row = pushDelivery();
    store.deliveries.set(row.id, row);

    const outcome = await processDelivery(row, store);
    expect(outcome.status).toBe("processed");
    expect(calls).toBe(0);
  });
});
