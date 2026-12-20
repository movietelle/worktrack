"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { BrandMark, CloseIcon, MenuIcon } from "@/components/ui/icons";
import { NavItem, NavList } from "./nav-list";

export function MobileMenu({
  navItems,
  userBlock,
}: {
  navItems: NavItem[];
  userBlock: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-rule bg-paper px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-6 w-6 shrink-0" aria-hidden />
          <p className="font-display text-base font-semibold text-ink">
            WorkTrack
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 shrink-0 p-0"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? <CloseIcon /> : <MenuIcon />}
        </Button>
      </header>
      <div
        id="mobile-nav"
        hidden={!menuOpen}
        className="border-b border-rule bg-paper px-3 py-3 md:hidden"
      >
        {menuOpen ? (
          <>
            <NavList items={navItems} onNavigate={() => setMenuOpen(false)} />
            {userBlock}
          </>
        ) : null}
      </div>
    </>
  );
}
