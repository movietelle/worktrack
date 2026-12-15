/** Shared GitHub integration types. Raw payloads stay server-side. */

/**
 * Usage bounds: the activity page shows only the most recent commits and
 * reconciliation pulls only the most recent commits per repository, so
 * GitHub API responses and Supabase writes stay small.
 */
export const RECENT_COMMIT_LIMIT = 10;
export const MAX_COMMITS_PER_REPO = 10;

export interface GitHubActorRef {
  id: number;
  login: string;
}

export interface NormalizedRepository {
  githubRepositoryId: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  ownerGithubId: number | null;
  defaultBranch: string | null;
  visibility: string | null;
  isArchived: boolean;
}

export interface NormalizedInstallation {
  githubInstallationId: number;
  accountId: number;
  accountLogin: string;
  accountType: string;
}

/** One normalized activity, ready to persist (see github_activities). */
export interface ActivityDraft {
  dedupeKey: string;
  activityType:
    | "commit"
    | "pull_request"
    | "pull_request_review"
    | "issue"
    | "issue_comment"
    | "release";
  action: string | null;
  githubRepositoryId: number | null;
  githubInstallationId: number | null;
  githubActorId: number | null;
  githubUsername: string | null;
  externalRefType: string | null;
  externalRefId: number | null;
  externalRefNumber: number | null;
  externalRefUrl: string | null;
  title: string | null;
  occurredAt: string;
  source: "webhook" | "reconciliation";
  metadata: Record<string, unknown>;
}

export interface WebhookDeliveryInput {
  deliveryId: string;
  eventType: string;
  action: string | null;
  githubInstallationId: number | null;
  githubRepositoryId: number | null;
  payload: Record<string, unknown>;
  payloadHash: string;
}

export interface PendingDelivery extends WebhookDeliveryInput {
  id: string;
  attempts: number;
  status: string;
  receivedAt: string;
}

export interface SyncedRepositoryRef {
  id: string;
  githubRepositoryId: number;
  fullName: string;
  ownerLogin: string;
  name: string;
  installationUuid: string;
  githubInstallationId: number;
}

export interface InstallationRef {
  uuid: string;
  githubInstallationId: number;
  accountLogin: string;
}
