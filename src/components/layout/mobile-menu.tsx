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
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-rule bg-paper px-4 py-3 md:hidden">
        <p className="font-display text-base font-semibold text-ink">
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
          className="border-b border-rule bg-paper px-3 py-3 md:hidden"
        >
          <NavList items={navItems} onNavigate={() => setMenuOpen(false)} />
          {userBlock}
        </div>
      ) : null}
    </>
  );
}
