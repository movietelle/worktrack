import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { Card, CardBody } from "@/components/ui/card";
import {
  formatDateTimeInTimezone,
  todayInTimezone,
} from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import {
  canPrintDtr,
  formatDuration,
  summarizeRecords,
  unacknowledgedDays,
} from "@/modules/attendance/calculations";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";
import { PrintButton } from "@/modules/attendance/components/print-button";
import { getDTR, getOrganizationTimezone } from "@/modules/attendance/queries";
import { getCurrentProfile } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";

export const metadata: Metadata = { title: "Print DTR · WorkTrack" };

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

type DtrPrintPageProps = {
  searchParams: Promise<{
    year?: string;
    month?: string;
    employee_id?: string;
  }>;
};

export default function DtrPrintPage(props: DtrPrintPageProps) {
  return (
    <Suspense fallback={<p className="text-sm">Loading…</p>}>
      <DtrPrintPageInner {...props} />
    </Suspense>
  );
}

async function DtrPrintPageInner({ searchParams }: DtrPrintPageProps) {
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
  const backQs = `/attendance/dtr?year=${year}&month=${month}${
    isManagement ? `&employee_id=${employeeId}` : ""
  }`;

  if (!dtr) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            This employee is outside your authorized scope.
          </p>
          <Link
            href={backQs}
            className="mt-3 inline-block font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
          >
            ← Back to DTR
          </Link>
        </CardBody>
      </Card>
    );
  }

  const summary = summarizeRecords(dtr.rows, now);
  const unacknowledged = unacknowledgedDays(dtr.rows);
  // Only employees are gated on acknowledgement; managers/admins may print
  // any visible DTR regardless of acknowledgement status.
  const printBlocked = !canPrintDtr(dtr.rows, isManagement);
  const unacknowledgedDates = dtr.rows
    .filter((r) => !r.acknowledged_at)
    .map((r) => r.work_date);

  if (printBlocked) {
    return (
      <Card>
        <CardBody className="flex flex-col gap-3">
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Printing blocked — days not yet acknowledged
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {unacknowledged} of {dtr.rows.length} recorded day(s) for{" "}
            {dtr.employeeName} in {MONTHS[month - 1]} {year} still{" "}
            {unacknowledged === 1 ? "needs" : "need"} acknowledgement by a
            manager/admin before the DTR can be printed:
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {unacknowledgedDates.join(", ")}
          </p>
          <Link
            href={backQs}
            className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
          >
            ← Back to DTR
          </Link>
        </CardBody>
      </Card>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <PrintButton />
        <Link
          href={backQs}
          className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
        >
          ← Back to DTR
        </Link>
      </div>

      <div className="bg-white p-6 text-slate-900">
        <h1 className="text-xl font-semibold">Daily Time Record</h1>
        <p className="mt-1 text-sm">
          {dtr.employeeName} · {dtr.employeeNumber} · {MONTHS[month - 1]} {year}{" "}
          ({timezone})
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            ["Days with records", String(summary.daysPresent)],
            ["Days without records", String(dtr.daysInMonth - dtr.rows.length)],
            [
              "Completed / incomplete days",
              `${summary.completedDays + summary.correctedDays} / ${summary.incompleteDays}`,
            ],
            ["Total worked", formatDuration(summary.totalWorkedMinutes)],
          ].map(([label, value]) => (
            <div key={label} className="border border-slate-300 px-3 py-2">
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                {label}
              </dt>
              <dd className="mt-0.5 font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-4">
          <AttendanceTable
            rows={dtr.rows}
            timezone={timezone}
            asOf={now}
            showAcknowledgement
            acknowledgerNames={acknowledgerNames}
          />
        </div>

        <p className="mt-3 text-xs text-slate-500">
          Total break time: {formatDuration(summary.totalBreakMinutesAll)} ·
          Days without a record are counted above, not listed as entries. ·
          Generated {formatDateTimeInTimezone(now.toISOString(), timezone)}.
        </p>

        <div className="mt-10 grid grid-cols-2 gap-10 text-sm">
          <div>
            <div className="border-b border-slate-900 pb-1">&nbsp;</div>
            <p className="mt-1 text-xs text-slate-500">Employee signature</p>
          </div>
          <div>
            <div className="border-b border-slate-900 pb-1">&nbsp;</div>
            <p className="mt-1 text-xs text-slate-500">
              Acknowledged by (manager/admin)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
