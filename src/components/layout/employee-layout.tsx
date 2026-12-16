import type { ReactNode } from "react";
import type { ProfileRow } from "@/types/database";
import { AppShell } from "./app-shell";

export function EmployeeLayout({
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
        { href: "/analytics", label: "Analytics" },
        { href: "/github/activity", label: "GitHub Activity" },
        { href: "/profile", label: "My Profile" },
      ]}
    >
      {children}
    </AppShell>
  );
}
