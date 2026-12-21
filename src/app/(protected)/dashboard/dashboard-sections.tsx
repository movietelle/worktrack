import Link from "next/link";
import { attendanceStatusBadgeTone, Badge } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { ArrowRightIcon } from "@/components/ui/icons";
import { formatDate, formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  attendanceStatusLabel,
  formatDuration,
  workedMinutes,
} from "@/modules/attendance/calculations";
import type { AdjustmentListItem } from "@/modules/attendance/queries";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";

export function PendingCorrectionRow({
  item,
  timezone,
}: {
  item: AdjustmentListItem;
  timezone: string;
}) {
  const a = item.adjustment;
  const fmt = (iso: string | null) =>
    iso
      ? formatDateTimeInTimezone(iso, timezone, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "unchanged";
  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <p className="text-sm font-medium text-ink">
        {item.workDate
          ? formatDate(`${item.workDate}T12:00:00Z`, timezone)
          : "Unknown day"}
        {item.employeeName ? (
          <span className="font-normal text-muted"> · {item.employeeName}</span>
        ) : null}
      </p>
      <p className="text-sm text-ink-2">
        <span className="text-muted">Clock-in: </span>
        {fmt(a.requested_clock_in)}
        {"  ·  "}
        <span className="text-muted">Clock-out: </span>
        {fmt(a.requested_clock_out)}
      </p>
      <p className="text-sm text-ink-2">
        <span className="text-muted">Reason: </span>
        {a.reason}
      </p>
    </li>
  );
}

export function TodayAttendanceRow({
  record,
  timezone,
  employeeName,
  now,
}: {
  record: AttendanceWithBreaks;
  timezone: string;
  employeeName: string;
  now: Date;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
      <div className="min-w-0">
        <p className="truncate font-medium text-ink">{employeeName}</p>
        <p className="text-xs text-muted">
          In{" "}
          {formatDateTimeInTimezone(record.clock_in_at, timezone, {
            hour: "numeric",
            minute: "2-digit",
          })}
          {record.clock_out_at
            ? ` · Out ${formatDateTimeInTimezone(
                record.clock_out_at,
                timezone,
                {
                  hour: "numeric",
                  minute: "2-digit",
                },
              )}`
            : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-muted tabular-nums">
          {formatDuration(workedMinutes(record, record.breaks, now))}
        </span>
        <Badge tone={attendanceStatusBadgeTone(record.status)}>
          {attendanceStatusLabel(record.status)}
        </Badge>
      </div>
    </li>
  );
}

export function UnacknowledgedRow({
  record,
  timezone,
  employeeName,
  now,
}: {
  record: AttendanceWithBreaks;
  timezone: string;
  employeeName: string;
  now: Date;
}) {
  return (
    <li className="px-5 py-3.5">
      <p className="truncate text-sm font-medium text-ink">{employeeName}</p>
      <p className="text-xs text-muted">
        {formatDate(`${record.work_date}T12:00:00Z`, timezone)} · Worked{" "}
        {formatDuration(workedMinutes(record, record.breaks, now))}
      </p>
    </li>
  );
}

export function ViewAllLink({ href, label }: { href: string; label: string }) {
  return (
    <div className="border-t border-rule px-5 py-1">
      <Link
        href={href}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent sm:min-h-0 sm:py-2 sm:no-underline sm:hover:underline"
      >
        {label}
        <ArrowRightIcon className="h-4 w-4" />
      </Link>
    </div>
  );
}

export function AccountDetailsLink() {
  return (
    <Link
      href="/profile"
      className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent sm:min-h-0 sm:no-underline sm:hover:underline"
    >
      Account details
    </Link>
  );
}

export function ManagementDashboardSkeleton() {
  return (
    <>
      <Card>
        <CardBody>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-input bg-paper-2"
              />
            ))}
          </div>
        </CardBody>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardBody>
            <div className="h-40 animate-pulse rounded-input bg-paper-2" />
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="h-40 animate-pulse rounded-input bg-paper-2" />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
