import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ArrowRightIcon } from "@/components/ui/icons";
import {
  formatDate,
  formatDateTimeInTimezone,
  todayInTimezone,
} from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import {
  attendanceStatusLabel,
  formatDuration,
  getAttendancePhase,
  workedMinutes,
} from "@/modules/attendance/calculations";
import {
  type AdjustmentListItem,
  getManagementDashboardData,
  getMyTodayAttendance,
  getOrganizationSettings,
  listReviewableAdjustments,
} from "@/modules/attendance/queries";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import { loadActiveEmployeeIds } from "@/modules/employees/employee-directory-cache";
import { listEmployeesForCaller } from "@/modules/employees/queries";
import type { ProfileRow } from "@/types/database";

export const metadata: Metadata = { title: "Dashboard" };

export const instant = false;

const PENDING_PREVIEW_LIMIT = 5;
const TODAY_ATTENDANCE_PREVIEW_LIMIT = 5;

const attendancePhaseLabel: Record<
  ReturnType<typeof getAttendancePhase>,
  string
> = {
  not_started: "Not clocked in",
  in_progress: "Clocked in",
  on_break: "On break",
  completed: "Completed",
  incomplete: "Incomplete (no clock-out)",
};

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <DashboardPageInner />
    </Suspense>
  );
}

function StatTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | string;
  detail?: string;
}) {
  return (
    <div className="rounded-input bg-paper-2 px-3.5 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">
        {value}
      </dd>
      {detail ? <p className="mt-0.5 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}

function PendingCorrectionRow({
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

function TodayAttendanceRow({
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
        <Badge>{attendanceStatusLabel(record.status)}</Badge>
      </div>
    </li>
  );
}

function UnacknowledgedRow({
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

function ViewAllLink({ href, label }: { href: string; label: string }) {
  return (
    <div className="border-t border-rule px-5 py-3">
      <Link
        href={href}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 hover:underline"
      >
        {label}
        <ArrowRightIcon className="h-4 w-4" />
      </Link>
    </div>
  );
}

function dashboardDisplayName(profile: ProfileRow): string {
  return (
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email
  );
}

function AccountDetailsLink() {
  return (
    <Link
      href="/profile"
      className="text-sm font-medium text-accent underline-offset-4 hover:underline"
    >
      Account details
    </Link>
  );
}

async function EmployeeDashboardSection({ profile }: { profile: ProfileRow }) {
  const now = new Date();
  const [orgSettings, todayAttendance] = await Promise.all([
    getOrganizationSettings(),
    getMyTodayAttendance(),
  ]);
  const timezone = orgSettings?.timezone ?? "Asia/Manila";
  const displayName = dashboardDisplayName(profile);
  const todayLabel = formatDate(
    `${todayInTimezone(timezone)}T12:00:00Z`,
    timezone,
  );
  const todayWorkDate =
    todayAttendance?.todayWorkDate ?? todayInTimezone(timezone);
  const record = todayAttendance?.record ?? null;
  const phase = getAttendancePhase(record, record?.breaks ?? [], todayWorkDate);
  const worked =
    record !== null
      ? formatDuration(workedMinutes(record, record.breaks, now))
      : "—";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={displayName} description={todayLabel}>
        <AccountDetailsLink />
      </PageHeader>
      <Card>
        <CardHeader
          title="Today"
          description={formatDate(`${todayWorkDate}T12:00:00Z`, timezone)}
          action={
            <Link
              href="/attendance"
              className="text-sm font-medium text-accent underline-offset-4 hover:underline"
            >
              Open attendance
            </Link>
          }
        />
        <CardBody className="flex flex-col gap-2 text-sm">
          <p className="font-medium text-ink">{attendancePhaseLabel[phase]}</p>
          {record ? (
            <>
              <p className="text-ink-2">
                <span className="text-muted">Worked </span>
                {worked}
              </p>
              <p className="text-ink-2">
                <span className="text-muted">In </span>
                {formatDateTimeInTimezone(record.clock_in_at, timezone, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
                {record.clock_out_at ? (
                  <>
                    <span className="text-muted"> · Out </span>
                    {formatDateTimeInTimezone(record.clock_out_at, timezone, {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </>
                ) : null}
              </p>
            </>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

async function ManagementDashboardHeader({ profile }: { profile: ProfileRow }) {
  const orgSettings = await getOrganizationSettings();
  const timezone = orgSettings?.timezone ?? "Asia/Manila";
  const todayLabel = formatDate(
    `${todayInTimezone(timezone)}T12:00:00Z`,
    timezone,
  );
  const orgName = orgSettings?.name ?? null;
  const description =
    orgName !== null ? `${orgName} · ${todayLabel}` : todayLabel;

  return (
    <PageHeader title={dashboardDisplayName(profile)} description={description}>
      <AccountDetailsLink />
    </PageHeader>
  );
}

function ManagementDashboardSkeleton() {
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

async function ManagementDashboardSection({
  profile,
}: {
  profile: ProfileRow;
}) {
  const now = new Date();
  const [mgmtData, reviewable, visibleEmployees, activeEmployeeIds] =
    await Promise.all([
      getManagementDashboardData(),
      listReviewableAdjustments(),
      listEmployeesForCaller(),
      loadActiveEmployeeIds(),
    ]);

  if (!mgmtData) return null;

  const activeEmployees = activeEmployeeIds.length;
  const tz = mgmtData.timezone;
  const employeeNames = new Map(
    visibleEmployees.map((e) => [
      e.id,
      [e.first_name, e.last_name].filter(Boolean).join(" ").trim() ||
        e.employee_number,
    ]),
  );
  const nameOf = (id: string) => employeeNames.get(id) ?? id;

  const pending = reviewable.filter((i) => i.adjustment.status === "pending");
  const actionablePending = pending.filter(
    (i) => i.adjustment.requested_by !== profile.id,
  );
  const ownPending = pending.length - actionablePending.length;
  const pendingPreview = actionablePending.slice(0, PENDING_PREVIEW_LIMIT);

  const { snapshot, staleOpen, unacknowledged } = mgmtData;

  return (
    <>
      <Card>
        <CardHeader
          title="Today"
          description={formatDate(`${mgmtData.todayWorkDate}T12:00:00Z`, tz)}
        />
        <CardBody>
          <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
            <StatTile label="Clocked in now" value={snapshot.clockedInNow} />
            <StatTile label="On break now" value={snapshot.onBreakNow} />
            <StatTile label="Completed today" value={snapshot.completedToday} />
            <StatTile
              label="Not in yet"
              value={snapshot.notInYet}
              detail={
                activeEmployees > 0
                  ? `of ${activeEmployees} active employees`
                  : undefined
              }
            />
          </dl>
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Correction requests"
            description={
              pending.length === 0
                ? "Nothing awaiting review."
                : `${pending.length} pending review`
            }
            action={
              <Link
                href="/attendance/adjustments"
                className="text-sm font-medium text-accent underline-offset-4 hover:underline"
              >
                Review all
              </Link>
            }
          />
          {pending.length === 0 ? (
            <EmptyState title="Nothing pending" />
          ) : (
            <>
              {ownPending > 0 ? (
                <p className="border-b border-rule px-5 py-3 text-xs text-muted">
                  Includes {ownPending}{" "}
                  {ownPending === 1 ? "request" : "requests"} you submitted —
                  those need another reviewer.
                </p>
              ) : null}
              {pendingPreview.length === 0 ? (
                <EmptyState
                  title="Nothing for you to review"
                  description="You cannot review your own requests."
                />
              ) : (
                <ul className="divide-y divide-rule">
                  {pendingPreview.map((item) => (
                    <PendingCorrectionRow
                      key={item.adjustment.id}
                      item={item}
                      timezone={tz}
                    />
                  ))}
                </ul>
              )}
              {actionablePending.length > pendingPreview.length ? (
                <ViewAllLink
                  href="/attendance/adjustments"
                  label={`View all ${actionablePending.length} pending requests`}
                />
              ) : null}
            </>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Unacknowledged hours"
            description={
              unacknowledged.total === 0
                ? "Every completed day is acknowledged."
                : `${unacknowledged.total} ${
                    unacknowledged.total === 1 ? "day" : "days"
                  } awaiting acknowledgement`
            }
            action={
              <Link
                href="/attendance"
                className="text-sm font-medium text-accent underline-offset-4 hover:underline"
              >
                Open attendance
              </Link>
            }
          />
          {unacknowledged.items.length === 0 ? (
            <EmptyState title="All caught up" />
          ) : (
            <>
              <ul className="divide-y divide-rule">
                {unacknowledged.items.map((record) => (
                  <UnacknowledgedRow
                    key={record.id}
                    record={record}
                    timezone={tz}
                    employeeName={nameOf(record.employee_id)}
                    now={now}
                  />
                ))}
              </ul>
              {unacknowledged.total > unacknowledged.items.length ? (
                <ViewAllLink
                  href="/attendance"
                  label={`View all ${unacknowledged.total} unacknowledged days`}
                />
              ) : null}
            </>
          )}
        </Card>
      </div>

      {staleOpen.total > 0 ? (
        <Card>
          <CardHeader
            title="Forgotten clock-outs"
            description={`${staleOpen.total} ${
              staleOpen.total === 1 ? "day is" : "days are"
            } still open from earlier dates.`}
            action={
              <Link
                href="/attendance/adjustments"
                className="text-sm font-medium text-accent underline-offset-4 hover:underline"
              >
                Go to corrections
              </Link>
            }
          />
          <ul className="divide-y divide-rule">
            {staleOpen.items.map((record) => (
              <li
                key={record.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <span className="text-ink">
                  <span className="font-medium">
                    {nameOf(record.employee_id)}
                  </span>{" "}
                  <span className="text-muted">
                    {formatDate(`${record.work_date}T12:00:00Z`, tz)}
                  </span>
                </span>
                <span className="text-muted">
                  Clocked in{" "}
                  {formatDateTimeInTimezone(record.clock_in_at, tz, {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Today's attendance"
          description={
            mgmtData.todayRecords.length === 0
              ? "Nobody has clocked in yet"
              : `${mgmtData.todayRecords.length} ${
                  mgmtData.todayRecords.length === 1 ? "record" : "records"
                } today`
          }
          action={
            <Link
              href="/attendance"
              className="text-sm font-medium text-accent underline-offset-4 hover:underline"
            >
              Full attendance
            </Link>
          }
        />
        {mgmtData.todayRecords.length === 0 ? (
          <EmptyState title="Nobody has clocked in yet" />
        ) : (
          <>
            <ul className="divide-y divide-rule">
              {mgmtData.todayRecords
                .slice(0, TODAY_ATTENDANCE_PREVIEW_LIMIT)
                .map((record) => (
                  <TodayAttendanceRow
                    key={record.id}
                    record={record}
                    timezone={tz}
                    employeeName={nameOf(record.employee_id)}
                    now={now}
                  />
                ))}
            </ul>
            {mgmtData.todayRecords.length > TODAY_ATTENDANCE_PREVIEW_LIMIT ? (
              <ViewAllLink
                href="/attendance"
                label={`View all ${mgmtData.todayRecords.length} records today`}
              />
            ) : null}
          </>
        )}
      </Card>
    </>
  );
}

async function DashboardPageInner() {
  await io();
  const profile = await requireActiveProfileOrRedirect();

  if (!canAccessManagement(profile)) {
    return (
      <Suspense fallback={<PageFallback />}>
        <EmployeeDashboardSection profile={profile} />
      </Suspense>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Suspense
        fallback={
          <PageHeader
            title={dashboardDisplayName(profile)}
            description="Loading…"
          />
        }
      >
        <ManagementDashboardHeader profile={profile} />
      </Suspense>
      <Suspense fallback={<ManagementDashboardSkeleton />}>
        <ManagementDashboardSection profile={profile} />
      </Suspense>
    </div>
  );
}
