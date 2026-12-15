import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/permissions/roles";
import { initials } from "@/lib/utils/cn";
import { logoutAction } from "@/modules/auth/actions";
import type { ProfileRow } from "@/types/database";
import { MobileMenu } from "./mobile-menu";
import { type NavItem, NavList } from "./nav-list";

export type { NavItem };

/**
 * Server-rendered shell. Only the nav list (usePathname) and the mobile
 * menu toggle are Client Components — the profile block, sidebar markup,
 * and page children ship no JavaScript and don't hydrate.
 */
export function AppShell({
  profile,
  navItems,
  children,
}: {
  profile: ProfileRow;
  navItems: NavItem[];
  children: ReactNode;
}) {
  const displayName =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email;

  const renderUserBlock = () => (
    <div className="border-t border-slate-200 px-3 py-4 dark:border-slate-700">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900"
        >
          {initials(profile.first_name, profile.last_name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">
            {displayName}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {roleLabel(profile.role)} · {profile.employee_number}
          </p>
        </div>
      </div>
      <form action={logoutAction} className="mt-3">
        <Button type="submit" variant="secondary" className="w-full">
          Sign out
        </Button>
      </form>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950 md:flex-row">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex dark:border-slate-700 dark:bg-slate-900">
        <div className="px-5 py-5">
          <p className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            WorkTrack
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Attendance &amp; progress
          </p>
        </div>
        <div className="flex-1 px-3">
          <NavList items={navItems} />
        </div>
        {renderUserBlock()}
      </aside>

      {/* Mobile top bar */}
      <div className="flex-1">
        <MobileMenu navItems={navItems} userBlock={renderUserBlock()} />
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
