export interface SlackConfig {
  webhookUrl: string | null;
}

export function getSlackConfig(): SlackConfig {
  const webhookUrl = process.env.SLACK_WEBHOOK_URL?.trim();
  return { webhookUrl: webhookUrl ? webhookUrl : null };
}

export function isSlackConfigured(
  config: SlackConfig = getSlackConfig(),
): boolean {
  if (!config.webhookUrl) return false;
  try {
    return new URL(config.webhookUrl).protocol === "https:";
  } catch {
    return false;
  }
}
