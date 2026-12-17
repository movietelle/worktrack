import { createGitHubAppJwt } from "./jwt";
import {
  MAX_COMMITS_PER_REPO,
  MAX_PULL_REQUESTS_PER_REPO,
  type NormalizedInstallation,
  type NormalizedRepository,
} from "./types";
import { numOf as num, recordOf as record, strOf as str } from "./values";

export class GitHubApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

export class GitHubRateLimitError extends Error {
  readonly retryAfterSeconds: number | null;
  readonly resetAt: string | null;
  constructor(retryAfterSeconds: number | null, resetAt: string | null) {
    super("GitHub API rate limit exceeded");
    this.name = "GitHubRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
    this.resetAt = resetAt;
  }
}

type FetchFn = typeof fetch;

interface GitHubClientDeps {
  appId: string;
  privateKey: string;
  apiBaseUrl?: string;
  fetchFn?: FetchFn;
  nowSeconds?: () => number;
}

export interface RawCommit {
  sha: string;
  htmlUrl: string | null;
  message: string | null;
  authorLogin: string | null;
  authorId: number | null;
  authorName: string | null;
  committedAt: string | null;
}

export interface RawPullRequest {
  id: number;
  number: number;
  htmlUrl: string | null;
  title: string | null;
  state: string | null;
  merged: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  closedAt: string | null;
  mergedAt: string | null;
  authorLogin: string | null;
  authorId: number | null;
}

function parseLinkHeader(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(",")) {
    const match = part.match(/<([^>]+)>;\s*rel="([^"]+)"/);
    if (match?.[1] && match[2]) out[match[2]] = match[1];
  }
  return out;
}

interface RequestResult {
  status: number;
  body: unknown;
  linkHeader: string | null;
}

export class GitHubClient {
  private readonly appId: string;
  private readonly privateKey: string;
  private readonly apiBaseUrl: string;
  private readonly fetchFn: FetchFn;
  private readonly nowSeconds: () => number;
  private readonly installationTokens = new Map<
    number,
    { token: string; expiresAtMs: number }
  >();

  constructor(deps: GitHubClientDeps) {
    this.appId = deps.appId;
    this.privateKey = deps.privateKey;
    this.apiBaseUrl = (deps.apiBaseUrl ?? "https://api.github.com").replace(
      /\/$/,
      "",
    );
    this.fetchFn = deps.fetchFn ?? fetch;
    this.nowSeconds = deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  private appJwt(): string {
    return createGitHubAppJwt(this.appId, this.privateKey, {
      nowSeconds: this.nowSeconds(),
    });
  }

  private async request(
    path: string,
    init: { method?: string; token: string; body?: unknown },
  ): Promise<RequestResult> {
    const response = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${init.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "worktrack-github-integration",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });

    const remaining = response.headers.get("x-ratelimit-remaining");
    const retryAfter = response.headers.get("retry-after");
    if (response.status === 403 || response.status === 429) {
      const rateLimited =
        remaining === "0" || Boolean(retryAfter) || response.status === 429;
      if (rateLimited) {
        const reset = response.headers.get("x-ratelimit-reset");
        throw new GitHubRateLimitError(
          retryAfter ? Number.parseInt(retryAfter, 10) || null : null,
          reset ? new Date(Number(reset) * 1000).toISOString() : null,
        );
      }
    }
    if (!response.ok) {
      let message = `GitHub API request failed with status ${response.status}`;
      try {
        const data = record(await response.clone().json());
        const apiMessage = str(data.message);
        if (apiMessage) message = apiMessage;
      } catch {
        // Keep the generic message.
      }
      throw new GitHubApiError(response.status, message);
    }
    const body =
      response.status === 204 ? null : await response.json().catch(() => null);
    return {
      status: response.status,
      body,
      linkHeader: response.headers.get("link"),
    };
  }

  async getInstallation(
    githubInstallationId: number,
  ): Promise<NormalizedInstallation> {
    const { body } = await this.request(
      `/app/installations/${githubInstallationId}`,
      { token: this.appJwt() },
    );
    const raw = record(body);
    const account = record(raw.account);
    const id = num(account.id);
    const login = str(account.login);
    if (id === null || !login) {
      throw new GitHubApiError(502, "Installation response missing account");
    }
    return {
      githubInstallationId,
      accountId: id,
      accountLogin: login,
      accountType: str(account.type) ?? "Organization",
    };
  }

  private async mintInstallationToken(
    githubInstallationId: number,
  ): Promise<{ token: string; expiresAtMs: number }> {
    const { body } = await this.request(
      `/app/installations/${githubInstallationId}/access_tokens`,
      { method: "POST", token: this.appJwt(), body: {} },
    );
    const token = str(record(body).token);
    if (!token) {
      throw new GitHubApiError(502, "Installation token missing in response");
    }
    const expires = str(record(body).expires_at);
    const parsed = expires ? Date.parse(expires) : Number.NaN;
    return { token, expiresAtMs: Number.isFinite(parsed) ? parsed : 0 };
  }

  async createInstallationToken(githubInstallationId: number): Promise<string> {
    return (await this.mintInstallationToken(githubInstallationId)).token;
  }

  private async installationToken(
    githubInstallationId: number,
    forceRefresh = false,
  ): Promise<string> {
    const nowMs = this.nowSeconds() * 1000;
    const cached = this.installationTokens.get(githubInstallationId);
    if (!forceRefresh && cached && cached.expiresAtMs - nowMs > 60_000) {
      return cached.token;
    }
    const minted = await this.mintInstallationToken(githubInstallationId);
    if (minted.expiresAtMs > nowMs) {
      this.installationTokens.set(githubInstallationId, minted);
    } else {
      this.installationTokens.delete(githubInstallationId);
    }
    return minted.token;
  }

  private async withInstallationToken<T>(
    githubInstallationId: number,
    fn: (token: string) => Promise<T>,
  ): Promise<T> {
    let token = await this.installationToken(githubInstallationId);
    try {
      return await fn(token);
    } catch (error) {
      if (error instanceof GitHubApiError && error.status === 401) {
        token = await this.installationToken(githubInstallationId, true);
        return fn(token);
      }
      throw error;
    }
  }

  async listInstallationRepositories(
    githubInstallationId: number,
  ): Promise<NormalizedRepository[]> {
    return this.withInstallationToken(githubInstallationId, async (token) => {
      const repos: NormalizedRepository[] = [];
      let url: string | null = "/installation/repositories?per_page=100&page=1";
      let guard = 0;
      while (url && guard < 100) {
        guard += 1;
        const result: RequestResult = await this.request(url, { token });
        const data = record(result.body);
        const items = Array.isArray(data.repositories) ? data.repositories : [];
        for (const item of items) {
          const normalized = normalizeRepository(item);
          if (normalized) repos.push(normalized);
        }
        const next = parseLinkHeader(result.linkHeader).next;
        url = next
          ? next.replace(this.apiBaseUrl, "")
          : items.length === 100
            ? `/installation/repositories?per_page=100&page=${guard + 1}`
            : null;
      }
      return repos;
    });
  }

  async listRecentCommits(
    githubInstallationId: number,
    ownerLogin: string,
    repoName: string,
    opts: { sinceIso: string; maxCommits?: number },
  ): Promise<RawCommit[]> {
    return this.withInstallationToken(githubInstallationId, async (token) => {
      const max = Math.max(0, opts.maxCommits ?? MAX_COMMITS_PER_REPO);
      const commits: RawCommit[] = [];
      let page = 1;
      while (commits.length < max && page <= 10) {
        const perPage = Math.min(100, max - commits.length);
        const path = `/repos/${encodeURIComponent(ownerLogin)}/${encodeURIComponent(repoName)}/commits?since=${encodeURIComponent(opts.sinceIso)}&per_page=${perPage}&page=${page}`;
        const result = await this.request(path, { token });
        const items = Array.isArray(result.body) ? result.body : [];
        for (const item of items) {
          const raw = record(item);
          const commit = record(raw.commit);
          const author = record(raw.author);
          const committer = record(commit.committer);
          const message = str(commit.message);
          commits.push({
            sha: str(raw.sha) ?? "",
            htmlUrl: str(raw.html_url),
            message: message ? (message.split("\n")[0] ?? null) : null,
            authorLogin: str(author.login),
            authorId: num(author.id),
            authorName: str(committer.name) ?? str(author.login),
            committedAt:
              str(record(commit.author).date) ?? str(committer.date) ?? null,
          });
          if (commits.length >= max) break;
        }
        if (items.length < perPage) break;
        page += 1;
      }
      return commits.filter((c) => c.sha.length > 0).slice(0, max);
    });
  }

  async listRecentPullRequests(
    githubInstallationId: number,
    ownerLogin: string,
    repoName: string,
    opts: { sinceIso: string; maxPullRequests?: number },
  ): Promise<RawPullRequest[]> {
    return this.withInstallationToken(githubInstallationId, async (token) => {
      const max = Math.max(
        0,
        opts.maxPullRequests ?? MAX_PULL_REQUESTS_PER_REPO,
      );
      const sinceMs = Date.parse(opts.sinceIso);
      const pulls: RawPullRequest[] = [];
      const seen = new Set<number>();

      const append = (raw: RawPullRequest) => {
        if (seen.has(raw.id)) return;
        seen.add(raw.id);
        pulls.push(raw);
      };

      const loadState = async (state: "open" | "closed") => {
        let page = 1;
        while (pulls.length < max && page <= 10) {
          const path = `/repos/${encodeURIComponent(ownerLogin)}/${encodeURIComponent(repoName)}/pulls?state=${state}&sort=updated&direction=desc&per_page=100&page=${page}`;
          const result = await this.request(path, { token });
          const items = Array.isArray(result.body) ? result.body : [];
          if (items.length === 0) break;
          for (const item of items) {
            const parsed = parsePullRequest(item);
            if (!parsed) continue;
            const updatedMs = Date.parse(
              parsed.updatedAt ?? parsed.createdAt ?? "",
            );
            if (
              state === "closed" &&
              !Number.isNaN(sinceMs) &&
              !Number.isNaN(updatedMs) &&
              updatedMs < sinceMs
            ) {
              return;
            }
            append(parsed);
            if (pulls.length >= max) return;
          }
          if (items.length < 100) break;
          page += 1;
        }
      };

      await loadState("open");
      if (pulls.length < max) {
        await loadState("closed");
      }
      return pulls.slice(0, max);
    });
  }
}

function parsePullRequest(value: unknown): RawPullRequest | null {
  const raw = record(value);
  const id = num(raw.id);
  const number = num(raw.number);
  const user = record(raw.user);
  if (id === null || number === null) return null;
  return {
    id,
    number,
    htmlUrl: str(raw.html_url),
    title: str(raw.title),
    state: str(raw.state),
    merged: Boolean(str(raw.merged_at)),
    createdAt: str(raw.created_at),
    updatedAt: str(raw.updated_at),
    closedAt: str(raw.closed_at),
    mergedAt: str(raw.merged_at),
    authorLogin: str(user.login),
    authorId: num(user.id),
  };
}

export function normalizeRepository(
  value: unknown,
): NormalizedRepository | null {
  const raw = record(value);
  const id = num(raw.id);
  const name = str(raw.name);
  const fullName = str(raw.full_name);
  const owner = record(raw.owner);
  const ownerLogin = str(owner.login);
  if (id === null || !name || !fullName || !ownerLogin) return null;
  return {
    githubRepositoryId: id,
    name,
    fullName,
    ownerLogin,
    ownerGithubId: num(owner.id),
    defaultBranch: str(raw.default_branch),
    visibility: str(raw.visibility),
    isArchived: raw.archived === true,
  };
}
