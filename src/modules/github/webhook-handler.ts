import type { GitHubStore } from "./store";
import type { PendingDelivery } from "./types";
import { hashWebhookPayload, verifyGitHubSignature } from "./verify";

export interface WebhookRequestInput {
  rawBody: string;
  signature: string | null;
  deliveryId: string | null;
  eventType: string | null;
}

export interface WebhookHandlerDeps {
  webhookSecret: string;
  store: Pick<GitHubStore, "insertDelivery">;
  /** Schedule asynchronous processing (e.g. Next.js after()). */
  scheduleProcessing?: (delivery: PendingDelivery) => void;
  now?: () => Date;
}

export interface WebhookHandlerResult {
  status: number;
  body: Record<string, unknown>;
}

function numOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Secure webhook ingestion:
 * 1. HMAC-SHA256 signature verified against the raw body (timing-safe).
 * 2. Delivery ID + event type required; payload must parse as JSON.
 * 3. The delivery is persisted (deduplicated by GitHub delivery ID)
 *    before acknowledgement, and processing is scheduled asynchronously.
 * Payload contents are never treated as authorization evidence.
 */
export async function handleGitHubWebhook(
  input: WebhookRequestInput,
  deps: WebhookHandlerDeps,
): Promise<WebhookHandlerResult> {
  if (!deps.webhookSecret) {
    return { status: 500, body: { error: "Webhook is not configured" } };
  }
  if (
    !verifyGitHubSignature(input.rawBody, input.signature, deps.webhookSecret)
  ) {
    return { status: 401, body: { error: "Invalid signature" } };
  }
  if (!input.deliveryId || !input.eventType) {
    return {
      status: 400,
      body: { error: "Missing delivery ID or event type" },
    };
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(input.rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Payload is not a JSON object");
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return { status: 400, body: { error: "Malformed payload" } };
  }

  const repository =
    payload.repository && typeof payload.repository === "object"
      ? (payload.repository as Record<string, unknown>)
      : {};
  const installation =
    payload.installation && typeof payload.installation === "object"
      ? (payload.installation as Record<string, unknown>)
      : {};
  const action = typeof payload.action === "string" ? payload.action : null;

  const inserted = await deps.store.insertDelivery({
    deliveryId: input.deliveryId,
    eventType: input.eventType,
    action,
    githubInstallationId: numOf(installation.id),
    githubRepositoryId: numOf(repository.id),
    payload,
    payloadHash: hashWebhookPayload(input.rawBody),
  });

  if (inserted.duplicate) {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  deps.scheduleProcessing?.({
    id: inserted.id,
    deliveryId: input.deliveryId,
    eventType: input.eventType,
    action,
    githubInstallationId: numOf(installation.id),
    githubRepositoryId: numOf(repository.id),
    payload,
    payloadHash: hashWebhookPayload(input.rawBody),
    attempts: 0,
    status: "received",
    receivedAt: (deps.now?.() ?? new Date()).toISOString(),
  });

  return { status: 200, body: { ok: true, duplicate: false } };
}
