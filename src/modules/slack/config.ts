export interface SlackConfig {
  webhookUrl: string | null;
  githubWebhookUrl?: string | null;
}

function readUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function getSlackConfig(): SlackConfig {
  return {
    webhookUrl: readUrl(process.env.SLACK_WEBHOOK_URL),
    githubWebhookUrl: readUrl(process.env.SLACK_GITHUB_WEBHOOK_URL),
  };
}

function isValidWebhookUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function isSlackConfigured(
  config: SlackConfig = getSlackConfig(),
): boolean {
  return isValidWebhookUrl(config.webhookUrl);
}

export function isGitHubSlackConfigured(
  config: SlackConfig = getSlackConfig(),
): boolean {
  return isValidWebhookUrl(config.githubWebhookUrl);
}
