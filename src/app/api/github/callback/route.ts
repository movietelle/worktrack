import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/permissions/roles";
import { getCurrentProfile } from "@/modules/auth/queries";
import { completeInstallationCallback } from "@/modules/github/install";
import { createGitHubServerDeps } from "@/modules/github/server";
import { syncInstallationRepositories } from "@/modules/github/sync";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const redirectTo = (params: Record<string, string>) => {
    const target = new URL("/admin/github", url.origin);
    for (const [key, value] of Object.entries(params)) {
      target.searchParams.set(key, value);
    }
    return NextResponse.redirect(target);
  };

  const current = await getCurrentProfile();
  if (
    !current.profile ||
    current.status !== "active" ||
    !isAdmin(current.profile)
  ) {
    return redirectTo({ github_error: "forbidden" });
  }

  const { config, store, client } = createGitHubServerDeps();
  if (!store || !client) {
    return redirectTo({ github_error: "not_configured" });
  }

  const result = await completeInstallationCallback(
    {
      installationId: url.searchParams.get("installation_id"),
      setupAction: url.searchParams.get("setup_action"),
      state: url.searchParams.get("state"),
    },
    {
      peekState: (hash) => store.peekInstallState(hash),
      expectedInitiatorId: current.profile.id,
      consumeState: (hash) => store.consumeInstallState(hash),
      fetchInstallation: (id) => client.getInstallation(id),
      upsertInstallation: (info) =>
        store.upsertInstallation(info, config.appId || null),
      syncNow: async (installation) => {
        const outcome = await syncInstallationRepositories(
          client,
          store,
          installation,
          { kind: "manual", actorId: current.profile?.id ?? null },
        );
        if (!outcome.ok) throw new Error(outcome.error ?? "Sync failed");
      },
      expectedOrgLogin: config.expectedOrgLogin,
      githubAppId: config.appId || null,
    },
  );

  if (!result.ok) {
    return redirectTo({ github_error: result.code });
  }
  return redirectTo({
    github_status: result.syncError ? "connected_sync_failed" : "connected",
  });
}
