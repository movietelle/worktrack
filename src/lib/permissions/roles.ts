import type { AppRole, EmploymentStatus, ProfileRow } from "@/types/database";

/**
 * Pure, framework-free authorization predicates shared by UI gating and
 * server-side checks. These never replace RLS — the database enforces the
 * same rules independently (see supabase/migrations + private helpers).
 */
export const ROLE_RANK: Record<AppRole, number> = {
  employee: 0,
  manager: 1,
  admin: 2,
  super_admin: 3,
};

export type ProfileSummary = Pick<
  ProfileRow,
  "id" | "role" | "employment_status"
>;

export function hasRoleAtLeast(
  profile: ProfileSummary | null | undefined,
  minimum: AppRole,
): boolean {
  if (!profile) return false;
  return ROLE_RANK[profile.role] >= ROLE_RANK[minimum];
}

export function isSuperAdmin(
  profile: ProfileSummary | null | undefined,
): boolean {
  return profile?.role === "super_admin";
}

export function isAdmin(profile: ProfileSummary | null | undefined): boolean {
  // admin + super_admin ("admin" in the SQL helper has the same meaning)
  return hasRoleAtLeast(profile, "admin");
}

export function isManager(profile: ProfileSummary | null | undefined): boolean {
  return profile?.role === "manager";
}

/** Management surfaces (employees, organization-wide attendance) are visible to managers and above. Managers get no administrative privileges from this alone. */
export function canAccessManagement(
  profile: ProfileSummary | null | undefined,
): boolean {
  return hasRoleAtLeast(profile, "manager");
}

export function isActive(profile: ProfileSummary | null | undefined): boolean {
  return profile?.employment_status === "active";
}

export function canActivate(
  profile: ProfileSummary | null | undefined,
): boolean {
  return isAdmin(profile) && isActive(profile);
}

export function employmentStatusLabel(status: EmploymentStatus): string {
  switch (status) {
    case "active":
      return "Active";
    case "inactive":
      return "Inactive";
    case "suspended":
      return "Suspended";
  }
}

export type JobTitle = "IT Intern" | "Manager";

/** Job title is derived from role, never chosen freely. */
export function jobTitleForRole(role: AppRole): JobTitle {
  return role === "employee" ? "IT Intern" : "Manager";
}

export function roleLabel(role: AppRole): string {
  switch (role) {
    case "super_admin":
      return "Super Admin";
    case "admin":
      return "Admin";
    case "manager":
      return "Manager";
    case "employee":
      return "Employee";
  }
}

/**
 * Whether `actor` may change `target`'s role/status.
 * Mirrors the database trigger: only admins, never a lower-privileged
 * actor touching a super_admin, and super_admin role grants are super-only.
 */
export function canAdministrateProfile(
  actor: ProfileSummary | null | undefined,
  target: ProfileSummary,
  nextRole?: AppRole,
): boolean {
  if (!actor || !isActive(actor) || !isAdmin(actor)) return false;
  if (target.role === "super_admin" && !isSuperAdmin(actor)) return false;
  if (nextRole === "super_admin" && !isSuperAdmin(actor)) return false;
  return true;
}
