import type { ProfileRow } from "@/types/database";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { canAccessManagement, isAdmin } from "@/lib/permissions/roles";

/**
 * List employees visible to the caller. RLS scopes the rows: admins and
 * managers (organization-wide) see everyone, employees see only themselves.
 */
export async function listEmployeesForCaller(): Promise<ProfileRow[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  if (!canAccessManagement(current.profile)) return [current.profile];

  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true });
  if (error || !data) return [];
  return data;
}

export async function canCallerAdminister(): Promise<boolean> {
  const current = await getCurrentProfile();
  return Boolean(current.profile && current.status === "active" && isAdmin(current.profile));
}
