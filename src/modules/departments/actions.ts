"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  assignManagerSchema,
  departmentCreateSchema,
  removeManagerSchema,
} from "@/lib/validation/departments";
import { getCurrentProfile } from "@/modules/auth/queries";
import { isAdmin } from "@/lib/permissions/roles";

export interface DepartmentState {
  error?: string;
  success?: string;
}

async function requireAdmin() {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active" || !isAdmin(current.profile)) return null;
  return current.profile;
}

export async function createDepartmentAction(
  _prev: DepartmentState,
  formData: FormData,
): Promise<DepartmentState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "Only administrators can create departments." };

  const parsed = departmentCreateSchema.safeParse({
    name: formData.get("name"),
    code: formData.get("code"),
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid department details." };
  }

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.from("departments").insert({
    name: parsed.data.name,
    code: parsed.data.code,
    description: parsed.data.description?.trim() ? parsed.data.description.trim() : null,
    created_by: actor.id,
  });
  if (error) return { error: "Could not create department. The name or code may already exist." };

  revalidatePath("/departments");
  revalidatePath("/employees");
  return { success: "Department created." };
}

export async function assignManagerAction(
  _prev: DepartmentState,
  formData: FormData,
): Promise<DepartmentState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "Only administrators can assign department managers." };

  const parsed = assignManagerSchema.safeParse({
    department_id: formData.get("department_id"),
    profile_id: formData.get("profile_id"),
  });
  if (!parsed.success) return { error: "Select a department and an employee." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.from("department_managers").insert({
    department_id: parsed.data.department_id,
    profile_id: parsed.data.profile_id,
    assigned_by: actor.id,
  });
  if (error) return { error: "Could not assign manager. This employee may already manage the department." };

  revalidatePath("/departments");
  revalidatePath("/employees");
  return { success: "Manager assigned." };
}

export async function removeManagerAction(
  _prev: DepartmentState,
  formData: FormData,
): Promise<DepartmentState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "Only administrators can remove department managers." };

  const parsed = removeManagerSchema.safeParse({
    department_manager_id: formData.get("department_manager_id"),
  });
  if (!parsed.success) return { error: "Invalid assignment." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase
    .from("department_managers")
    .delete()
    .eq("id", parsed.data.department_manager_id);
  if (error) return { error: "Could not remove manager assignment." };

  revalidatePath("/departments");
  revalidatePath("/employees");
  return { success: "Manager assignment removed." };
}
