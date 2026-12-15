import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, Skeleton } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { todayInTimezone } from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import {
  canPrintDtr,
  formatDuration,
  summarizeRecords,
  unacknowledgedDays,
} from "@/modules/attendance/calculations";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";
import { getDTR, getOrganizationTimezone } from "@/modules/attendance/queries";
import { getCurrentProfile } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";

export const metadata: Metadata = { title: "Daily Time Record · WorkTrack" };

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type DtrPageProps = {
  searchParams: Promise<{
    year?: string;
    month?: string;
    employee_id?: string;
  }>;
};

export default function DtrPage(props: DtrPageProps) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <DtrPageInner {...props} />
    </Suspense>
  );
}

async function DtrPageInner({ searchParams }: DtrPageProps) {
  await io();
  const now = new Date();
  const params = await searchParams;
  const [current, timezone] = await Promise.all([
    getCurrentProfile(),
    getOrganizationTimezone(),
  ]);
  if (!current.profile) return null;
  const actor = current.profile;

  const today = todayInTimezone(timezone);
  const nowYear = Number(today.slice(0, 4));
  const nowMonth = Number(today.slice(5, 7));
  const year = Math.min(
    2100,
    Math.max(2000, Number.parseInt(params.year ?? "", 10) || nowYear),
  );
  const month = Math.min(
    12,
    Math.max(1, Number.parseInt(params.month ?? "", 10) || nowMonth),
  );

  const isManagement = canAccessManagement(actor);
  const employeeId =
    isManagement && params.employee_id ? params.employee_id : actor.id;

  // The acknowledger directory and the DTR itself are independent reads.
  const [visibleEmployees, dtr] = await Promise.all([
    isManagement ? listEmployeesForCaller() : Promise.resolve([actor]),
    getDTR(employeeId, year, month),
  ]);

  const acknowledgerNames = new Map(
    visibleEmployees.map((e) => [
      e.id,
      [e.first_name, e.last_name].filter(Boolean).join(" ").trim() ||
        e.employee_number,
    ]),
  );

  const prev = new Date(Date.UTC(year, month - 2, 1));
  const next = new Date(Date.UTC(year, month, 1));
  const navQs = (d: Date) =>
    `/attendance/dtr?year=${d.getUTCFullYear()}&month=${d.getUTCMonth() + 1}${isManagement ? `&employee_id=${employeeId}` : ""}`;

  const summary = dtr ? summarizeRecords(dtr.rows, now) : null;
  const daysWithout = dtr ? dtr.daysInMonth - dtr.rows.length : 0;
  const unacknowledged = dtr ? unacknowledgedDays(dtr.rows) : 0;
  const printBlocked = dtr ? !canPrintDtr(dtr.rows, isManagement) : false;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Daily Time Record"
        description={
          dtr
            ? `${dtr.employeeName} · ${dtr.employeeNumber} · ${MONTHS[month - 1]} ${year} (${timezone})`
            : "Daily Time Record"
        }
      >
        <div className="flex items-center gap-2 text-sm">
          <Link
            href={navQs(prev)}
            className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
          >
            ← Previous
          </Link>
          <Link
            href={navQs(next)}
            className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
          >
            Next →
          </Link>
          <Link
            href="/attendance"
            className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
          >
            Today
          </Link>
          {dtr ? (
            printBlocked ? (
              <span
                aria-disabled="true"
                title="All recorded days must be acknowledged before printing"
                className="inline-flex h-10 cursor-not-allowed items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-400 dark:border-slate-600 dark:bg-slate-900"
              >
                Print DTR
              </span>
            ) : (
              <form method="get" action="/attendance/dtr/print">
                <input type="hidden" name="year" value={year} />
                <input type="hidden" name="month" value={month} />
                {isManagement ? (
                  <input type="hidden" name="employee_id" value={employeeId} />
                ) : null}
                <Button type="submit" variant="secondary">
                  Print DTR
                </Button>
              </form>
            )
          ) : null}
        </div>
      </PageHeader>

      {dtr && printBlocked ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Printing is blocked until all recorded days are acknowledged:{" "}
          {unacknowledged} of {dtr.rows.length} recorded day(s) still{" "}
          {unacknowledged === 1 ? "needs" : "need"} acknowledgement by a
          manager/admin.
        </p>
      ) : null}

      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
          {isManagement ? (
            <div>
              <Label htmlFor="employee_id">Employee</Label>
              <Select
                id="employee_id"
                name="employee_id"
                defaultValue={employeeId}
              >
                {visibleEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {[e.first_name, e.last_name].filter(Boolean).join(" ") ||
                      e.employee_number}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <div>
            <Label htmlFor="month">Month</Label>
            <Select id="month" name="month" defaultValue={String(month)}>
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="year">Year</Label>
            <Input
              id="year"
              name="year"
              type="number"
              min={2000}
              max={2100}
              defaultValue={year}
              required
              className="w-28"
            />
          </div>
          <Button type="submit" variant="secondary">
            View month
          </Button>
        </form>
      </Card>

      {!dtr ? (
        <Card>
          <EmptyState
            title="Employee not visible"
            description="This employee is outside your authorized scope."
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Days with records", String(summary?.daysPresent ?? 0)],
              ["Days without records", String(daysWithout)],
              [
                "Completed / incomplete days",
                `${summary?.completedDays ?? 0} / ${summary?.incompleteDays ?? 0}`,
              ],
              [
                "Total worked",
                formatDuration(summary?.totalWorkedMinutes ?? 0),
              ],
            ].map(([label, value]) => (
              <Card key={label}>
                <CardBody>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {label}
                  </p>
                  <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-50">
                    {value}
                  </p>
                </CardBody>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader
              title={`${MONTHS[month - 1]} ${year}`}
              description={`Total break time: ${formatDuration(summary?.totalBreakMinutesAll ?? 0)}. Days without a record are counted above, not fabricated as entries.`}
            />
            {dtr.rows.length === 0 ? (
              <EmptyState
                title="No attendance this month"
                description="Recorded days will appear here once attendance exists."
              />
            ) : (
              <AttendanceTable
                rows={dtr.rows}
                timezone={timezone}
                asOf={now}
                showAcknowledgement
                canAcknowledge={isManagement && employeeId !== actor.id}
                currentEmployeeId={actor.id}
                acknowledgerNames={acknowledgerNames}
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
