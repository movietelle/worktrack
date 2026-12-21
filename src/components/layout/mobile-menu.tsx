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
    <div className="sticky top-0 z-30 md:hidden">
      <header className="flex items-center justify-between border-b border-rule bg-paper/95 py-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm">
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
          className="h-11 w-11 shrink-0 p-0"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? <CloseIcon /> : <MenuIcon />}
        </Button>
      </header>

      {menuOpen ? (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 top-full -z-10 h-dvh bg-ink/20 backdrop-blur-[1px]"
            onClick={() => setMenuOpen(false)}
          />
          <div
            id="mobile-nav"
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-rule bg-paper py-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_8px_24px_-4px_rgb(15_23_42/0.12)]"
          >
            <NavList items={navItems} onNavigate={() => setMenuOpen(false)} />
            {userBlock}
          </div>
        </>
      ) : null}
    </div>
  );
}
