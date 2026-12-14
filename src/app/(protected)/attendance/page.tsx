import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { getCurrentProfile } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";
import { listDepartments, listManagedDepartmentIds } from "@/modules/departments/queries";
import {
  getMyTodayAttendance,
  listAttendanceForManagement,
  listMyRecentAttendance,
} from "@/modules/attendance/queries";
import { formatDuration, workedMinutes } from "@/modules/attendance/calculations";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { canAccessManagement, isAdmin } from "@/lib/permissions/roles";
import { PageHeader, EmptyState, Skeleton } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { AttendancePanel } from "@/modules/attendance/components/attendance-panel";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";

export const metadata: Metadata = { title: "Attendance · WorkTrack" };

const MGMT_PAGE_SIZE = 20;

type AttendancePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function AttendancePage(props: AttendancePageProps) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <AttendancePageInner {...props} />
    </Suspense>
  );
}

async function AttendancePageInner({ searchParams }: AttendancePageProps) {
  // Cache Components: gate every clock read below (today's work date and
  // in-progress duration math) behind io() inside this Suspense boundary so
  // prerendering defers them to request time instead of baking in build time.
  await io();
  const now = new Date();
  const params = await searchParams;
  const get = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;
  const isManagement = canAccessManagement(actor);

  const [today, recent] = await Promise.all([
    getMyTodayAttendance(),
    listMyRecentAttendance(7),
  ]);
  if (!today) return null;
  const { record, timezone, todayWorkDate } = today;

  // Management monitoring state (m_ prefixed params keep the panel forms intact).
  const mFrom = get("m_from") ?? todayWorkDate;
  const mTo = get("m_to") ?? todayWorkDate;
  const mPage = Math.max(1, Number.parseInt(get("m_page") ?? "1", 10) || 1);
  const mgmt = isManagement
    ? await listAttendanceForManagement({
        from: mFrom,
        to: mTo,
        departmentId: get("m_department") || undefined,
        employeeId: get("m_employee") || undefined,
        status: get("m_status") || undefined,
        search: get("m_search") || undefined,
        page: mPage,
        pageSize: MGMT_PAGE_SIZE,
      })
    : null;

  const [visibleEmployees, departments, managedIds] = isManagement
    ? await Promise.all([
        listEmployeesForCaller(),
        listDepartments(),
        isAdmin(actor) ? Promise.resolve<string[]>([]) : listManagedDepartmentIds(),
      ])
    : [[], [], []];
  const employeeNames = new Map(
    visibleEmployees.map((e) => [
      e.id,
      [e.first_name, e.last_name].filter(Boolean).join(" ").trim() || e.email,
    ]),
  );
  const deptOptions = isAdmin(actor)
    ? departments
    : departments.filter((d) => managedIds.includes(d.id));

  const mgmtQs = (p: number) => {
    const sp = new URLSearchParams();
    sp.set("m_from", mFrom);
    sp.set("m_to", mTo);
    sp.set("m_page", String(p));
    for (const k of ["m_department", "m_employee", "m_status", "m_search"]) {
      const v = get(k);
      if (v) sp.set(k, v);
    }
    return `/attendance?${sp.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Attendance"
        description={`Today is ${todayWorkDate} (${timezone}). Times are recorded by the server.`}
      >
        <div className="flex gap-2 text-sm">
          <Link href="/attendance/history" className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200">
            History
          </Link>
          <Link href="/attendance/dtr" className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200">
            Daily Time Record
          </Link>
          <Link href="/attendance/adjustments" className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200">
            Corrections
          </Link>
        </div>
      </PageHeader>

      <Card>
        <CardHeader title="Today" description="Manual attendance for the current workday." />
        <CardBody>
          <AttendancePanel record={record} timezone={timezone} todayWorkDate={todayWorkDate} asOf={now.toISOString()} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Recent attendance" />
        {recent.length === 0 ? (
          <EmptyState title="No attendance yet" description="Your clock-ins and clock-outs will appear here." />
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div>
                  <span className="font-medium text-slate-900 dark:text-slate-50">{r.work_date}</span>{" "}
                  <Badge>{r.status.replace("_", " ")}</Badge>
                  <span className="ml-2 text-slate-500 dark:text-slate-400">
                    {formatDateTimeInTimezone(r.clock_in_at, timezone, { hour: "numeric", minute: "2-digit" })}
                    {" → "}
                    {r.clock_out_at
                      ? formatDateTimeInTimezone(r.clock_out_at, timezone, { hour: "numeric", minute: "2-digit" })
                      : "—"}
                  </span>
                </div>
                <span className="text-slate-600 dark:text-slate-300">
                  Worked {formatDuration(workedMinutes(r, r.breaks, now))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {isManagement && mgmt ? (
        <Card>
          <CardHeader
            title={isAdmin(actor) ? "Organization attendance" : "Department attendance"}
            description="Scoped to the departments you are authorized to view."
          />
          <form method="get" className="flex flex-wrap items-end gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
            <div>
              <Label htmlFor="m_search">Search</Label>
              <Input id="m_search" name="m_search" type="search" placeholder="Name, email, employee #" defaultValue={get("m_search") ?? ""} />
            </div>
            <div>
              <Label htmlFor="m_department">Department</Label>
              <Select id="m_department" name="m_department" defaultValue={get("m_department") ?? ""}>
                <option value="">All authorized</option>
                {deptOptions.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="m_employee">Employee</Label>
              <Select id="m_employee" name="m_employee" defaultValue={get("m_employee") ?? ""}>
                <option value="">All employees</option>
                {visibleEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {[e.first_name, e.last_name].filter(Boolean).join(" ") || e.email}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="m_status">Status</Label>
              <Select id="m_status" name="m_status" defaultValue={get("m_status") ?? ""}>
                <option value="">Any status</option>
                <option value="in_progress">In progress</option>
                <option value="completed">Completed</option>
                <option value="incomplete">Incomplete</option>
                <option value="corrected">Corrected</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="m_from">From</Label>
              <Input id="m_from" name="m_from" type="date" defaultValue={mFrom} required />
            </div>
            <div>
              <Label htmlFor="m_to">To</Label>
              <Input id="m_to" name="m_to" type="date" defaultValue={mTo} required />
            </div>
            <Button type="submit" variant="secondary">Filter</Button>
          </form>

          {mgmt.items.length === 0 ? (
            <EmptyState title="No attendance matches" description="No records in your authorized scope match these filters." />
          ) : (
            <>
              <AttendanceTable rows={mgmt.items} timezone={timezone} asOf={now} showEmployee employeeNames={employeeNames} />
              <div className="flex items-center justify-between px-5 py-3 text-sm text-slate-600 dark:text-slate-300">
                <span>Page {mgmt.page} of {mgmt.totalPages} · {mgmt.total} record(s)</span>
                <span className="flex gap-2">
                  {mgmt.page > 1 ? <Link href={mgmtQs(mgmt.page - 1)} className="font-medium underline-offset-4 hover:underline">Previous</Link> : null}
                  {mgmt.page < mgmt.totalPages ? <Link href={mgmtQs(mgmt.page + 1)} className="font-medium underline-offset-4 hover:underline">Next</Link> : null}
                </span>
              </div>
            </>
          )}
        </Card>
      ) : null}
    </div>
  );
}
