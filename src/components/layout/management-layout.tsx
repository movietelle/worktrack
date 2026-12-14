import type { ReactNode } from "react";
import { isAdmin } from "@/lib/permissions/roles";
import type { ProfileRow } from "@/types/database";
import { AppShell } from "./app-shell";

/** Layout for managers and administrators (attendance, employees, analytics-ready nav). */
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
        { href: "/github/activity", label: "GitHub Activity" },
        // Configuration (installations, mappings, retries) is admin-only;
        // managers reach monitoring through GitHub Activity instead.
        ...(isAdmin(profile)
          ? [{ href: "/admin/github", label: "GitHub Integration" }]
          : []),
        { href: "/profile", label: "My Profile" },
      ]}
    >
      {children}
    </AppShell>
  );
}
