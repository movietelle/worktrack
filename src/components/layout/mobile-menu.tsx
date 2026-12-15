"use client";

import { type ReactNode, useState } from "react";
import { NavItem, NavList } from "./nav-list";

/** Mobile header + collapsible nav — the only stateful shell piece. */
export function MobileMenu({
  navItems,
  userBlock,
}: {
  navItems: NavItem[];
  userBlock: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden dark:border-slate-700 dark:bg-slate-900">
        <p className="text-base font-semibold text-slate-900 dark:text-slate-50">
          WorkTrack
        </p>
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => setMenuOpen((v) => !v)}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 dark:border-slate-600 dark:bg-slate-900"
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
    </>
  );
}
