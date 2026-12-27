import { createClient } from "@/lib/supabase/server";

export async function recordGitHubInstallAudit(
  service: {
    from: (table: "audit_logs") => {
      insert: (values: Record<string, unknown>) => PromiseLike<{
        error: unknown;
      }>;
    };
  },
  actorId: string,
): Promise<{ status: "ok" } | { status: "error" }> {
  const { error } = await service.from("audit_logs").insert({
    actor_id: actorId,
    action: "github.install_initiated",
    entity_type: "github_installations",
    entity_id: null,
    metadata: {},
  });
  if (error) return { status: "error" };
  return { status: "ok" };
}

export async function setGitHubRepositorySyncEnabled(input: {
  repositoryId: string;
  syncEnabled: boolean;
}): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("set_github_repository_sync_enabled", {
    p_repository_id: input.repositoryId,
    p_sync_enabled: input.syncEnabled,
  });
  if (error) return { status: "error" };
  return { status: "ok" };
}

export async function setEmployeeGitHubIdentity(input: {
  employeeId: string;
  githubUserId: number;
  githubUsername: string;
}): Promise<
  | { status: "ok" }
  | { status: "unconfigured" }
  | { status: "conflict" }
  | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("set_employee_github_identity", {
    p_employee_id: input.employeeId,
    p_github_user_id: input.githubUserId,
    p_github_username: input.githubUsername,
  });
  if (error) {
    return error.code === "23505"
      ? { status: "conflict" }
      : { status: "error" };
  }
  return { status: "ok" };
}

export async function clearEmployeeGitHubIdentity(
  employeeId: string,
): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("clear_employee_github_identity", {
    p_employee_id: employeeId,
  });
  if (error) return { status: "error" };
  return { status: "ok" };
}

export async function queueGitHubWebhookDeliveryRetry(
  deliveryUuid: string,
): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("retry_github_webhook_delivery", {
    p_delivery_uuid: deliveryUuid,
  });
  if (error) return { status: "error" };
  return { status: "ok" };
}

export async function findGitHubWebhookDeliveryForRetry(
  deliveryUuid: string,
): Promise<Record<string, unknown> | null> {
  const supabase = await createClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("github_webhook_deliveries")
    .select(
      "id, delivery_id, event_type, action, github_installation_id, github_repository_id, payload, payload_hash, attempts, status, received_at",
    )
    .eq("id", deliveryUuid)
    .maybeSingle();

  return (data as Record<string, unknown> | null) ?? null;
}
