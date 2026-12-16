import {
  getSlackConfig,
  isGitHubSlackConfigured,
  type SlackConfig,
} from "./config";
import {
  escapeMrkdwn,
  postSlackMessage,
  type SlackMessage,
  type SlackSendResult,
} from "./notify";

export interface GitHubCommitNotification {
  sha: string;
  title: string | null;
  url: string | null;
  authorLogin: string | null;
  authorName: string | null;
  branch: string | null;
}

const MAX_COMMITS_SHOWN = 10;

export function buildGitHubPushMessage(
  repoFullName: string | null,
  commits: GitHubCommitNotification[],
): SlackMessage {
  const repo = repoFullName ? escapeMrkdwn(repoFullName) : "Unknown repository";
  const branch = commits.find((c) => c.branch)?.branch;
  const lines: string[] = [
    `*${repo}*${branch ? ` (\`${escapeMrkdwn(branch)}\`)` : ""} — ${commits.length} new commit${commits.length === 1 ? "" : "s"}`,
  ];
  for (const commit of commits.slice(0, MAX_COMMITS_SHOWN)) {
    const shortSha = commit.sha.slice(0, 7);
    const ref = commit.url ? `<${commit.url}|${shortSha}>` : `\`${shortSha}\``;
    const title = commit.title?.trim() ? escapeMrkdwn(commit.title.trim()) : "";
    const author = commit.authorLogin
      ? ` (@${escapeMrkdwn(commit.authorLogin)})`
      : commit.authorName
        ? ` (${escapeMrkdwn(commit.authorName)})`
        : "";
    lines.push(`• ${ref} ${title}${author}`.trimEnd());
  }
  if (commits.length > MAX_COMMITS_SHOWN) {
    lines.push(`• …and ${commits.length - MAX_COMMITS_SHOWN} more`);
  }

  const text = `${commits.length} new commit${commits.length === 1 ? "" : "s"} pushed to ${repoFullName ?? "a repository"}`;
  return {
    text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: lines.join("\n") } },
    ],
  };
}

export interface GitHubSlackSendDeps {
  config?: SlackConfig;
  fetchFn?: typeof fetch;
}

export async function sendGitHubPushNotification(
  repoFullName: string | null,
  commits: GitHubCommitNotification[],
  deps: GitHubSlackSendDeps = {},
): Promise<SlackSendResult> {
  const config = deps.config ?? getSlackConfig();
  if (!isGitHubSlackConfigured(config) || !config.githubWebhookUrl) {
    return { status: "skipped" };
  }
  if (commits.length === 0) return { status: "skipped" };
  return postSlackMessage(
    buildGitHubPushMessage(repoFullName, commits),
    config.githubWebhookUrl,
    deps.fetchFn ?? fetch,
  );
}
