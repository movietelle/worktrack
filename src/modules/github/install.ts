import { randomBytes, createHash } from "node:crypto";
import type { InstallationRef, NormalizedInstallation } from "./types";

/**
 * Installation callback handling. The one-time `state` issued to the
 * initiating admin is stored only as a SHA-256 hash, is single-use, and
 * expires after 15 minutes; the installation itself is always re-read
 * through the GitHub API before anything is persisted, and (when
 * GITHUB_ORG_LOGIN is configured) must belong to that organization.
 */

export function hashInstallState(state: string): string {
  return createHash("sha256").update(state, "utf8").digest("hex");
}

export function generateInstallState(): { state: string; stateHash: string } {
  const state = randomBytes(32).toString("hex");
  return { state, stateHash: hashInstallState(state) };
}

export interface InstallationCallbackDeps {
  /** Atomically consume a state hash; returns the initiator's profile ID. */
  consumeState(stateHash: string): Promise<string | null>;
  /** Fetch and verify the installation through the GitHub API. */
  fetchInstallation(
    githubInstallationId: number,
  ): Promise<NormalizedInstallation>;
  upsertInstallation(info: NormalizedInstallation): Promise<InstallationRef>;
  /** Best-effort initial repository sync. */
  syncNow?: (installation: InstallationRef) => Promise<void>;
  expectedOrgLogin?: string | null;
  githubAppId?: string | null;
}

export type InstallationCallbackResult =
  | {
      ok: true;
      installation: InstallationRef;
      initiatorId: string;
      syncError?: string;
    }
  | { ok: false; error: string; code: string };

const ACCEPTED_SETUP_ACTIONS = new Set(["install", "update", "request"]);

export async function completeInstallationCallback(
  params: {
    installationId: string | null;
    setupAction: string | null;
    state: string | null;
  },
  deps: InstallationCallbackDeps,
): Promise<InstallationCallbackResult> {
  const installationId = Number.parseInt(params.installationId ?? "", 10);
  if (!Number.isFinite(installationId) || installationId <= 0) {
    return {
      ok: false,
      code: "invalid_installation",
      error: "Missing or invalid installation ID.",
    };
  }
  if (params.setupAction && !ACCEPTED_SETUP_ACTIONS.has(params.setupAction)) {
    return {
      ok: false,
      code: "cancelled",
      error: "GitHub installation was cancelled or not completed.",
    };
  }
  if (!params.state) {
    return {
      ok: false,
      code: "invalid_state",
      error: "Missing installation state.",
    };
  }

  const initiatorId = await deps.consumeState(hashInstallState(params.state));
  if (!initiatorId) {
    return {
      ok: false,
      code: "invalid_state",
      error: "Installation state is invalid, expired, or already used.",
    };
  }

  let info: NormalizedInstallation;
  try {
    info = await deps.fetchInstallation(installationId);
  } catch {
    return {
      ok: false,
      code: "verification_failed",
      error: "Could not verify the installation with GitHub.",
    };
  }

  if (
    deps.expectedOrgLogin &&
    info.accountLogin.toLowerCase() !== deps.expectedOrgLogin.toLowerCase()
  ) {
    return {
      ok: false,
      code: "wrong_organization",
      error:
        "The installation does not belong to the expected GitHub organization.",
    };
  }

  const installation = await deps.upsertInstallation(info);
  let syncError: string | undefined;
  if (deps.syncNow) {
    try {
      await deps.syncNow(installation);
    } catch (error) {
      syncError =
        error instanceof Error ? error.message : "Initial sync failed.";
    }
  }
  return { ok: true, installation, initiatorId, syncError };
}
