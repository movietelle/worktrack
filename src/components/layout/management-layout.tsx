import type { ReactNode } from "react";
import type { ProfileRow } from "@/types/database";
import { AppShell } from "./app-shell";

/** Layout for managers and administrators (departments, employees, analytics-ready nav). */
export function ManagementLayout({ profile, children }: { profile: ProfileRow; children: ReactNode }) {
  return (
    <AppShell
      profile={profile}
      navItems={[
        { href: "/dashboard", label: "Dashboard" },
        { href: "/attendance", label: "Attendance" },
        { href: "/employees", label: "Employees" },
        { href: "/departments", label: "Departments" },
        { href: "/profile", label: "My Profile" },
      ]}
    >
      {children}
    </AppShell>
  );
}
