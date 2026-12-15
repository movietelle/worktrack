"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getCurrentProfile } from "@/modules/auth/queries";
import type { ProfileRow } from "@/types/database";
import { buildInstallationUrl } from "./config";
import { generateInstallState } from "./install";
import { canConfigureGitHub } from "./permissions";
import { processDelivery } from "./process";
import { createGitHubServerDeps } from "./server";
import { syncInstallationRepositories } from "./sync";
import {
  linkGitHubIdentitySchema,
  repositorySyncToggleSchema,
  retryDeliverySchema,
  unlinkGitHubIdentitySchema,
} from "./validations/github";

export interface GitHubActionState {
  error?: string;
  success?: string;
}

async function requireGitHubAdmin(): Promise<ProfileRow | null> {
  const current = await getCurrentProfile();
  if (!current.profile || !canConfigureGitHub(current.profile)) return null;
  return current.profile;
}

function revalidateGitHubPaths() {
  revalidatePath("/admin/github");
  revalidatePath("/github/activity");
}

/**
 * Start (or restart) installation: mint a one-time state bound to this
 * admin, then send them to GitHub. The callback consumes the state and
 * verifies the installation through the GitHub API.
 */
export async function initiateGitHubInstallAction(): Promise<void> {
  const actor = await requireGitHubAdmin();
  if (!actor) redirect("/admin/github?github_error=forbidden");

  const { config, store } = createGitHubServerDeps();
  const { state, stateHash } = generateInstallState();
  const installUrl = buildInstallationUrl(state, config);
  if (!store || !installUrl) {
    redirect("/admin/github?github_error=not_configured");
  }

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await store.createInstallState(stateHash, actor.id, expiresAt);

  const service = createServiceClient();
  if (service) {
    await service.from("audit_logs").insert({
      actor_id: actor.id,
      action: "github.install_initiated",
      entity_type: "github_installations",
      entity_id: null,
      metadata: {},
    });
  }
  redirect(installUrl);
}

/** Manual repository synchronization for every active installation. */
export async function syncGitHubRepositoriesAction(): Promise<void> {
  const actor = await requireGitHubAdmin();
  if (!actor) redirect("/admin/github?github_error=forbidden");

  const { store, client } = createGitHubServerDeps();
  if (!store || !client) redirect("/admin/github?github_error=not_configured");

  const installations = await store.listActiveInstallations();
  if (installations.length === 0) {
    redirect("/admin/github?github_error=no_installation");
  }
  let failed = false;
  for (const installation of installations) {
    const outcome = await syncInstallationRepositories(
      client,
      store,
      installation,
      {
        kind: "manual",
        actorId: actor.id,
      },
    );
    if (!outcome.ok) failed = true;
  }
  revalidateGitHubPaths();
  redirect(
    failed
      ? "/admin/github?github_error=sync_failed"
      : "/admin/github?github_status=synced",
  );
}

export async function setRepositorySyncEnabledAction(
  _prev: GitHubActionState,
  formData: FormData,
): Promise<GitHubActionState> {
  const actor = await requireGitHubAdmin();
  if (!actor)
    return {
      error: "Only administrators can change repository synchronization.",
    };
  const parsed = repositorySyncToggleSchema.safeParse({
    repository_id: formData.get("repository_id"),
    sync_enabled: formData.get("sync_enabled"),
  });
  if (!parsed.success) return { error: "Invalid request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("set_github_repository_sync_enabled", {
    p_repository_id: parsed.data.repository_id,
    p_sync_enabled: parsed.data.sync_enabled,
  });
  if (error) return { error: "Could not update repository synchronization." };
  revalidateGitHubPaths();
  return {
    success: parsed.data.sync_enabled
      ? "Repository synchronization enabled."
      : "Repository synchronization disabled.",
  };
}

export async function linkGitHubIdentityAction(
  _prev: GitHubActionState,
  formData: FormData,
): Promise<GitHubActionState> {
  const actor = await requireGitHubAdmin();
  if (!actor)
    return { error: "Only administrators can link GitHub identities." };
  const parsed = linkGitHubIdentitySchema.safeParse({
    employee_id: formData.get("employee_id"),
    github_user_id: formData.get("github_user_id"),
    github_username: formData.get("github_username"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid identity details.",
    };
  }

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("set_employee_github_identity", {
    p_employee_id: parsed.data.employee_id,
    p_github_user_id: parsed.data.github_user_id,
    p_github_username: parsed.data.github_username,
  });
  if (error) {
    return {
      error:
        error.code === "23505"
          ? "This GitHub identity is already linked to another employee."
          : "Could not link this GitHub identity.",
    };
  }
  revalidateGitHubPaths();
  return { success: "GitHub identity linked." };
}

export async function unlinkGitHubIdentityAction(
  _prev: GitHubActionState,
  formData: FormData,
): Promise<GitHubActionState> {
  const actor = await requireGitHubAdmin();
  if (!actor)
    return { error: "Only administrators can unlink GitHub identities." };
  const parsed = unlinkGitHubIdentitySchema.safeParse({
    employee_id: formData.get("employee_id"),
  });
  if (!parsed.success) return { error: "Invalid request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("clear_employee_github_identity", {
    p_employee_id: parsed.data.employee_id,
  });
  if (error) return { error: "Could not unlink this GitHub identity." };
  revalidateGitHubPaths();
  return { success: "GitHub identity unlinked." };
}

/** Retry a failed delivery: requeue via RPC, then process immediately. */
export async function retryGitHubDeliveryAction(
  _prev: GitHubActionState,
  formData: FormData,
): Promise<GitHubActionState> {
  const actor = await requireGitHubAdmin();
  if (!actor)
    return { error: "Only administrators can retry webhook deliveries." };
  const parsed = retryDeliverySchema.safeParse({
    delivery_uuid: formData.get("delivery_uuid"),
  });
  if (!parsed.success) return { error: "Invalid request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("retry_github_webhook_delivery", {
    p_delivery_uuid: parsed.data.delivery_uuid,
  });
  if (error) return { error: "This delivery cannot be retried." };

  const { store } = createGitHubServerDeps();
  if (store) {
    const { data } = await supabase
      .from("github_webhook_deliveries")
      .select(
        "id, delivery_id, event_type, action, github_installation_id, github_repository_id, payload, payload_hash, attempts, status, received_at",
      )
      .eq("id", parsed.data.delivery_uuid)
      .maybeSingle();
    if (data) {
      const row = data as Record<string, unknown>;
      const outcome = await processDelivery(
        {
          id: String(row.id),
          deliveryId: String(row.delivery_id),
          eventType: String(row.event_type),
          action: typeof row.action === "string" ? row.action : null,
          githubInstallationId:
            typeof row.github_installation_id === "number"
              ? row.github_installation_id
              : null,
          githubRepositoryId:
            typeof row.github_repository_id === "number"
              ? row.github_repository_id
              : null,
          payload: (row.payload as Record<string, unknown>) ?? {},
          payloadHash: String(row.payload_hash ?? ""),
          attempts: 0,
          status: "received",
          receivedAt: String(row.received_at ?? new Date().toISOString()),
        },
        store,
      );
      revalidateGitHubPaths();
      return outcome.status === "failed"
        ? { error: `Retry failed: ${outcome.error ?? "unknown error"}` }
        : { success: "Delivery reprocessed." };
    }
  }
  revalidateGitHubPaths();
  return { success: "Delivery queued for processing." };
}
