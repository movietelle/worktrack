/**
 * Server-only GitHub App configuration. Never import from client
 * components: every value here is a credential or privileged setting.
 *
 * Ordinary tests and local development do not require real values — the
 * integration reports "not configured" and tests use mocked responses.
 */

export interface GitHubConfig {
  appId: string;
  privateKey: string;
  webhookSecret: string;
  /** Expected installation owner login (e.g. the GitHub organization). */
  expectedOrgLogin: string | null;
  /** App slug used to build the public installation URL. */
  appSlug: string | null;
  /** Full installation URL template; `{state}` is replaced when present. */
  installUrlTemplate: string | null;
  apiBaseUrl: string;
  cronSecret: string | null;
  /** Webhook payload retention in days (default 30). */
  payloadRetentionDays: number;
  /** Reconciliation look-back window in days (default 7). */
  reconciliationWindowDays: number;
}

function normalizePrivateKey(raw: string | undefined): string {
  if (!raw) return "";
  // Secret stores commonly deliver PEM blocks with literal "\n" sequences.
  return raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
}

export function getGitHubConfig(): GitHubConfig {
  return {
    appId: process.env.GITHUB_APP_ID ?? "",
    privateKey: normalizePrivateKey(process.env.GITHUB_APP_PRIVATE_KEY),
    webhookSecret: process.env.GITHUB_WEBHOOK_SECRET ?? "",
    expectedOrgLogin: process.env.GITHUB_ORG_LOGIN?.trim() || null,
    appSlug: process.env.GITHUB_APP_SLUG?.trim() || null,
    installUrlTemplate: process.env.GITHUB_APP_INSTALL_URL?.trim() || null,
    apiBaseUrl:
      process.env.GITHUB_API_BASE_URL?.trim() || "https://api.github.com",
    cronSecret: process.env.GITHUB_CRON_SECRET?.trim() || null,
    payloadRetentionDays: positiveInt(
      process.env.GITHUB_PAYLOAD_RETENTION_DAYS,
      30,
    ),
    reconciliationWindowDays: positiveInt(
      process.env.GITHUB_RECONCILIATION_WINDOW_DAYS,
      7,
    ),
  };
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function isGitHubAppConfigured(config = getGitHubConfig()): boolean {
  return Boolean(config.appId && config.privateKey);
}

export function isWebhookConfigured(config = getGitHubConfig()): boolean {
  return Boolean(config.webhookSecret);
}

/**
 * Public URL an admin is sent to in order to install (or re-install) the
 * app. Supports an org-scoped URL, an app-slug URL, or an explicit template.
 */
export function buildInstallationUrl(
  state: string,
  config = getGitHubConfig(),
): string | null {
  const suffix = state ? `state=${encodeURIComponent(state)}` : "";
  if (config.installUrlTemplate) {
    const url = config.installUrlTemplate.includes("{state}")
      ? config.installUrlTemplate.replace("{state}", encodeURIComponent(state))
      : `${config.installUrlTemplate}${config.installUrlTemplate.includes("?") ? "&" : "?"}${suffix}`;
    return url;
  }
  if (config.appSlug) {
    // GitHub's documented install URL format for an app slug. This is the
    // reliable path: the org-settings URL can 404 for the install flow.
    return `https://github.com/apps/${encodeURIComponent(config.appSlug)}/installations/new?${suffix}`;
  }
  if (config.expectedOrgLogin) {
    return `https://github.com/organizations/${encodeURIComponent(config.expectedOrgLogin)}/settings/installations/new?${suffix}`;
  }
  return null;
}
