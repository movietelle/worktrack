import type { RawCommit, RawPullRequest } from "./client";
import type { ActivityDraft, GitHubActorRef } from "./types";
import { numOf as num, recordOf as record, strOf as str } from "./values";

export const SUPPORTED_WEBHOOK_EVENTS = new Set([
  "push",
  "pull_request",
  "pull_request_review",
  "issues",
  "issue_comment",
  "release",
  "installation",
  "installation_repositories",
  "repository",
]);

function truncate(value: string | null, max = 500): string | null {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
function firstLine(value: string | null): string | null {
  if (!value) return null;
  return truncate(value.split("\n")[0]?.trim() || null);
}

function actorOf(value: unknown): GitHubActorRef | null {
  const raw = record(value);
  const id = num(raw.id);
  const login = str(raw.login);
  if (id === null || !login) return null;
  return { id, login };
}

function base(
  payload: Record<string, unknown>,
  partial: Partial<ActivityDraft>,
): ActivityDraft {
  const repository = record(payload.repository);
  const installation = record(payload.installation);
  const { metadata: partialMetadata, ...restPartial } = partial;
  return {
    dedupeKey: "",
    activityType: "commit",
    action: null,
    githubRepositoryId: num(repository.id),
    githubInstallationId: num(installation.id),
    githubActorId: null,
    githubUsername: null,
    externalRefType: null,
    externalRefId: null,
    externalRefNumber: null,
    externalRefUrl: null,
    title: null,
    occurredAt: new Date(0).toISOString(),
    source: "webhook",
    ...restPartial,
    metadata: {
      repositoryFullName: str(repository.full_name),
      ...partialMetadata,
    },
  };
}

function applyActor(draft: ActivityDraft, actor: GitHubActorRef | null) {
  if (actor) {
    draft.githubActorId = actor.id;
    draft.githubUsername = actor.login;
  }
}

export function normalizeWebhookEvent(
  eventType: string,
  payload: Record<string, unknown>,
): ActivityDraft[] {
  const action = str(payload.action);
  const sender = actorOf(payload.sender);

  switch (eventType) {
    case "push": {
      const repository = record(payload.repository);
      const ref = str(payload.ref);
      const commits = Array.isArray(payload.commits) ? payload.commits : [];
      const drafts: ActivityDraft[] = [];
      for (const item of commits) {
        const commit = record(item);
        const sha = str(commit.id) ?? str(commit.sha);
        if (!sha) continue;
        const timestamp =
          str(commit.timestamp) ??
          str(record(payload.head_commit).timestamp) ??
          str(repository.pushed_at) ??
          undefined;
        const draft = base(payload, {
          dedupeKey: `commit:${sha}`,
          activityType: "commit",
          action,
          externalRefType: "commit",
          externalRefId: null,
          externalRefUrl: str(commit.url),
          title: firstLine(str(commit.message)),
          occurredAt: timestamp ?? new Date(0).toISOString(),
          metadata: {
            branch: ref?.replace(/^refs\/heads\//, "") ?? null,
            authorName: str(record(commit.author).name),
            authorUsername: str(record(commit.author).username),
            distinct: commit.distinct === true,
          },
        });
        const authorActor = actorOf(commit.author);
        if (authorActor) {
          applyActor(draft, authorActor);
        } else {
          const authorUsername = str(record(commit.author).username);
          if (authorUsername) draft.githubUsername = authorUsername;
        }
        drafts.push(draft);
      }
      return drafts;
    }
    case "pull_request": {
      const pr = record(payload.pull_request);
      const id = num(pr.id);
      if (id === null) return [];
      const updatedAt = str(pr.updated_at) ?? str(pr.created_at);
      const draft = base(payload, {
        dedupeKey: `pull_request:${id}:${action ?? "unknown"}:${updatedAt ?? ""}`,
        activityType: "pull_request",
        action,
        externalRefType: "pull_request",
        externalRefId: id,
        externalRefNumber: num(pr.number),
        externalRefUrl: str(pr.html_url),
        title: truncate(str(pr.title)),
        occurredAt:
          (action === "closed" &&
            (str(pr.merged_at) ?? str(pr.closed_at) ?? updatedAt)) ||
          (action === "opened" ? str(pr.created_at) : updatedAt) ||
          new Date(0).toISOString(),
        metadata: {
          merged: pr.merged === true,
          draft: pr.draft === true,
          baseRef: str(record(pr.base).ref),
          headRef: str(record(pr.head).ref),
        },
      });
      applyActor(draft, sender);
      return [draft];
    }
    case "pull_request_review": {
      const review = record(payload.review);
      const id = num(review.id);
      const pr = record(payload.pull_request);
      if (id === null) return [];
      const draft = base(payload, {
        dedupeKey: `pull_request_review:${id}`,
        activityType: "pull_request_review",
        action,
        externalRefType: "pull_request_review",
        externalRefId: id,
        externalRefNumber: num(pr.number),
        externalRefUrl: str(review.html_url) ?? str(pr.html_url),
        title: truncate(str(pr.title)),
        occurredAt:
          str(review.submitted_at) ??
          str(review.updated_at) ??
          new Date(0).toISOString(),
        metadata: { state: str(review.state) },
      });
      applyActor(draft, sender ?? actorOf(review.user));
      return [draft];
    }
    case "issues": {
      const issue = record(payload.issue);
      const id = num(issue.id);
      if (id === null) return [];
      const updatedAt = str(issue.updated_at) ?? str(issue.created_at);
      const draft = base(payload, {
        dedupeKey: `issue:${id}:${action ?? "unknown"}:${updatedAt ?? ""}`,
        activityType: "issue",
        action,
        externalRefType: "issue",
        externalRefId: id,
        externalRefNumber: num(issue.number),
        externalRefUrl: str(issue.html_url),
        title: truncate(str(issue.title)),
        occurredAt:
          (action === "opened" ? str(issue.created_at) : updatedAt) ??
          new Date(0).toISOString(),
        metadata: {
          state: str(issue.state),
          labels: Array.isArray(issue.labels)
            ? issue.labels
                .map((l) => str(record(l).name))
                .filter((n): n is string => Boolean(n))
                .slice(0, 20)
            : [],
        },
      });
      applyActor(draft, sender);
      return [draft];
    }
    case "issue_comment": {
      const comment = record(payload.comment);
      const issue = record(payload.issue);
      const id = num(comment.id);
      if (id === null) return [];
      const draft = base(payload, {
        dedupeKey: `issue_comment:${id}:${action ?? "unknown"}`,
        activityType: "issue_comment",
        action,
        externalRefType: "issue_comment",
        externalRefId: id,
        externalRefNumber: num(issue.number),
        externalRefUrl: str(comment.html_url) ?? str(issue.html_url),
        title: truncate(str(issue.title)),
        occurredAt:
          str(comment.updated_at) ??
          str(comment.created_at) ??
          new Date(0).toISOString(),
        metadata: {
          onPullRequest: issue.pull_request !== undefined,
        },
      });
      applyActor(draft, sender);
      return [draft];
    }
    case "release": {
      const release = record(payload.release);
      const id = num(release.id);
      if (id === null) return [];
      const draft = base(payload, {
        dedupeKey: `release:${id}:${action ?? "unknown"}`,
        activityType: "release",
        action,
        externalRefType: "release",
        externalRefId: id,
        externalRefNumber: null,
        externalRefUrl: str(release.html_url),
        title: truncate(str(release.name) ?? str(release.tag_name)),
        occurredAt:
          str(release.published_at) ??
          str(release.created_at) ??
          new Date(0).toISOString(),
        metadata: {
          tagName: str(release.tag_name),
          draft: release.draft === true,
          prerelease: release.prerelease === true,
        },
      });
      applyActor(draft, sender);
      return [draft];
    }
    default:
      return [];
  }
}

export function normalizeApiPullRequest(
  pr: RawPullRequest,
  githubRepositoryId: number,
  githubInstallationId: number | null,
): ActivityDraft {
  const updatedAt = pr.updatedAt ?? pr.createdAt ?? new Date(0).toISOString();
  const action =
    pr.merged || pr.mergedAt
      ? "merged"
      : pr.state === "closed"
        ? "closed"
        : "opened";
  return {
    dedupeKey: `pull_request:${pr.id}:reconcile:${updatedAt}`,
    activityType: "pull_request",
    action,
    githubRepositoryId,
    githubInstallationId,
    githubActorId: pr.authorId,
    githubUsername: pr.authorLogin,
    externalRefType: "pull_request",
    externalRefId: pr.id,
    externalRefNumber: pr.number,
    externalRefUrl: pr.htmlUrl,
    title: truncate(pr.title),
    occurredAt:
      pr.mergedAt ??
      pr.closedAt ??
      pr.updatedAt ??
      pr.createdAt ??
      new Date(0).toISOString(),
    source: "reconciliation",
    metadata: {
      merged: pr.merged || Boolean(pr.mergedAt),
      state: pr.state,
    },
  };
}

export function normalizeApiCommit(
  commit: RawCommit,
  githubRepositoryId: number,
  githubInstallationId: number | null,
): ActivityDraft {
  return {
    dedupeKey: `commit:${commit.sha}`,
    activityType: "commit",
    action: null,
    githubRepositoryId,
    githubInstallationId,
    githubActorId: commit.authorId,
    githubUsername: commit.authorLogin,
    externalRefType: "commit",
    externalRefId: null,
    externalRefNumber: null,
    externalRefUrl: commit.htmlUrl,
    title: truncate(commit.message),
    occurredAt: commit.committedAt ?? new Date(0).toISOString(),
    source: "reconciliation",
    metadata: { authorName: commit.authorName },
  };
}
