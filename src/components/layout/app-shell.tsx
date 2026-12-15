import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/icons";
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
    <div className="border-t border-rule px-3 py-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-ink"
        >
          {initials(profile.first_name, profile.last_name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{displayName}</p>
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
    <div className="flex min-h-screen flex-col bg-paper-2 md:flex-row">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-rule bg-paper md:flex">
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
