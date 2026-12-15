import { createServiceClient } from "@/lib/supabase/service";
import { GitHubClient } from "./client";
import {
  type GitHubConfig,
  getGitHubConfig,
  isGitHubAppConfigured,
} from "./config";
import { type GitHubStore, SupabaseGitHubStore } from "./store";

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
