import type { AppRole, EmploymentStatus, ProfileRow } from "@/types/database";

const ROLE_RANK: Record<AppRole, number> = {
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

export function canAccessManagement(
  profile: ProfileSummary | null | undefined,
): boolean {
  return hasRoleAtLeast(profile, "manager");
}

export function isActive(profile: ProfileSummary | null | undefined): boolean {
  return profile?.employment_status === "active";
}

/** Onboarding is complete once both names are non-blank (phone stays optional). */
export function hasCompletedOnboarding(
  profile: Pick<ProfileRow, "first_name" | "last_name"> | null | undefined,
): boolean {
  return Boolean(profile?.first_name.trim() && profile?.last_name.trim());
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

type JobTitle = "IT Intern" | "Manager";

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
