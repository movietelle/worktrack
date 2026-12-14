"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { adminProfileUpdateSchema, setEmploymentStatusSchema } from "@/lib/validation/employees";
import { getCurrentProfile } from "@/modules/auth/queries";
import { canAdministrateProfile, isActive, isAdmin } from "@/lib/permissions/roles";
import type { ProfileRow } from "@/types/database";

export interface EmployeeAdminState {
  error?: string;
  success?: string;
}

async function requireAdminActor(): Promise<ProfileRow | null> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active" || !isAdmin(current.profile)) return null;
  return current.profile;
}

/** Admin-controlled role/department/status changes. RLS + trigger re-enforce. */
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
    department_id: formData.get("department_id") ?? "",
    job_title: formData.get("job_title") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid employee details." };
  }
  const v = parsed.data;

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { data: target, error: targetError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", v.profile_id)
    .maybeSingle();
  if (targetError || !target) return { error: "Employee not found." };

  if (!canAdministrateProfile(actor, target, v.role)) {
    return { error: "You are not permitted to make this change." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      role: v.role,
      employment_status: v.employment_status,
      department_id: v.department_id ? v.department_id : null,
      job_title: v.job_title?.trim() ? v.job_title.trim() : null,
    })
    .eq("id", v.profile_id);

  if (error) return { error: "Could not update this employee." };
  revalidatePath("/employees");
  revalidatePath("/departments");
  revalidatePath("/", "layout");
  return { success: "Employee updated." };
}

/** Activate / deactivate / suspend an employee (admin only). */
export async function setEmploymentStatusAction(
  _prev: EmployeeAdminState,
  formData: FormData,
): Promise<EmployeeAdminState> {
  const actor = await requireAdminActor();
  if (!actor) return { error: "Only administrators can change employment status." };

  const parsed = setEmploymentStatusSchema.safeParse({
    profile_id: formData.get("profile_id"),
    employment_status: formData.get("employment_status"),
  });
  if (!parsed.success) return { error: "Invalid request." };

  if (parsed.data.profile_id === actor.id && parsed.data.employment_status !== "active" && !isActive(actor)) {
    return { error: "Invalid request." };
  }

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { data: target } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", parsed.data.profile_id)
    .maybeSingle();
  if (!target) return { error: "Employee not found." };
  if (!canAdministrateProfile(actor, target)) {
    return { error: "You are not permitted to make this change." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ employment_status: parsed.data.employment_status })
    .eq("id", parsed.data.profile_id);

  if (error) return { error: "Could not update employment status." };
  revalidatePath("/employees");
  revalidatePath("/", "layout");
  return { success: "Employment status updated." };
}
