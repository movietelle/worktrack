import type { ReactNode } from "react";
import { isAdmin } from "@/lib/permissions/roles";
import { canMonitorGitHub } from "@/modules/github/permissions";
import type { ProfileRow } from "@/types/database";
import { AppShell } from "./app-shell";

export function ManagementLayout({
  profile,
  children,
}: {
  profile: ProfileRow;
  children: ReactNode;
}) {
  return (
    <AppShell
      profile={profile}
      navItems={[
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
      ]}
    >
      {children}
    </AppShell>
  );
}
