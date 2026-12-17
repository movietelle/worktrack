import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import {
  formatDate,
  formatDateTimeInTimezone,
  todayInTimezone,
} from "@/lib/dates/timezone";
import type { OrganizationWorkHours } from "@/lib/dates/work-hours";
import { canAccessManagement } from "@/lib/permissions/roles";
import {
  attendanceStatusLabel,
  formatDuration,
  workedMinutes,
} from "@/modules/attendance/calculations";
import { AttendancePanel } from "@/modules/attendance/components/attendance-panel";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";
import {
  getMyTodayAttendance,
  getOrganizationSettings,
  getOrganizationTimezone,
  listAttendanceForManagement,
  listMyRecentAttendance,
} from "@/modules/attendance/queries";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";

export const metadata: Metadata = { title: "Attendance" };

export const instant = false;

const MGMT_PAGE_SIZE = 20;

type AttendancePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function AttendancePage(props: AttendancePageProps) {
  return (
    <Suspense fallback={<PageFallback />}>
      <AttendancePageInner {...props} />
    </Suspense>
  );
}

async function AttendancePageInner({ searchParams }: AttendancePageProps) {
  await io();
  const now = new Date();
  const params = await searchParams;
  const get = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const [actor, timezone] = await Promise.all([
    requireActiveProfileOrRedirect(),
    getOrganizationTimezone(),
  ]);
  const isManagement = canAccessManagement(actor);

  const todayWorkDate = todayInTimezone(timezone);
  const mFrom = get("m_from") ?? todayWorkDate;
  const mTo = get("m_to") ?? todayWorkDate;
  const mPage = Math.max(1, Number.parseInt(get("m_page") ?? "1", 10) || 1);

  const [today, recent, mgmt, visibleEmployees, orgSettings] =
    await Promise.all([
      getMyTodayAttendance(),
      listMyRecentAttendance(7),
      isManagement
        ? listAttendanceForManagement({
            from: mFrom,
            to: mTo,
            employeeId: get("m_employee") || undefined,
            status: get("m_status") || undefined,
            search: get("m_search") || undefined,
            page: mPage,
            pageSize: MGMT_PAGE_SIZE,
          })
        : Promise.resolve(null),
      isManagement ? listEmployeesForCaller() : Promise.resolve([]),
      getOrganizationSettings(),
    ]);
  if (!today) redirect("/login");
  const { record } = today;
  const workHours: OrganizationWorkHours | null = orgSettings
    ? {
        enforced: orgSettings.work_hours_enforced,
        timezone: orgSettings.timezone,
        startTime: orgSettings.workday_start_time,
        endTime: orgSettings.workday_end_time,
        earlyMinutes: orgSettings.clock_in_early_minutes,
      }
    : null;
  const employeeNames = new Map(
    visibleEmployees.map((e) => [
      e.id,
      [e.first_name, e.last_name].filter(Boolean).join(" ").trim() ||
        e.employee_number,
    ]),
  );

  const mgmtQs = (p: number) => {
    const sp = new URLSearchParams();
    sp.set("m_from", mFrom);
    sp.set("m_to", mTo);
    sp.set("m_page", String(p));
    for (const k of ["m_employee", "m_status", "m_search"]) {
      const v = get(k);
      if (v) sp.set(k, v);
    }
    return `/attendance?${sp.toString()}`;
  };

  const workHoursDenied = get("work_hours") === "denied";

  return (
    <div className="flex flex-col gap-6">
      {workHoursDenied ? (
        <Alert tone="info">
          Work hours settings are only available to managers and administrators.
        </Alert>
      ) : null}
      <PageHeader
        title="Attendance"
        description={`${formatDate(`${todayWorkDate}T12:00:00Z`, timezone)} · All times in ${timezone}`}
      >
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <Link
            href="/attendance/history"
            className="font-medium text-ink-2 underline-offset-4 hover:underline"
          >
            History
          </Link>
          <Link
            href="/attendance/dtr"
            className="font-medium text-ink-2 underline-offset-4 hover:underline"
          >
            Daily Time Record
          </Link>
          <Link
            href="/attendance/adjustments"
            className="font-medium text-ink-2 underline-offset-4 hover:underline"
          >
            Corrections
          </Link>
          {isManagement ? (
            <Link
              href="/attendance/work-hours"
              className="font-medium text-ink-2 underline-offset-4 hover:underline"
            >
              Work hours
            </Link>
          ) : null}
        </div>
      </PageHeader>

      <Card>
        <CardHeader title="Today" />
        <CardBody>
          <AttendancePanel
            record={record}
            timezone={timezone}
            todayWorkDate={todayWorkDate}
            asOf={now.toISOString()}
            workHours={workHours}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Recent attendance" />
        {recent.length === 0 ? (
          <EmptyState
            title="No attendance yet"
            description="Your clock-ins and clock-outs will appear here."
          />
        ) : (
          <ul className="divide-y divide-rule">
            {recent.map((r) => (
              <li
                key={r.id}
                className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">
                      {formatDate(`${r.work_date}T12:00:00Z`, timezone)}
                    </span>
                    <Badge>{attendanceStatusLabel(r.status)}</Badge>
                  </div>
                  <p className="mt-1 text-muted">
                    {formatDateTimeInTimezone(r.clock_in_at, timezone, {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    {" → "}
                    {r.clock_out_at
                      ? formatDateTimeInTimezone(r.clock_out_at, timezone, {
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "—"}
                  </p>
                </div>
                <span className="shrink-0 font-medium text-ink-2 sm:font-normal">
                  Worked {formatDuration(workedMinutes(r, r.breaks, now))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {isManagement && mgmt ? (
        <Card>
          <CardHeader title="Organization attendance" />
          <form
            method="get"
            className="flex flex-wrap items-end gap-3 border-b border-rule px-4 py-4 max-sm:flex-col max-sm:items-stretch sm:px-5"
          >
            <div className="max-sm:w-full sm:min-w-[12rem] sm:max-w-xs">
              <Label htmlFor="m_search">Search</Label>
              <Input
                id="m_search"
                name="m_search"
                type="search"
                placeholder="Name or employee #"
                defaultValue={get("m_search") ?? ""}
              />
            </div>
            <div className="max-sm:w-full">
              <Label htmlFor="m_employee">Employee</Label>
              <Select
                id="m_employee"
                name="m_employee"
                defaultValue={get("m_employee") ?? ""}
              >
                <option value="">All employees</option>
                {visibleEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {[e.first_name, e.last_name].filter(Boolean).join(" ") ||
                      e.employee_number}
                  </option>
                ))}
              </Select>
            </div>
            <div className="max-sm:w-full">
              <Label htmlFor="m_status">Status</Label>
              <Select
                id="m_status"
                name="m_status"
                defaultValue={get("m_status") ?? ""}
              >
                <option value="">Any status</option>
                <option value="in_progress">In progress</option>
                <option value="completed">Completed</option>
                <option value="incomplete">Incomplete</option>
                <option value="corrected">Corrected</option>
              </Select>
            </div>
            <div className="max-sm:w-full">
              <Label htmlFor="m_from">From</Label>
              <Input
                id="m_from"
                name="m_from"
                type="date"
                defaultValue={mFrom}
                required
              />
            </div>
            <div className="max-sm:w-full">
              <Label htmlFor="m_to">To</Label>
              <Input
                id="m_to"
                name="m_to"
                type="date"
                defaultValue={mTo}
                required
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              className="max-sm:w-full sm:w-auto"
            >
              Filter
            </Button>
          </form>

          {mgmt.items.length === 0 ? (
            <EmptyState
              title="No attendance matches"
              description="No records in your authorized scope match these filters."
            />
          ) : (
            <>
              <AttendanceTable
                rows={mgmt.items}
                timezone={timezone}
                asOf={now}
                showEmployee
                employeeNames={employeeNames}
                showAcknowledgement
                canAcknowledge={isManagement}
                currentEmployeeId={actor.id}
                acknowledgerNames={employeeNames}
              />
              <div className="flex flex-col gap-2 px-4 py-3 text-sm text-ink-2 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <span>
                  Page {mgmt.page} of {mgmt.totalPages} · {mgmt.total}{" "}
                  {mgmt.total === 1 ? "record" : "records"}
                </span>
                <span className="flex gap-2">
                  {mgmt.page > 1 ? (
                    <Link
                      href={mgmtQs(mgmt.page - 1)}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      Previous
                    </Link>
                  ) : null}
                  {mgmt.page < mgmt.totalPages ? (
                    <Link
                      href={mgmtQs(mgmt.page + 1)}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      Next
                    </Link>
                  ) : null}
                </span>
              </div>
            </>
          )}
        </Card>
      ) : null}
    </div>
  );
}
