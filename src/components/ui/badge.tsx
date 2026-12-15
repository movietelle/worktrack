import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import type { AppRole, EmploymentStatus } from "@/types/database";

const base =
  "inline-flex items-center whitespace-nowrap rounded-input px-2 py-0.5 text-[11px] font-medium leading-4";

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
        "border border-rule bg-paper-2 text-ink-2",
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
    <span className={cn(base, "border border-rule bg-paper-2 text-ink-2")}>
      {label}
    </span>
  );
}

const statusClasses: Record<EmploymentStatus, string> = {
  active: "border-success bg-success-wash text-success-deep",
  inactive: "border-rule-2 bg-paper-3 text-ink-2",
  suspended: "border-error bg-error-wash text-error-deep",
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
