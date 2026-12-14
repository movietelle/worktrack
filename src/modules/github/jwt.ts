import { createSign, createVerify } from "node:crypto";

/**
 * GitHub App JSON Web Tokens (RS256), minted server-side from the app
 * private key. GitHub requires iat/exp with a maximum 10-minute lifetime;
 * we use a 9-minute window backdated 60s for clock skew. No third-party
 * dependency is needed — Node's built-in crypto signs RS256 directly.
 */

function base64Url(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export interface AppJwtOptions {
  nowSeconds?: number;
}

export function createGitHubAppJwt(
  appId: string,
  privateKeyPem: string,
  options: AppJwtOptions = {},
): string {
  if (!appId) throw new Error("GITHUB_APP_ID is not configured");
  if (!privateKeyPem)
    throw new Error("GITHUB_APP_PRIVATE_KEY is not configured");

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64Url(signer.sign(privateKeyPem));
  return `${signingInput}.${signature}`;
}

/** Test/verification helper: returns true when `token` verifies under `publicKeyPem`. */
export function verifyGitHubAppJwt(
  token: string,
  publicKeyPem: string,
): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [header, payload, signature] = parts as [string, string, string];
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${header}.${payload}`);
  verifier.end();
  const sig = Buffer.from(
    signature.replace(/-/g, "+").replace(/_/g, "/"),
    "base64",
  );
  try {
    return verifier.verify(publicKeyPem, sig);
  } catch {
    return false;
  }
}
