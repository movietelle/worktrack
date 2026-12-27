import { jobTitleForRole } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import type { ProfileRow } from "@/types/database";

export async function signInWithPassword(input: {
  email: string;
  password: string;
}): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.auth.signInWithPassword(input);
  if (error) return { status: "error" };
  return { status: "ok" };
}

export async function signOutCurrentUser(): Promise<void> {
  const supabase = await createClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
}

export async function persistOwnProfileUpdate(input: {
  profileId: string;
  role: ProfileRow["role"];
  firstName: string;
  lastName: string;
  phone?: string;
}): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase
    .from("profiles")
    .update({
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone?.trim() ? input.phone.trim() : null,
      job_title: jobTitleForRole(input.role),
    })
    .eq("id", input.profileId);

  if (error) return { status: "error" };
  return { status: "ok" };
}
