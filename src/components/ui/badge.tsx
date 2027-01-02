import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import type {
  AppRole,
  AttendanceAdjustmentStatus,
  AttendanceStatus,
  EmploymentStatus,
} from "@/types/database";

const base =
  "inline-flex max-w-full items-center whitespace-nowrap rounded-input px-2 py-0.5 text-left text-[11px] font-medium leading-4";

export type BadgeTone =
  "neutral" | "success" | "warning" | "error" | "accent" | "muted";

const toneClasses: Record<BadgeTone, string> = {
  neutral: "border border-rule bg-paper-2 text-ink-2",
  success: "border border-success bg-success-wash text-success-deep",
  warning: "border border-warning bg-warning-wash text-warning-deep",
  error: "border border-error bg-error-wash text-error-deep",
  accent: "border border-accent bg-accent-wash text-accent-deep",
  muted: "border border-rule-2 bg-paper-3 text-ink-2",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span className={cn(base, toneClasses[tone], className)}>{children}</span>
  );
}

export function RoleBadge({
  role: _role,
  label,
}: {
  role: AppRole;
  label: string;
}) {
  return (
    <span className={cn(base, toneClasses.neutral, "whitespace-nowrap")}>
      {label}
    </span>
  );
}

const statusTones: Record<EmploymentStatus, BadgeTone> = {
  active: "success",
  inactive: "muted",
  suspended: "error",
};

export function StatusBadge({
  status,
  label,
}: {
  status: EmploymentStatus;
  label: string;
}) {
  return (
    <span
      className={cn(
        base,
        toneClasses[statusTones[status]],
        "whitespace-nowrap",
      )}
    >
      {label}
    </span>
  );
}

export function attendanceStatusBadgeTone(status: string): BadgeTone {
  switch (status as AttendanceStatus) {
    case "completed":
      return "success";
    case "corrected":
      return "accent";
    case "incomplete":
      return "warning";
    case "in_progress":
      return "neutral";
    default:
      return "neutral";
  }
}

const adjustmentStatusTones: Record<AttendanceAdjustmentStatus, BadgeTone> = {
  pending: "warning",
  approved: "success",
  rejected: "error",
};

export function adjustmentStatusBadgeTone(
  status: AttendanceAdjustmentStatus,
): BadgeTone {
  return adjustmentStatusTones[status];
}
