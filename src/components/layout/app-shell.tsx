import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/icons";
import { roleLabel } from "@/lib/permissions/roles";
import { initials } from "@/lib/utils/cn";
import { displayName } from "@/lib/utils/display-name";
import { logoutAction } from "@/modules/auth/actions";
import type { ProfileRow } from "@/types/database";
import { MobileMenu } from "./mobile-menu";
import { type NavItem, NavList } from "./nav-list";

export type { NavItem };

export function AppShell({
  profile,
  navItems,
  children,
}: {
  profile: ProfileRow;
  navItems: NavItem[];
  children: ReactNode;
}) {
  const userDisplayName = displayName(profile) || profile.email;

  const renderUserBlock = () => (
    <div className="border-t border-rule px-3 py-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-ink"
        >
          {initials(profile.first_name, profile.last_name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">
            {userDisplayName}
          </p>
          <p className="truncate text-xs text-muted">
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
    <div className="flex min-h-dvh flex-col bg-paper-2 md:flex-row">
      <a
        href="#app-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-input focus:border focus:border-rule focus:bg-paper focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-[0_1px_2px_0_rgb(0_0_0/0.06)] focus:outline-2 focus:outline-offset-2 focus:outline-focus"
      >
        Skip to main content
      </a>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-rule bg-paper md:flex">
        <div className="flex items-center gap-2.5 border-b border-rule px-5 py-4">
          <BrandMark className="h-6 w-6 shrink-0" />
          <p className="font-display text-base font-semibold tracking-tight text-ink">
            WorkTrack
          </p>
        </div>
        <div className="flex-1 px-3 py-4">
          <NavList items={navItems} />
        </div>
        {renderUserBlock()}
      </aside>

      <div className="min-w-0 flex-1">
        <MobileMenu navItems={navItems} userBlock={renderUserBlock()} />
        <main
          id="app-main"
          className="mx-auto w-full max-w-6xl py-5 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
