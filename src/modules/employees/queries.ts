import { cache } from "react";
import { canAccessManagement, isAdmin } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import type { EmployeeDirectoryRow, ProfileRow } from "@/types/database";

/**
 * List employees visible to the caller.
 * - Admins read full profiles organization-wide (RLS: is_admin).
 * - Managers read the restricted employee_directory view organization-wide
 *   (identity fields only — no email/phone/contact details); rows are mapped
 *   onto ProfileRow with empty contact fields so shared UI keeps one shape.
 * - Employees see only themselves.
 */
export const listEmployeesForCaller = cache(async (): Promise<ProfileRow[]> => {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  if (!canAccessManagement(current.profile)) return [current.profile];

  const supabase = await createClient();
  if (!supabase) return [];

  if (isAdmin(current.profile)) {
    const { data, error } = await supabase
      .from("profiles")
      .select(
        "id, employee_number, email, first_name, last_name, phone, job_title, role, employment_status, created_at, updated_at",
      )
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true });
    if (error || !data) return [];
    return data as ProfileRow[];
  }

  const { data, error } = await supabase
    .from("employee_directory")
    .select(
      "id, employee_number, first_name, last_name, job_title, role, employment_status",
    )
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true });
  if (error || !data) return [];
  return (data as EmployeeDirectoryRow[]).map((r) => ({
    ...r,
    email: "",
    phone: null,
    avatar_url: null,
    hired_on: null,
    created_at: "",
    updated_at: "",
  }));
});

export async function canCallerAdminister(): Promise<boolean> {
  const current = await getCurrentProfile();
  return Boolean(
    current.profile && current.status === "active" && isAdmin(current.profile),
  );
}
