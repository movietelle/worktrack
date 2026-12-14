import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** SHA-256 hex digest of the raw webhook body (stored for diagnostics). */
export function hashWebhookPayload(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

function toBuffer(body: string | Uint8Array): Buffer {
  return typeof body === "string"
    ? Buffer.from(body, "utf8")
    : Buffer.from(body);
}

/**
 * Verify an `x-hub-signature-256` header (`sha256=<hex>`) against the
 * original request body using HMAC-SHA256 and a timing-safe comparison.
 * Returns false for missing/malformed signatures or an empty secret —
 * callers must reject such deliveries.
 */
export function verifyGitHubSignature(
  rawBody: string | Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string,
): boolean {
  if (!secret || !signatureHeader) return false;
  const expectedHex = createHmac("sha256", secret)
    .update(toBuffer(rawBody))
    .digest("hex");
  const expected = `sha256=${expectedHex}`;
  const provided = signatureHeader.trim();
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Timing-safe equality for shared secrets (e.g. the cron bearer token). */
export function timingSafeSecretEquals(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
