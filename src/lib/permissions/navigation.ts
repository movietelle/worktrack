import { isAdmin } from "@/lib/permissions/roles";
import { canMonitorGitHub } from "@/modules/github/permissions";
import type { ProfileRow } from "@/types/database";

export interface NavItem {
  href: string;
  label: string;
}

export function buildManagementNavItems(profile: ProfileRow): NavItem[] {
  return [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/attendance", label: "Attendance" },
    { href: "/employees", label: "Employees" },
    { href: "/analytics", label: "Analytics" },
    { href: "/github/activity", label: "GitHub commits" },
    ...(isAdmin(profile)
      ? [{ href: "/admin/github", label: "GitHub integration" }]
      : canMonitorGitHub(profile)
        ? [{ href: "/admin/github", label: "GitHub monitoring" }]
        : []),
    { href: "/profile", label: "My Profile" },
  ];
}
