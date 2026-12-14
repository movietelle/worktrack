import type { ProfileRow } from "@/types/database";
import { createClient } from "@/lib/supabase/server";
import { isActive } from "@/lib/permissions/roles";
import { canAccessManagement } from "@/lib/permissions/roles";

export type CurrentProfileResult =
  | { status: "configured" | "unauthenticated" | "missing_profile"; profile: null }
  | { status: "active" | "inactive"; profile: ProfileRow };

/**
 * Resolve the signed-in employee profile via RLS-scoped query.
 * Returns a discriminated result instead of throwing so layouts can render
 * the right state (login redirect handled by the proxy; here we handle
 * missing/inactive profiles).
 */
export async function getCurrentProfile(): Promise<CurrentProfileResult> {
  const supabase = await createClient();
  if (!supabase) return { status: "configured", profile: null };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "unauthenticated", profile: null };

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profile) return { status: "missing_profile", profile: null };

  return { status: isActive(profile) ? "active" : "inactive", profile };
}

export async function requireActiveProfile(): Promise<ProfileRow | null> {
  const result = await getCurrentProfile();
  return result.profile && result.status === "active" ? result.profile : null;
}

export function requireManagementProfile(profile: ProfileRow | null): asserts profile is ProfileRow {
  if (!profile || !canAccessManagement(profile)) {
    throw new Error("Forbidden: management access required");
  }
}
