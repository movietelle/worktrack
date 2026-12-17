import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { normalizeWebhookEvent } from "@/modules/github/normalize";
import { verifyGitHubSignature } from "@/modules/github/verify";
import { handleGitHubWebhook } from "@/modules/github/webhook-handler";
import { FakeGitHubStore } from "../helpers/fake-github-store";

const SECRET = "test-webhook-secret";

function sign(body: string, secret = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

const PUSH_PAYLOAD = {
  ref: "refs/heads/main",
  repository: { id: 1001, full_name: "acme/api" },
  installation: { id: 555001 },
  sender: { id: 1001, login: "eve-gh" },
  commits: [
    {
      id: "aaa111",
      message: "feat: add endpoint\n\nbody",
      timestamp: "2026-12-14T09:00:00Z",
      url: "https://github.com/acme/api/commit/aaa111",
      author: { name: "Eve", username: "eve-gh" },
    },
    {
      id: "bbb222",
      message: "fix: typo",
      timestamp: "2026-12-14T09:05:00Z",
      url: "https://github.com/acme/api/commit/bbb222",
      author: { name: "Eve" },
    },
  ],
};

describe("verifyGitHubSignature", () => {
  it("accepts a valid signature over the raw body", () => {
    const body = JSON.stringify(PUSH_PAYLOAD);
    expect(verifyGitHubSignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets, and missing signatures", () => {
    const body = JSON.stringify(PUSH_PAYLOAD);
    expect(verifyGitHubSignature(`${body} `, sign(body), SECRET)).toBe(false);
    expect(verifyGitHubSignature(body, sign(body, "other"), SECRET)).toBe(
      false,
    );
    expect(verifyGitHubSignature(body, null, SECRET)).toBe(false);
    expect(verifyGitHubSignature(body, undefined, SECRET)).toBe(false);
    expect(verifyGitHubSignature(body, "sha256=deadbeef", SECRET)).toBe(false);
    expect(verifyGitHubSignature(body, sign(body), "")).toBe(false);
  });
});

describe("normalizeWebhookEvent", () => {
  it("normalizes push commits with stable dedupe keys", () => {
    const drafts = normalizeWebhookEvent("push", PUSH_PAYLOAD as never);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({
      dedupeKey: "commit:aaa111",
      activityType: "commit",
      githubActorId: null,
      githubUsername: "eve-gh",
      githubRepositoryId: 1001,
      title: "feat: add endpoint",
    });
    expect(drafts[0]?.metadata.repositoryFullName).toBe("acme/api");
    expect(drafts[0]?.metadata.authorUsername).toBe("eve-gh");
    expect(drafts[1]?.metadata.authorUsername).toBeNull();
  });

  it("normalizes pull requests, reviews, issues, comments, and releases", () => {
    const base = {
      repository: { id: 1001 },
      installation: { id: 555001 },
      sender: { id: 1001, login: "eve-gh" },
    };
    const pr = normalizeWebhookEvent("pull_request", {
      ...base,
      action: "opened",
      pull_request: {
        id: 7001,
        number: 42,
        title: "Add sync",
        html_url: "https://github.com/acme/api/pull/42",
        created_at: "2026-12-14T10:00:00Z",
        updated_at: "2026-12-14T10:00:00Z",
        merged: false,
      },
    });
    expect(pr[0]).toMatchObject({
      dedupeKey: "pull_request:7001:opened:2026-12-14T10:00:00Z",
      activityType: "pull_request",
      externalRefNumber: 42,
    });

    const review = normalizeWebhookEvent("pull_request_review", {
      ...base,
      action: "submitted",
      review: {
        id: 8001,
        state: "approved",
        submitted_at: "2026-12-14T11:00:00Z",
        html_url: "https://example.test/r",
      },
      pull_request: { id: 7001, number: 42, title: "Add sync" },
    });
    expect(review[0]).toMatchObject({
      dedupeKey: "pull_request_review:8001",
      activityType: "pull_request_review",
    });

    const issue = normalizeWebhookEvent("issues", {
      ...base,
      action: "opened",
      issue: {
        id: 6001,
        number: 7,
        title: "Bug",
        html_url: "https://example.test/i",
        created_at: "2026-12-14T12:00:00Z",
        updated_at: "2026-12-14T12:00:00Z",
        state: "open",
        labels: [{ name: "bug" }],
      },
    });
    expect(issue[0]).toMatchObject({
      dedupeKey: "issue:6001:opened:2026-12-14T12:00:00Z",
      activityType: "issue",
    });

    const comment = normalizeWebhookEvent("issue_comment", {
      ...base,
      action: "created",
      comment: {
        id: 5001,
        created_at: "2026-12-14T13:00:00Z",
        html_url: "https://example.test/c",
      },
      issue: { id: 6001, number: 7, title: "Bug" },
    });
    expect(comment[0]).toMatchObject({
      dedupeKey: "issue_comment:5001:created",
      activityType: "issue_comment",
    });

    const release = normalizeWebhookEvent("release", {
      ...base,
      action: "published",
      release: {
        id: 4001,
        tag_name: "v1.0.0",
        name: "v1.0.0",
        html_url: "https://example.test/rel",
        published_at: "2026-12-14T14:00:00Z",
      },
    });
    expect(release[0]).toMatchObject({
      dedupeKey: "release:4001:published",
      activityType: "release",
    });
  });

  it("returns no activities for installation/repository events", () => {
    expect(
      normalizeWebhookEvent("installation", { action: "created" }),
    ).toEqual([]);
    expect(normalizeWebhookEvent("ping", {})).toEqual([]);
  });
});

function input(
  body: string,
  overrides: Partial<Parameters<typeof handleGitHubWebhook>[0]> = {},
) {
  return {
    rawBody: body,
    signature: sign(body),
    deliveryId: "delivery-1",
    eventType: "push",
    ...overrides,
  };
}

describe("handleGitHubWebhook", () => {
  it("persists a valid delivery and schedules processing", async () => {
    const store = new FakeGitHubStore();
    let scheduled = 0;
    const body = JSON.stringify(PUSH_PAYLOAD);
    const result = await handleGitHubWebhook(input(body), {
      webhookSecret: SECRET,
      store,
      scheduleProcessing: () => {
        scheduled += 1;
      },
    });
    expect(result.status).toBe(200);
    expect(store.deliveries.size).toBe(1);
    expect(scheduled).toBe(1);
  });

  it("rejects invalid and missing signatures without persisting", async () => {
    const store = new FakeGitHubStore();
    const body = JSON.stringify(PUSH_PAYLOAD);
    const bad = await handleGitHubWebhook(
      input(body, { signature: "sha256=0".repeat(1) }),
      {
        webhookSecret: SECRET,
        store,
      },
    );
    expect(bad.status).toBe(401);
    const missing = await handleGitHubWebhook(
      input(body, { signature: null }),
      {
        webhookSecret: SECRET,
        store,
      },
    );
    expect(missing.status).toBe(401);
    expect(store.deliveries.size).toBe(0);
  });

  it("rejects missing delivery/event headers and malformed payloads", async () => {
    const store = new FakeGitHubStore();
    const body = JSON.stringify(PUSH_PAYLOAD);
    expect(
      (
        await handleGitHubWebhook(input(body, { deliveryId: null }), {
          webhookSecret: SECRET,
          store,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await handleGitHubWebhook(input(body, { eventType: null }), {
          webhookSecret: SECRET,
          store,
        })
      ).status,
    ).toBe(400);
    const malformed = "{not json";
    expect(
      (
        await handleGitHubWebhook(input(malformed), {
          webhookSecret: SECRET,
          store,
        })
      ).status,
    ).toBe(400);
    expect(store.deliveries.size).toBe(0);
  });

  it("deduplicates repeated delivery IDs", async () => {
    const store = new FakeGitHubStore();
    const body = JSON.stringify(PUSH_PAYLOAD);
    const deps = { webhookSecret: SECRET, store };
    await handleGitHubWebhook(input(body), deps);
    const second = await handleGitHubWebhook(input(body), deps);
    expect(second.body).toMatchObject({ duplicate: true });
    expect(store.deliveries.size).toBe(1);
  });

  it("fails closed when the webhook secret is not configured", async () => {
    const store = new FakeGitHubStore();
    const body = JSON.stringify(PUSH_PAYLOAD);
    const result = await handleGitHubWebhook(input(body), {
      webhookSecret: "",
      store,
    });
    expect(result.status).toBe(503);
    expect(store.deliveries.size).toBe(0);
  });
});
