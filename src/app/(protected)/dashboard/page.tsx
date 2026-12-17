import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ArrowRightIcon } from "@/components/ui/icons";
import { formatDate, formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  canAccessManagement,
  employmentStatusLabel,
  isAdmin,
  roleLabel,
} from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import {
  formatDuration,
  workedMinutes,
} from "@/modules/attendance/calculations";
import { AcknowledgeButton } from "@/modules/attendance/components/acknowledge-button";
import { AdjustmentReviewForm } from "@/modules/attendance/components/adjustment-review-form";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";
import {
  type AdjustmentListItem,
  getManagementDashboardData,
  listReviewableAdjustments,
} from "@/modules/attendance/queries";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";
import { getCurrentProfile } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";
import { getGitHubOverview } from "@/modules/github/queries";

export const metadata: Metadata = { title: "Dashboard" };

export const instant = false;

const PENDING_PREVIEW_LIMIT = 5;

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
      <AdjustmentReviewForm adjustmentId={a.id} />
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
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{employeeName}</p>
        <p className="text-xs text-muted">
          {formatDate(`${record.work_date}T12:00:00Z`, timezone)} · Worked{" "}
          {formatDuration(workedMinutes(record, record.breaks, now))}
        </p>
      </div>
      <AcknowledgeButton attendanceId={record.id} />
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

async function DashboardPageInner() {
  // Cache Components: cookies() resolving at prerender does not defer
  // later sync reads, so gate the whole request path behind io().
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const profile = current.profile;
  const isManagement = canAccessManagement(profile);
  const isAdminUser = isAdmin(profile);
  const now = new Date();

  const supabase = await createClient();
  let orgName: string | null = null;
  let timezone = "Asia/Manila";
  let activeEmployees: number | null = null;

  if (supabase) {
    const empCountQuery = canAccessManagement(profile)
      ? // Managers cannot read profiles org-wide; count via the directory view.
        supabase
          .from(isAdmin(profile) ? "profiles" : "employee_directory")
          .select("id", { count: "exact", head: true })
          .eq("employment_status", "active")
      : null;
    const [{ data: org }, empCount] = await Promise.all([
      supabase
        .from("organization_settings")
        .select("name, timezone")
        .eq("id", 1)
        .maybeSingle(),
      empCountQuery,
    ]);
    if (org) {
      orgName = org.name;
      timezone = org.timezone;
    }
    activeEmployees = empCount?.count ?? null;
  }

  const displayName =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email;

  const headerDescription = [orgName, timezone].filter(Boolean).join(" · ");

  const accountRows: Array<[string, string]> = [
    ["Employee number", profile.employee_number],
    [
      "Member since",
      formatDateTimeInTimezone(profile.created_at, timezone, {
        hour: undefined,
        minute: undefined,
      }),
    ],
    ...(activeEmployees !== null
      ? ([["Active employees", String(activeEmployees)]] as Array<
          [string, string]
        >)
      : []),
  ];

  const attendanceLinks = [
    {
      href: "/attendance",
      label: "Clock in / out",
      detail: "Today's attendance",
    },
    {
      href: "/attendance/dtr",
      label: "Daily Time Record",
      detail: "Monthly record for printing",
    },
    {
      href: "/attendance/adjustments",
      label: "Request a correction",
      detail: "Fix incorrect times",
    },
  ];

  const accountCard = (
    <Card>
      <CardHeader
        title="Account"
        action={
          <div className="flex items-center gap-1.5">
            <RoleBadge role={profile.role} label={roleLabel(profile.role)} />
            <StatusBadge
              status={profile.employment_status}
              label={employmentStatusLabel(profile.employment_status)}
            />
          </div>
        }
      />
      <CardBody>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {accountRows.map(([label, value]) => (
            <div key={label} className="rounded-input bg-paper-2 px-3.5 py-2.5">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-1 font-medium text-ink tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  );

  const quickActionsCard = (
    <Card>
      <CardHeader title="Attendance" description="Quick actions" />
      <ul className="divide-y divide-rule">
        {attendanceLinks.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="group flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-paper-2"
            >
              <span>
                <span className="block text-sm font-medium text-ink group-hover:text-accent">
                  {link.label}
                </span>
                <span className="block text-xs text-muted">{link.detail}</span>
              </span>
              <ArrowRightIcon className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );

  if (!isManagement) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={displayName} description={headerDescription} />
        <div className="grid gap-4 lg:grid-cols-2">
          {accountCard}
          {quickActionsCard}
        </div>
      </div>
    );
  }

  const [mgmtData, reviewable, visibleEmployees, gitHubOverview] =
    await Promise.all([
      getManagementDashboardData(),
      listReviewableAdjustments(),
      listEmployeesForCaller(),
      isAdminUser ? getGitHubOverview() : Promise.resolve(null),
    ]);

  if (!mgmtData) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={displayName} description={headerDescription} />
        <div className="grid gap-4 lg:grid-cols-2">
          {accountCard}
          {quickActionsCard}
        </div>
      </div>
    );
  }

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
    <div className="flex flex-col gap-5">
      <PageHeader title={displayName} description={headerDescription} />

      <Card>
        <CardHeader
          title="Today at a glance"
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
                activeEmployees !== null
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
            <EmptyState
              title="Nothing pending"
              description="No correction requests are waiting for review in your scope."
            />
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
                  description="The pending requests are your own; another manager or administrator must review them."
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
            <EmptyState
              title="All caught up"
              description="Completed days from other employees will appear here until acknowledged."
            />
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
            } still open from earlier dates. Ask the employee to request a correction.`}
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
          description="Everyone's record for today, including acknowledgement."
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
          <EmptyState
            title="Nobody has clocked in yet"
            description="Today's records will appear here as employees clock in."
          />
        ) : (
          <AttendanceTable
            rows={mgmtData.todayRecords}
            timezone={tz}
            asOf={now}
            showEmployee
            employeeNames={employeeNames}
            showAcknowledgement
            canAcknowledge
            currentEmployeeId={profile.id}
            acknowledgerNames={employeeNames}
          />
        )}
      </Card>

      {isAdminUser && gitHubOverview ? (
        <Card>
          <CardHeader
            title="GitHub sync"
            description="Attribution and delivery health."
            action={
              <Link
                href="/admin/github"
                className="text-sm font-medium text-accent underline-offset-4 hover:underline"
              >
                Open integration
              </Link>
            }
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-3">
              <StatTile
                label="Unattributed activities"
                value={gitHubOverview.unattributedActivities}
                detail="Link identities to attribute them"
              />
              <StatTile
                label="Failed deliveries"
                value={gitHubOverview.failedDeliveries}
              />
              <StatTile
                label="Total activities"
                value={gitHubOverview.activitiesTotal}
              />
            </dl>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {accountCard}
        {quickActionsCard}
      </div>
    </div>
  );
}
