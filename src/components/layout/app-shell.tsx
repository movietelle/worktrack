"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/permissions/roles";
import { initials } from "@/lib/utils/cn";
import { logoutAction } from "@/modules/auth/actions";
import type { ProfileRow } from "@/types/database";

export interface NavItem {
  href: string;
  label: string;
}

function NavList({
  items,
  onNavigate,
}: {
  items: NavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="flex flex-col gap-1">
      {items.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white dark:bg-slate-100 dark:text-slate-900"
                : "rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({
  profile,
  navItems,
  children,
}: {
  profile: ProfileRow;
  navItems: NavItem[];
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const displayName =
    profile.display_name?.trim() ||
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email;

  const userBlock = (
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
        {userBlock}
      </aside>

      {/* Mobile top bar */}
      <div className="flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden dark:border-slate-700 dark:bg-slate-900">
          <p className="text-base font-semibold text-slate-900 dark:text-slate-50">
            WorkTrack
          </p>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 dark:border-slate-600 dark:text-slate-100"
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </header>
        {menuOpen ? (
          <div
            id="mobile-nav"
            className="border-b border-slate-200 bg-white px-3 py-3 md:hidden dark:border-slate-700 dark:bg-slate-900"
          >
            <NavList items={navItems} onNavigate={() => setMenuOpen(false)} />
            {userBlock}
          </div>
        ) : null}
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
