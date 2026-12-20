"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartIcon,
  ClockIcon,
  DashboardIcon,
  GitBranchIcon,
  SettingsIcon,
  UserIcon,
  UsersIcon,
} from "@/components/ui/icons";

export interface NavItem {
  href: string;
  label: string;
}

function NavIcon({ href }: { href: string }) {
  if (href === "/dashboard") return <DashboardIcon />;
  if (href.startsWith("/attendance")) return <ClockIcon />;
  if (href.startsWith("/employees")) return <UsersIcon />;
  if (href.startsWith("/analytics")) return <ChartIcon />;
  if (
    href.startsWith("/github/integration") ||
    href.startsWith("/admin/github")
  )
    return <SettingsIcon />;
  if (href.startsWith("/github")) return <GitBranchIcon />;
  if (href.startsWith("/profile")) return <UserIcon />;
  return null;
}

export function NavList({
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
                ? "flex items-center gap-2.5 rounded-input bg-accent-wash px-3 py-2 text-sm font-medium text-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                : "flex items-center gap-2.5 rounded-input px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            }
          >
            <NavIcon href={item.href} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
