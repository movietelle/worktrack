import { cache } from "react";
import {
  deleteRedisCacheKey,
  readRedisJsonCache,
  redisCacheKey,
  writeRedisJsonCache,
} from "@/lib/redis-cache";
import { createClient } from "@/lib/supabase/server";
import type { EmployeeDirectoryRow, ProfileRow } from "@/types/database";

/** Short TTL; lists change when admins edit employees or names. */
export const EMPLOYEE_LIST_CACHE_TTL_SECONDS = 300;

export const ACTIVE_EMPLOYEE_IDS_CACHE_KEY = redisCacheKey(
  "active_employee_ids",
);

const MANAGER_EMPLOYEE_LIST_CACHE_KEY = redisCacheKey("employee_list_manager");
const ADMIN_EMPLOYEE_LIST_CACHE_KEY = redisCacheKey("employee_list_admin");

type ManagerDirectoryListRow = Pick<
  EmployeeDirectoryRow,
  | "id"
  | "employee_number"
  | "first_name"
  | "last_name"
  | "job_title"
  | "role"
  | "employment_status"
>;

/** Org-wide active employee ids for management dashboards and snapshot math. */
export const loadActiveEmployeeIds = cache(async (): Promise<string[]> => {
  const cached = await readRedisJsonCache<string[]>(
    ACTIVE_EMPLOYEE_IDS_CACHE_KEY,
  );
  if (cached) return cached;

  const supabase = await createClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("employee_directory")
    .select("id")
    .eq("employment_status", "active");
  if (error || !data) return [];

  const ids = data.map((r) => r.id);
  await writeRedisJsonCache(
    ACTIVE_EMPLOYEE_IDS_CACHE_KEY,
    ids,
    EMPLOYEE_LIST_CACHE_TTL_SECONDS,
  );
  return ids;
});

export async function getCachedManagerEmployeeList(): Promise<
  ManagerDirectoryListRow[] | null
> {
  return readRedisJsonCache<ManagerDirectoryListRow[]>(
    MANAGER_EMPLOYEE_LIST_CACHE_KEY,
  );
}

export async function setCachedManagerEmployeeList(
  rows: ManagerDirectoryListRow[],
): Promise<void> {
  await writeRedisJsonCache(
    MANAGER_EMPLOYEE_LIST_CACHE_KEY,
    rows,
    EMPLOYEE_LIST_CACHE_TTL_SECONDS,
  );
}

export async function getCachedAdminEmployeeList(): Promise<
  ProfileRow[] | null
> {
  return readRedisJsonCache<ProfileRow[]>(ADMIN_EMPLOYEE_LIST_CACHE_KEY);
}

export async function setCachedAdminEmployeeList(
  rows: ProfileRow[],
): Promise<void> {
  await writeRedisJsonCache(
    ADMIN_EMPLOYEE_LIST_CACHE_KEY,
    rows,
    EMPLOYEE_LIST_CACHE_TTL_SECONDS,
  );
}

/** Call after profile/employment changes that affect directory listings. */
export async function invalidateEmployeeListCaches(): Promise<void> {
  await Promise.all([
    deleteRedisCacheKey(ACTIVE_EMPLOYEE_IDS_CACHE_KEY),
    deleteRedisCacheKey(MANAGER_EMPLOYEE_LIST_CACHE_KEY),
    deleteRedisCacheKey(ADMIN_EMPLOYEE_LIST_CACHE_KEY),
  ]);
}
