import Link from "next/link";
import type { Metadata } from "next";
import { getMyTodayAttendance, listMyRecentAttendance } from "@/modules/attendance/queries";
import { formatDuration, workedMinutes } from "@/modules/attendance/calculations";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { PageHeader, EmptyState } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AttendancePanel } from "@/modules/attendance/components/attendance-panel";

export const metadata: Metadata = { title: "Attendance · WorkTrack" };

export default async function AttendancePage() {
  const [today, recent] = await Promise.all([
    getMyTodayAttendance(),
    listMyRecentAttendance(7),
  ]);
  if (!today) return null;

  const { record, timezone, todayWorkDate } = today;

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
          <AttendancePanel record={record} timezone={timezone} todayWorkDate={todayWorkDate} />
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
                  Worked {formatDuration(workedMinutes(r, r.breaks))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
