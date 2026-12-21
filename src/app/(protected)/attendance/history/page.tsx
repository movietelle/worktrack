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
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { todayInTimezone } from "@/lib/dates/timezone";
import { AttendanceTable } from "@/modules/attendance/components/attendance-table";
import {
  getOrganizationTimezone,
  listMyAttendancePage,
} from "@/modules/attendance/queries";

export const metadata: Metadata = { title: "Attendance History" };

export const instant = false;

const PAGE_SIZE = 20;

function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type AttendanceHistoryPageProps = {
  searchParams: Promise<{ from?: string; to?: string; page?: string }>;
};

export default function AttendanceHistoryPage(
  props: AttendanceHistoryPageProps,
) {
  return (
    <Suspense fallback={<PageFallback />}>
      <AttendanceHistoryPageInner {...props} />
    </Suspense>
  );
}

function HistoryTableFallback() {
  return (
    <Card>
      <Skeleton className="mx-5 mb-5 h-48 w-auto max-w-full" />
    </Card>
  );
}

async function AttendanceHistoryTableSection({
  from,
  to,
  page,
  timezone,
}: {
  from: string;
  to: string;
  page: number;
  timezone: string;
}) {
  await io();
  const now = new Date();
  const result = await listMyAttendancePage({
    from,
    to,
    page,
    pageSize: PAGE_SIZE,
  });
  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const qs = (p: number) =>
    `/attendance/history?from=${from}&to=${to}&page=${p}`;

  return (
    <Card>
      {result.items.length === 0 ? (
        <EmptyState
          title="No records in this range"
          description={`No attendance between ${from} and ${to}. Try a wider range.`}
        />
      ) : (
        <>
          <AttendanceTable
            rows={result.items}
            timezone={timezone}
            asOf={now}
            showAcknowledgement
          />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm text-ink-2">
            <span>
              Page {page} of {totalPages} · {result.total}{" "}
              {result.total === 1 ? "record" : "records"}
            </span>
            <span className="flex shrink-0 gap-3">
              {page > 1 ? (
                <Link
                  href={qs(page - 1)}
                  className="inline-flex min-h-9 items-center font-medium underline decoration-rule-2 underline-offset-4 hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
                >
                  Previous
                </Link>
              ) : null}
              {page < totalPages ? (
                <Link
                  href={qs(page + 1)}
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
  );
}

async function AttendanceHistoryPageInner({
  searchParams,
}: AttendanceHistoryPageProps) {
  await io();
  const [params, timezone] = await Promise.all([
    searchParams,
    getOrganizationTimezone(),
  ]);
  const today = todayInTimezone(timezone);
  const to = params.to ?? today;
  const from = params.from ?? shiftDate(today, -29);
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const tableKey = `${from}|${to}|${page}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Attendance history"
        description={`Your records from ${from} to ${to} (${timezone}).`}
      >
        <Link
          href="/attendance"
          className="inline-flex min-h-9 items-center text-sm font-medium text-ink-2 underline decoration-rule-2 underline-offset-4 hover:text-ink hover:decoration-ink sm:min-h-0 sm:no-underline sm:hover:underline"
        >
          ← Back to attendance
        </Link>
      </PageHeader>

      <Card>
        <Form
          action="/attendance/history"
          scroll={false}
          className="flex flex-wrap items-end gap-3 px-5 py-4 max-sm:flex-col max-sm:items-stretch"
        >
          <div>
            <Label htmlFor="from">From</Label>
            <Input
              key={`${from}|${page}`}
              id="from"
              name="from"
              type="date"
              defaultValue={from}
              required
            />
          </div>
          <div>
            <Label htmlFor="to">To</Label>
            <Input
              key={`${to}|${page}`}
              id="to"
              name="to"
              type="date"
              defaultValue={to}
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
        </Form>
      </Card>

      <Suspense key={tableKey} fallback={<HistoryTableFallback />}>
        <AttendanceHistoryTableSection
          from={from}
          to={to}
          page={page}
          timezone={timezone}
        />
      </Suspense>
    </div>
  );
}
