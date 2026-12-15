import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import type { AppRole, EmploymentStatus } from "@/types/database";

const base =
  "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-4";

export function Badge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        base,
        "border border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Roles are labels, not states — they all render the same. (Previously each
 * role had its own candy color, which carried no information.)
 */
export function RoleBadge({
  role: _role,
  label,
}: {
  role: AppRole;
  label: string;
}) {
  return (
    <span
      className={cn(
        base,
        "border border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-200",
      )}
    >
      {label}
    </span>
  );
}

const statusClasses: Record<EmploymentStatus, string> = {
  active:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  inactive:
    "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300",
  suspended:
    "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
};

export function StatusBadge({
  status,
  label,
}: {
  status: EmploymentStatus;
  label: string;
}) {
  return <span className={cn(base, statusClasses[status])}>{label}</span>;
}
