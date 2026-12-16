import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  GitHubApiError,
  GitHubClient,
  GitHubRateLimitError,
} from "@/modules/github/client";
import { createGitHubAppJwt, verifyGitHubAppJwt } from "@/modules/github/jwt";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const privatePem = privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString();
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

function makeClient(fetchFn: typeof fetch) {
  return new GitHubClient({
    appId: "12345",
    privateKey: privatePem,
    fetchFn,
    nowSeconds: () => 1_700_000_000,
  });
}

describe("GitHub App JWT", () => {
  it("signs an RS256 JWT that verifies with the public key", () => {
    const token = createGitHubAppJwt("12345", privatePem, {
      nowSeconds: 1_700_000_000,
    });
    expect(token.split(".")).toHaveLength(3);
    expect(verifyGitHubAppJwt(token, publicPem)).toBe(true);
  });

  it("fails when credentials are missing", () => {
    expect(() => createGitHubAppJwt("", privatePem)).toThrow(/GITHUB_APP_ID/);
    expect(() => createGitHubAppJwt("1", "")).toThrow(/PRIVATE_KEY/);
  });
});

describe("GitHubClient", () => {
  it("verifies an installation through the API", async () => {
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      expect(String(url)).toContain("/app/installations/555001");
      return jsonResponse({
        id: 555001,
        account: { id: 9001, login: "acme", type: "Organization" },
      });
    });
    const installation = await makeClient(
      fetchFn as typeof fetch,
    ).getInstallation(555001);
    expect(installation).toEqual({
      githubInstallationId: 555001,
      accountId: 9001,
      accountLogin: "acme",
      accountType: "Organization",
    });
    const auth = (
      fetchFn.mock.calls as unknown as Array<[string, RequestInit]>
    )[0]?.[1]?.headers as Record<string, string>;
    expect(auth.Authorization).toMatch(/^Bearer .+\..+\..+$/);
  });

  it("paginates installation repositories via the Link header", async () => {
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url, init) => {
      const path = String(url);
      if (path.endsWith("/access_tokens")) {
        return jsonResponse({
          token: "ghs_test",
          expires_at: "2099-01-01T00:00:00Z",
        });
      }
      if (path.includes("page=2")) {
        return jsonResponse({
          total_count: 3,
          repositories: [
            {
              id: 1003,
              name: "web",
              full_name: "acme/web",
              owner: { id: 9001, login: "acme" },
              default_branch: "main",
              visibility: "public",
              archived: false,
            },
          ],
        });
      }
      void init;
      return jsonResponse(
        {
          total_count: 3,
          repositories: [
            {
              id: 1001,
              name: "api",
              full_name: "acme/api",
              owner: { id: 9001, login: "acme" },
              default_branch: "main",
              visibility: "private",
              archived: false,
            },
            {
              id: 1002,
              name: "docs",
              full_name: "acme/docs",
              owner: { id: 9001, login: "acme" },
              default_branch: null,
              visibility: "private",
              archived: true,
            },
          ],
        },
        {
          headers: {
            Link: '<https://api.github.com/installation/repositories?per_page=100&page=2>; rel="next"',
          },
        },
      );
    });
    const repos = await makeClient(
      fetchFn as typeof fetch,
    ).listInstallationRepositories(555001);
    expect(repos.map((r) => r.githubRepositoryId)).toEqual([1001, 1002, 1003]);
    expect(repos[1]?.isArchived).toBe(true);
    const tokenCalls = fetchFn.mock.calls.filter(([u]) =>
      String(u).endsWith("/access_tokens"),
    );
    expect(tokenCalls).toHaveLength(1);
  });

  it("pulls only the requested number of most recent commits", async () => {
    const requested: string[] = [];
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      const path = String(url);
      if (path.endsWith("/access_tokens")) {
        return jsonResponse({ token: "ghs_test" });
      }
      requested.push(path);
      // Return more than requested to prove the client also caps results.
      return jsonResponse(
        Array.from({ length: 12 }, (_, i) => ({
          sha: `sha${i}`,
          html_url: `https://example.test/sha${i}`,
          commit: {
            message: `feat ${i}\nbody`,
            author: { date: "2026-12-14T09:00:00Z" },
            committer: { name: "Eve", date: "2026-12-14T09:00:00Z" },
          },
          author: { login: "eve-gh", id: 1001 },
        })),
      );
    });
    const commits = await makeClient(fetchFn as typeof fetch).listRecentCommits(
      555001,
      "acme",
      "api",
      {
        sinceIso: "2026-12-07T00:00:00.000Z",
        maxCommits: 10,
      },
    );
    expect(commits).toHaveLength(10);
    expect(commits[0]?.sha).toBe("sha0");
    expect(requested).toHaveLength(1);
    expect(requested[0]).toContain("/repos/acme/api/commits?");
    expect(requested[0]).toContain("per_page=10");
    expect(requested[0]).toContain("page=1");
    expect(decodeURIComponent(requested[0] ?? "")).toContain(
      "since=2026-12-07T00:00:00.000Z",
    );
  });

  it("reuses a cached installation token across calls until expiry", async () => {
    let tokenCalls = 0;
    let commitCalls = 0;
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      const path = String(url);
      if (path.endsWith("/access_tokens")) {
        tokenCalls += 1;
        return jsonResponse({
          token: `ghs_${tokenCalls}`,
          expires_at: "2099-01-01T00:00:00Z",
        });
      }
      commitCalls += 1;
      return jsonResponse([]);
    });
    const client = makeClient(fetchFn as typeof fetch);
    await client.listRecentCommits(555001, "acme", "api", {
      sinceIso: "2026-12-07T00:00:00.000Z",
    });
    await client.listRecentCommits(555001, "acme", "web", {
      sinceIso: "2026-12-07T00:00:00.000Z",
    });
    expect(commitCalls).toBe(2);
    expect(tokenCalls).toBe(1);
  });

  it("surfaces rate limiting as GitHubRateLimitError", async () => {
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      if (String(url).endsWith("/access_tokens")) {
        return jsonResponse({ token: "ghs_test" });
      }
      return jsonResponse(
        { message: "API rate limit exceeded" },
        {
          status: 403,
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": "1700003600",
            "retry-after": "60",
          },
        },
      );
    });
    await expect(
      makeClient(fetchFn as typeof fetch).listInstallationRepositories(555001),
    ).rejects.toBeInstanceOf(GitHubRateLimitError);
  });

  it("retries once with a fresh token after a 401 (expired token)", async () => {
    let repoCalls = 0;
    let tokenCalls = 0;
    const fetchFn = vi.fn<
      (url: string | URL | Request, init?: RequestInit) => Promise<Response>
    >(async (url) => {
      const path = String(url);
      if (path.endsWith("/access_tokens")) {
        tokenCalls += 1;
        return jsonResponse({ token: `ghs_${tokenCalls}` });
      }
      repoCalls += 1;
      if (repoCalls === 1)
        return jsonResponse({ message: "Bad credentials" }, { status: 401 });
      return jsonResponse({ total_count: 0, repositories: [] });
    });
    const repos = await makeClient(
      fetchFn as typeof fetch,
    ).listInstallationRepositories(555001);
    expect(repos).toEqual([]);
    expect(tokenCalls).toBe(2);
    expect(repoCalls).toBe(2);
  });

  it("throws GitHubApiError for other failures", async () => {
    const fetchFn = vi.fn<() => Promise<Response>>(async () =>
      jsonResponse({ message: "Not Found" }, { status: 404 }),
    );
    await expect(
      makeClient(fetchFn as typeof fetch).getInstallation(999),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      makeClient(fetchFn as typeof fetch).getInstallation(999),
    ).rejects.toBeInstanceOf(GitHubApiError);
  });
});
