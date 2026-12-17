import { createServiceClient } from "@/lib/supabase/service";
import { GitHubClient } from "./client";
import {
  type GitHubConfig,
  getGitHubConfig,
  isGitHubAppConfigured,
} from "./config";
import { type GitHubStore, SupabaseGitHubStore } from "./store";

type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

interface GitHubServerDeps {
  config: GitHubConfig;
  service: ServiceClient | null;
  store: GitHubStore | null;
  client: GitHubClient | null;
}

export function createGitHubServerDeps(
  config: GitHubConfig = getGitHubConfig(),
): GitHubServerDeps {
  const service = createServiceClient();
  if (!service) return { config, service: null, store: null, client: null };
  const store = new SupabaseGitHubStore(service);
  const client = isGitHubAppConfigured(config)
    ? new GitHubClient({
        appId: config.appId,
        privateKey: config.privateKey,
        apiBaseUrl: config.apiBaseUrl,
      })
    : null;
  return { config, service, store, client };
}
