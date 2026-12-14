import { createServiceClient } from "@/lib/supabase/service";
import { GitHubClient } from "./client";
import {
  type GitHubConfig,
  getGitHubConfig,
  isGitHubAppConfigured,
} from "./config";
import { type GitHubStore, SupabaseGitHubStore } from "./store";

/**
 * Server-only assembly of GitHub dependencies. The service-role client
 * bypasses RLS, so callers must perform their own authorization checks
 * first (admin server actions) or use signature/secret verification
 * (webhook/cron handlers).
 */
export interface GitHubServerDeps {
  config: GitHubConfig;
  store: GitHubStore | null;
  client: GitHubClient | null;
}

export function createGitHubServerDeps(
  config: GitHubConfig = getGitHubConfig(),
): GitHubServerDeps {
  const service = createServiceClient();
  if (!service) return { config, store: null, client: null };
  const store = new SupabaseGitHubStore(service);
  const client = isGitHubAppConfigured(config)
    ? new GitHubClient({
        appId: config.appId,
        privateKey: config.privateKey,
        apiBaseUrl: config.apiBaseUrl,
      })
    : null;
  return { config, store, client };
}
