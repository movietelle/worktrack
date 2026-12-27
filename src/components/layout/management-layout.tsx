import type { ReactNode } from "react";
import { buildManagementNavItems } from "@/lib/permissions/navigation";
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
    <AppShell profile={profile} navItems={buildManagementNavItems(profile)}>
      {children}
    </AppShell>
  );
}
