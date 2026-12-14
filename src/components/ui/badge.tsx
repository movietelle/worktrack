import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import type { AppRole, EmploymentStatus } from "@/types/database";

const base =
  "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium";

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
        "border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200",
        className,
      )}
    >
      {children}
    </span>
  );
}

const roleClasses: Record<AppRole, string> = {
  super_admin:
    "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  admin:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  manager:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  employee:
    "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200",
};

export function RoleBadge({ role, label }: { role: AppRole; label: string }) {
  return <span className={cn(base, roleClasses[role])}>{label}</span>;
}

const statusClasses: Record<EmploymentStatus, string> = {
  active:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  inactive:
    "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300",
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
