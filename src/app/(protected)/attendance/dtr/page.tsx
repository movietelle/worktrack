import type { Metadata } from "next";
import { io } from "next/cache";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
  Skeleton,
} from "@/components/shared/states";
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
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";
import type { ProfileRow } from "@/types/database";

export const metadata: Metadata = { title: "Daily Time Record" };

export const instant = false;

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
    <Suspense fallback={<PageFallback />}>
      <DtrPageInner {...props} />
    </Suspense>
  );
}

function employeeDisplayName(e: ProfileRow): string {
  return (
    [e.first_name, e.last_name].filter(Boolean).join(" ").trim() ||
    e.employee_number
  );
}

function DtrMonthFallback() {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {["a", "b", "c", "d"].map((k) => (
          <Card key={k}>
            <CardBody>
              <Skeleton className="h-14 w-full" />
            </CardBody>
          </Card>
        ))}
      </div>
      <Card>
        <Skeleton className="mx-5 mb-5 h-56 w-auto max-w-full" />
      </Card>
    </>
  );
}

async function DtrMonthSection({
  actor,
  timezone,
  year,
  month,
  employeeId,
  isManagement,
  acknowledgerNames,
}: {
  actor: ProfileRow;
  timezone: string;
  year: number;
  month: number;
  employeeId: string;
  isManagement: boolean;
  acknowledgerNames: Map<string, string>;
}) {
  await io();
  const now = new Date();
  const dtr = await getDTR(employeeId, year, month);

  if (!dtr) {
    return (
      <Card>
        <EmptyState
          title="Employee not visible"
          description="This employee is outside your authorized scope."
        />
      </Card>
    );
  }

  const summary = summarizeRecords(dtr.rows, now);
  const daysWithout = dtr.daysInMonth - dtr.rows.length;
  const unacknowledged = unacknowledgedDays(dtr.rows);
  const printBlocked = !canPrintDtr(dtr.rows, isManagement);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {printBlocked ? (
          <Button type="button" variant="secondary" disabled>
            Print DTR
          </Button>
        ) : (
          <Form action="/attendance/dtr/print">
            <input type="hidden" name="year" value={year} />
            <input type="hidden" name="month" value={month} />
            {isManagement ? (
              <input type="hidden" name="employee_id" value={employeeId} />
            ) : null}
            <Button type="submit" variant="secondary">
              Print DTR
            </Button>
          </Form>
        )}
      </div>
      {printBlocked ? (
        <p className="text-sm text-ink-2">
          Printing is available once every recorded day is acknowledged by a
          manager or administrator — {unacknowledged} of {dtr.rows.length} still{" "}
          {unacknowledged === 1 ? "needs" : "need"} it.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Days with records", String(summary.daysPresent)],
          ["Days without records", String(daysWithout)],
          [
            "Completed / incomplete days",
            `${summary.completedDays} / ${summary.incompleteDays}`,
          ],
          ["Total worked", formatDuration(summary.totalWorkedMinutes)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardBody>
              <p className="text-xs font-medium text-muted">{label}</p>
              <p className="mt-1 text-xl font-semibold text-ink">{value}</p>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader
          title={`${MONTHS[month - 1]} ${year}`}
          description={`Total break time: ${formatDuration(summary.totalBreakMinutesAll)}`}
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
  );
}

async function DtrPageInner({ searchParams }: DtrPageProps) {
  await io();
  const params = await searchParams;
  const [actor, timezone] = await Promise.all([
    requireActiveProfileOrRedirect(),
    getOrganizationTimezone(),
  ]);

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

  const visibleEmployees = isManagement
    ? await listEmployeesForCaller()
    : [actor];

  const selectedEmployee = visibleEmployees.find((e) => e.id === employeeId);
  const headerDescription = selectedEmployee
    ? `${employeeDisplayName(selectedEmployee)} · ${selectedEmployee.employee_number} · ${MONTHS[month - 1]} ${year} (${timezone})`
    : `${MONTHS[month - 1]} ${year} (${timezone})`;

  const acknowledgerNames = new Map(
    visibleEmployees.map((e) => [e.id, employeeDisplayName(e)]),
  );

  const prev = new Date(Date.UTC(year, month - 2, 1));
  const next = new Date(Date.UTC(year, month, 1));
  const navQs = (d: Date) =>
    `/attendance/dtr?year=${d.getUTCFullYear()}&month=${d.getUTCMonth() + 1}${isManagement ? `&employee_id=${employeeId}` : ""}`;

  const monthKey = `${year}|${month}|${employeeId}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Daily Time Record" description={headerDescription}>
        <Link
          href="/attendance"
          className="inline-flex min-h-9 items-center whitespace-nowrap text-sm font-medium text-ink-2 underline decoration-rule-2 underline-offset-4 hover:text-ink hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
        >
          ← Back to attendance
        </Link>
      </PageHeader>

      <Card>
        <Form
          action="/attendance/dtr"
          scroll={false}
          className="flex flex-wrap items-end gap-3 px-5 py-4 max-sm:flex-col max-sm:items-stretch"
        >
          {isManagement ? (
            <div>
              <Label htmlFor="employee_id">Employee</Label>
              <Select
                key={`emp-${monthKey}`}
                id="employee_id"
                name="employee_id"
                defaultValue={employeeId}
              >
                {visibleEmployees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {employeeDisplayName(e)}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <div>
            <Label htmlFor="month">Month</Label>
            <Select
              key={`month-${monthKey}`}
              id="month"
              name="month"
              defaultValue={String(month)}
            >
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="year">Year</Label>
            <Input
              key={`year-${monthKey}`}
              id="year"
              name="year"
              type="text"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              defaultValue={year}
              required
              title="Enter a 4-digit year"
              className="w-full tabular-nums sm:w-28"
            />
          </div>
          <Button
            type="submit"
            variant="secondary"
            className="max-sm:w-full sm:w-auto"
          >
            View month
          </Button>
          <div className="flex items-center justify-between gap-3 pt-1 text-sm sm:ml-auto sm:pt-0">
            <Link
              href={navQs(prev)}
              className="inline-flex min-h-9 items-center whitespace-nowrap font-medium text-ink-2 underline decoration-rule-2 underline-offset-4 hover:text-ink hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
            >
              ← Prev month
            </Link>
            <Link
              href={navQs(next)}
              className="inline-flex min-h-9 items-center whitespace-nowrap font-medium text-ink-2 underline decoration-rule-2 underline-offset-4 hover:text-ink hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
            >
              Next month →
            </Link>
          </div>
        </Form>
      </Card>

      <Suspense key={monthKey} fallback={<DtrMonthFallback />}>
        <DtrMonthSection
          actor={actor}
          timezone={timezone}
          year={year}
          month={month}
          employeeId={employeeId}
          isManagement={isManagement}
          acknowledgerNames={acknowledgerNames}
        />
      </Suspense>
    </div>
  );
}
