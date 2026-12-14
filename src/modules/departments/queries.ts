import type { DepartmentManagerRow, DepartmentRow, ProfileRow } from "@/types/database";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";

export interface DepartmentManagerView extends DepartmentManagerRow {
  profile: Pick<ProfileRow, "id" | "first_name" | "last_name" | "email" | "role"> | null;
}

export async function listDepartments(): Promise<DepartmentRow[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("departments")
    .select("*")
    .order("name", { ascending: true });
  return error || !data ? [] : data;
}

export async function listDepartmentManagers(): Promise<DepartmentManagerView[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from("department_managers").select("*");
  if (error || !data) return [];

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email, role");
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));

  return data.map((row) => ({
    ...row,
    profile: byId.get(row.profile_id) ?? null,
  }));
}

export async function listManagedDepartmentIds(): Promise<string[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("department_managers")
    .select("department_id")
    .eq("profile_id", current.profile.id);
  return (data ?? []).map((d) => d.department_id);
}
