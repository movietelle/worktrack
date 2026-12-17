import { describe, expect, it, vi } from "vitest";
import {
  resolveEmployeeId,
  validateMappingSet,
} from "@/modules/github/attribution";
import {
  completeInstallationCallback,
  generateInstallState,
} from "@/modules/github/install";
import type {
  InstallationRef,
  NormalizedInstallation,
} from "@/modules/github/types";
import { linkGitHubIdentitySchema } from "@/modules/github/validations/github";

function deps(overrides: Record<string, unknown> = {}) {
  const { state, stateHash } = generateInstallState();
  const consumed = new Set<string>();
  const initiator = "admin-1";
  return {
    state,
    stateHash,
    deps: {
      peekState: vi.fn<(hash: string) => Promise<string | null>>(
        async (hash) => {
          if (hash !== stateHash || consumed.has(hash)) return null;
          return initiator;
        },
      ),
      expectedInitiatorId: initiator,
      consumeState: vi.fn<(hash: string) => Promise<string | null>>(
        async (hash) => {
          if (hash !== stateHash || consumed.has(hash)) return null;
          consumed.add(hash);
          return initiator;
        },
      ),
      fetchInstallation: vi.fn<(id: number) => Promise<NormalizedInstallation>>(
        async () => ({
          githubInstallationId: 555001,
          accountId: 9001,
          accountLogin: "acme",
          accountType: "Organization",
        }),
      ),
      upsertInstallation: vi.fn<
        (info: NormalizedInstallation) => Promise<InstallationRef>
      >(async () => ({
        uuid: "inst-1",
        githubInstallationId: 555001,
        accountLogin: "acme",
      })),
      syncNow: vi.fn<() => Promise<void>>(async () => undefined),
      expectedOrgLogin: "acme",
      ...overrides,
    },
  };
}

describe("installation callback", () => {
  it("accepts a valid callback, consumes state once, and syncs", async () => {
    const { state, deps: d } = deps();
    const params = { installationId: "555001", setupAction: "install", state };
    const result = await completeInstallationCallback(params, d as never);
    expect(result.ok).toBe(true);
    expect(d.syncNow).toHaveBeenCalledTimes(1);

    const replay = await completeInstallationCallback(params, d as never);
    expect(replay).toMatchObject({ ok: false, code: "invalid_state" });
  });

  it("rejects callbacks from a different administrator before consuming state", async () => {
    const { state, deps: d } = deps({ expectedInitiatorId: "admin-2" });
    const result = await completeInstallationCallback(
      { installationId: "555001", setupAction: "install", state },
      d as never,
    );
    expect(result).toMatchObject({ ok: false, code: "wrong_initiator" });
    expect(d.consumeState).not.toHaveBeenCalled();
    expect(d.upsertInstallation).not.toHaveBeenCalled();
  });

  it("rejects invalid state and wrong-organization installations", async () => {
    const bad = deps();
    const invalid = await completeInstallationCallback(
      { installationId: "555001", setupAction: "install", state: "forged" },
      bad.deps as never,
    );
    expect(invalid.ok).toBe(false);

    const wrong = deps({
      fetchInstallation: async () => ({
        githubInstallationId: 555001,
        accountId: 1,
        accountLogin: "evil-corp",
        accountType: "Organization",
      }),
    });
    const wrongResult = await completeInstallationCallback(
      { installationId: "555001", setupAction: "install", state: wrong.state },
      wrong.deps as never,
    );
    expect(wrongResult).toMatchObject({
      ok: false,
      code: "wrong_organization",
    });
    expect(wrong.deps.upsertInstallation).not.toHaveBeenCalled();
  });

  it("rejects missing installation IDs and cancelled setups", async () => {
    const { state, deps: d } = deps();
    const missing = await completeInstallationCallback(
      { installationId: null, setupAction: "install", state },
      d as never,
    );
    expect(missing.ok).toBe(false);

    const { state: state2, deps: d2 } = deps();
    const cancelled = await completeInstallationCallback(
      { installationId: "555001", setupAction: "cancelled", state: state2 },
      d2 as never,
    );
    expect(cancelled).toMatchObject({ ok: false, code: "cancelled" });
    expect(d2.consumeState).not.toHaveBeenCalled();
  });
});

describe("attribution", () => {
  it("resolves employees by immutable GitHub user ID only", () => {
    const mappings = new Map([[1001, "emp-eve"]]);
    expect(resolveEmployeeId(1001, mappings)).toBe("emp-eve");
    expect(resolveEmployeeId(9999, mappings)).toBeNull();
    expect(resolveEmployeeId(null, mappings)).toBeNull();
  });

  it("follows renames because mapping keys on ID, not username", () => {
    const mappings = new Map([[1001, "emp-eve"]]);
    // A renamed account keeps ID 1001; resolution is unaffected.
    expect(resolveEmployeeId(1001, mappings)).toBe("emp-eve");
  });

  it("rejects duplicate mappings in both directions", () => {
    expect(
      validateMappingSet([
        { employeeId: "a", githubUserId: 1 },
        { employeeId: "b", githubUserId: 1 },
      ]),
    ).toMatch(/already linked/i);
    expect(
      validateMappingSet([
        { employeeId: "a", githubUserId: 1 },
        { employeeId: "a", githubUserId: 2 },
      ]),
    ).toMatch(/already has/i);
    expect(
      validateMappingSet([
        { employeeId: "a", githubUserId: 1 },
        { employeeId: "b", githubUserId: 2 },
      ]),
    ).toBeNull();
  });
});

describe("linkGitHubIdentitySchema", () => {
  const valid = {
    employee_id: "20000000-0000-4000-8000-000000000003",
    github_user_id: "1001",
    github_username: "eve-gh",
  };

  it("accepts valid links and coerces the user ID", () => {
    const parsed = linkGitHubIdentitySchema.parse(valid);
    expect(parsed.github_user_id).toBe(1001);
  });

  it("rejects invalid usernames and non-positive IDs", () => {
    expect(
      linkGitHubIdentitySchema.safeParse({
        ...valid,
        github_username: "bad name",
      }).success,
    ).toBe(false);
    expect(
      linkGitHubIdentitySchema.safeParse({ ...valid, github_user_id: "0" })
        .success,
    ).toBe(false);
    expect(
      linkGitHubIdentitySchema.safeParse({ ...valid, employee_id: "nope" })
        .success,
    ).toBe(false);
  });
});
