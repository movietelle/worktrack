"use client";

import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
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
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 md:hidden dark:border-stone-700 dark:bg-stone-900">
        <p className="text-base font-semibold text-stone-900 dark:text-stone-50">
          WorkTrack
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? "Close" : "Menu"}
        </Button>
      </header>
      {menuOpen ? (
        <div
          id="mobile-nav"
          className="border-b border-stone-200 bg-white px-3 py-3 md:hidden dark:border-stone-700 dark:bg-stone-900"
        >
          <NavList items={navItems} onNavigate={() => setMenuOpen(false)} />
          {userBlock}
        </div>
      ) : null}
    </>
  );
}
