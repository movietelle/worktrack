import { jobTitleForRole } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import type { EmploymentStatus, ProfileRow } from "@/types/database";

export async function findEmployeeForAdmin(profileId: string): Promise<
  | { status: "unconfigured" }
  | { status: "not_found" }
  | {
      status: "ok";
      profile: Pick<ProfileRow, "id" | "role" | "employment_status">;
    }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data: target, error } = await supabase
    .from("profiles")
    .select("id, role, employment_status")
    .eq("id", profileId)
    .maybeSingle();

  if (error || !target) return { status: "not_found" };
  return { status: "ok", profile: target };
}

export async function persistEmployeeAdminUpdate(input: {
  profileId: string;
  role: ProfileRow["role"];
  employmentStatus: EmploymentStatus;
}): Promise<
  { status: "ok" } | { status: "unconfigured" } | { status: "error" }
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase
    .from("profiles")
    .update({
      role: input.role,
      employment_status: input.employmentStatus,
      job_title: jobTitleForRole(input.role),
    })
    .eq("id", input.profileId);

  if (error) return { status: "error" };
  return { status: "ok" };
}
