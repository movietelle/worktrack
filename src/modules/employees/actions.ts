"use server";

import { revalidatePath } from "next/cache";
import { canAdministrateProfile, isAdmin } from "@/lib/permissions/roles";
import { adminProfileUpdateSchema } from "@/lib/validation/employees";
import { getCurrentProfile } from "@/modules/auth/queries";
import { invalidateEmployeeListCaches } from "@/modules/employees/employee-directory-cache";
import type { ProfileRow } from "@/types/database";
import { findEmployeeForAdmin, persistEmployeeAdminUpdate } from "./model";

export interface EmployeeAdminState {
  error?: string;
  success?: string;
}

async function requireAdminActor(): Promise<ProfileRow | null> {
  const current = await getCurrentProfile();
  if (
    !current.profile ||
    current.status !== "active" ||
    !isAdmin(current.profile)
  )
    return null;
  return current.profile;
}

export async function updateEmployeeAction(
  _prev: EmployeeAdminState,
  formData: FormData,
): Promise<EmployeeAdminState> {
  const actor = await requireAdminActor();
  if (!actor) return { error: "Only administrators can modify employees." };

  const parsed = adminProfileUpdateSchema.safeParse({
    profile_id: formData.get("profile_id"),
    role: formData.get("role"),
    employment_status: formData.get("employment_status"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid employee details.",
    };
  }
  const v = parsed.data;

  const targetResult = await findEmployeeForAdmin(v.profile_id);
  if (targetResult.status === "unconfigured") {
    return { error: "Supabase is not configured." };
  }
  if (targetResult.status === "not_found") {
    return { error: "Employee not found." };
  }

  if (!canAdministrateProfile(actor, targetResult.profile, v.role)) {
    return { error: "You are not permitted to make this change." };
  }

  const updateResult = await persistEmployeeAdminUpdate({
    profileId: v.profile_id,
    role: v.role,
    employmentStatus: v.employment_status,
  });
  if (updateResult.status === "unconfigured") {
    return { error: "Supabase is not configured." };
  }
  if (updateResult.status === "error") {
    return { error: "Could not update this employee." };
  }

  await invalidateEmployeeListCaches();
  revalidatePath("/employees");
  // Only self-edits change the shell (name/role/status); avoid
  // invalidating every layout for other employees' updates.
  if (v.profile_id === actor.id) revalidatePath("/", "layout");
  return { success: "Employee updated." };
}
