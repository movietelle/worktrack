import { cache } from "react";
import { canAccessManagement, isAdmin } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import type { EmployeeDirectoryRow, ProfileRow } from "@/types/database";
import {
  getCachedAdminEmployeeList,
  getCachedManagerEmployeeList,
  setCachedAdminEmployeeList,
  setCachedManagerEmployeeList,
} from "./employee-directory-cache";

const ADMIN_COLUMNS =
  "id, employee_number, email, first_name, last_name, phone, job_title, role, employment_status, created_at, updated_at";

const MANAGER_COLUMNS =
  "id, employee_number, first_name, last_name, job_title, role, employment_status";

export const listEmployeesForCaller = cache(async (): Promise<ProfileRow[]> => {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  if (!canAccessManagement(current.profile)) return [current.profile];

  const supabase = await createClient();
  if (!supabase) return [];

  if (isAdmin(current.profile)) {
    const cached = await getCachedAdminEmployeeList();
    if (cached) return cached;

    const { data, error } = await supabase
      .from("profiles")
      .select(ADMIN_COLUMNS)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true });
    if (error || !data) return [];
    const rows = data as ProfileRow[];
    await setCachedAdminEmployeeList(rows);
    return rows;
  }

  const cached = await getCachedManagerEmployeeList();
  if (cached) {
    return cached.map((r) => ({
      ...r,
      email: "",
      phone: null,
      avatar_url: null,
      hired_on: null,
      created_at: "",
      updated_at: "",
    }));
  }

  const { data, error } = await supabase
    .from("employee_directory")
    .select(MANAGER_COLUMNS)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true });
  if (error || !data) return [];
  const directoryRows = data as EmployeeDirectoryRow[];
  await setCachedManagerEmployeeList(directoryRows);
  return directoryRows.map((r) => ({
    ...r,
    email: "",
    phone: null,
    avatar_url: null,
    hired_on: null,
    created_at: "",
    updated_at: "",
  }));
});
