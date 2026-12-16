import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { todayInTimezone } from "@/lib/dates/timezone";
import {
  shiftWorkDate,
  type WeeklyBucket,
} from "@/modules/analytics/calculations";
import { ContributionGraph } from "@/modules/analytics/components/contribution-graph";
import { getAnalytics } from "@/modules/analytics/queries";
import { formatDuration } from "@/modules/attendance/calculations";
import { getOrganizationTimezone } from "@/modules/attendance/queries";

export const metadata: Metadata = { title: "Analytics" };

export const instant = false;

type AnalyticsPageProps = {
  searchParams: Promise<{ from?: string; to?: string }>;
};

export default function AnalyticsPage(props: AnalyticsPageProps) {
  return (
    <Suspense fallback={<PageFallback />}>
      <AnalyticsPageInner {...props} />
    </Suspense>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-input bg-paper-2 px-3.5 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 font-medium text-ink tabular-nums">{value}</dd>
      {detail ? <p className="mt-0.5 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}

function monthDay(isoDate: string, timezone: string): string {
  return new Date(`${isoDate}T12:00:00.000Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: timezone,
  });
}

function WeeklyChart({
  buckets,
  timezone,
}: {
  buckets: WeeklyBucket[];
  timezone: string;
}) {
  const max = Math.max(1, ...buckets.map((b) => b.workedMinutes));
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[420px]">
        <div className="flex h-44 items-stretch gap-2 border-b border-rule px-1">
          {buckets.map((bucket) => (
            <div
              key={bucket.weekStart}
              className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
              title={`Week of ${monthDay(bucket.weekStart, timezone)}: ${formatDuration(bucket.workedMinutes)} worked, ${formatDuration(bucket.breakMinutes)} breaks`}
            >
              <span className="text-xs text-muted tabular-nums">
                {bucket.workedMinutes > 0
                  ? formatDuration(bucket.workedMinutes)
                  : ""}
              </span>
              <div
                className="w-full max-w-12 rounded-t bg-accent"
                style={{
                  height: `${Math.max(0, (bucket.workedMinutes / max) * 100)}%`,
                }}
              />
            </div>
          ))}
        </div>
        <div className="flex gap-2 px-1 pt-2">
          {buckets.map((bucket) => (
            <div
              key={bucket.weekStart}
              className="min-w-0 flex-1 truncate text-center text-xs text-muted"
            >
              {monthDay(bucket.weekStart, timezone)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

async function AnalyticsPageInner({ searchParams }: AnalyticsPageProps) {
  await io();
  const params = await searchParams;
  const timezone = await getOrganizationTimezone();
  const today = todayInTimezone(timezone);
  const to = params.to ?? today;
  const from = params.from ?? shiftWorkDate(today, -29);

  const data = await getAnalytics(from, to);
  if (!data) return null;

  const { attendance, gitHub } = data;
  const weekdayDetail =
    attendance.weekdayTotal > 0
      ? `${attendance.weekdayPresent} of ${attendance.weekdayTotal} weekdays with attendance`
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Analytics"
        description={
          data.scope === "org"
            ? `Organization-wide activity from ${from} to ${to} (${timezone}).`
            : `Your activity from ${from} to ${to} (${timezone}).`
        }
      />

      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
          <div>
            <Label htmlFor="from">From</Label>
            <Input
              id="from"
              name="from"
              type="date"
              defaultValue={from}
              required
            />
          </div>
          <div>
            <Label htmlFor="to">To</Label>
            <Input id="to" name="to" type="date" defaultValue={to} required />
          </div>
          <Button type="submit" variant="secondary">
            Filter
          </Button>
        </form>
      </Card>

      <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-3">
        <Stat
          label={data.scope === "org" ? "Employee days" : "Days present"}
          value={String(attendance.daysPresent)}
          detail={weekdayDetail}
        />
        <Stat
          label="Worked hours"
          value={formatDuration(attendance.totalWorkedMinutes)}
          detail={`${attendance.completedDays} completed days`}
        />
        <Stat
          label="Avg per worked day"
          value={formatDuration(attendance.avgWorkedMinutesPerDay)}
          detail="Finished days only"
        />
        <Stat
          label="Break time"
          value={formatDuration(attendance.totalBreakMinutesAll)}
        />
        <Stat
          label="Incomplete days"
          value={String(attendance.incompleteDays)}
        />
        <Stat
          label="Unacknowledged days"
          value={String(attendance.unacknowledgedDays)}
        />
      </dl>

      <Card>
        <CardHeader
          title="Worked hours by week"
          description="Breaks excluded; in-progress days count up to now."
        />
        <CardBody>
          {attendance.daysPresent === 0 ? (
            <EmptyState
              title="No attendance in this range"
              description="Worked hours will appear here once attendance is recorded."
            />
          ) : (
            <WeeklyChart buckets={data.weekly} timezone={data.timezone} />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Contribution graph"
          description="Commits per day over the last 30 days, regardless of the filter above."
        />
        <CardBody>
          <ContributionGraph
            grid={data.contribution}
            timezone={data.timezone}
          />
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="GitHub activity"
            description={
              data.scope === "org"
                ? `${gitHub.total} activities in range`
                : `${gitHub.total} of your activities in range`
            }
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {gitHub.byType.map((row) => (
                <Stat
                  key={row.type}
                  label={row.label}
                  value={String(row.count)}
                />
              ))}
              {data.scope === "org" ? (
                <Stat
                  label="Unattributed"
                  value={String(gitHub.unattributed)}
                  detail="Not linked to an employee"
                />
              ) : null}
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Repositories"
            description="Commits by repository in this range."
          />
          <CardBody>
            {data.repositories.rows.length === 0 ? (
              <EmptyState
                title="No repository activity"
                description="Commits will appear here once GitHub events are recorded in this range."
              />
            ) : (
              <>
                <ul className="flex flex-col gap-4">
                  {data.repositories.rows.map((repo) => {
                    const max = data.repositories.rows[0]?.commits ?? 1;
                    return (
                      <li key={repo.repositoryId ?? repo.label}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate font-medium text-ink">
                            {repo.label}
                          </span>
                          <span className="shrink-0 text-muted tabular-nums">
                            {repo.commits}{" "}
                            {repo.commits === 1 ? "commit" : "commits"}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 rounded bg-paper-2">
                          <div
                            className="h-2 rounded bg-accent"
                            style={{
                              width: `${Math.max(
                                2,
                                (repo.commits / max) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {data.repositories.otherCommits > 0 ? (
                  <p className="pt-4 text-xs text-muted">
                    +{data.repositories.otherCommits}{" "}
                    {data.repositories.otherCommits === 1
                      ? "commit"
                      : "commits"}{" "}
                    across {data.repositories.otherRepositories} more{" "}
                    {data.repositories.otherRepositories === 1
                      ? "repository"
                      : "repositories"}
                  </p>
                ) : null}
              </>
            )}
          </CardBody>
        </Card>
      </div>

      {data.scope === "org" ? (
        <Card>
          <CardHeader
            title="Per employee"
            description="Sorted by worked hours, highest first."
          />
          {data.perEmployee.length === 0 ? (
            <CardBody>
              <EmptyState
                title="No records in this range"
                description="Attendance and GitHub activity will appear here once recorded."
              />
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-rule bg-paper-2/60 text-xs font-medium text-muted">
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Employee
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Days
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Worked
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Breaks
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Incomplete
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Unacknowledged
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-4 py-2.5 font-medium"
                    >
                      Commits
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.perEmployee.map((row) => (
                    <tr
                      key={row.employeeId}
                      className="border-b border-rule last:border-0"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-ink">
                        {row.employeeName}
                        {row.employeeNumber ? (
                          <span className="ml-1.5 text-xs font-normal text-muted">
                            {row.employeeNumber}
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {row.summary.daysPresent}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {formatDuration(row.summary.totalWorkedMinutes)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {formatDuration(row.summary.totalBreakMinutesAll)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {row.summary.incompleteDays}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {row.summary.unacknowledgedDays}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {row.commitTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
