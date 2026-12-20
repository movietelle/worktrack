import { EmptyState } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type {
  DailyBucket,
  RepositoryBreakdown,
} from "@/modules/analytics/calculations";
import { formatDuration } from "@/modules/attendance/calculations";

function monthDay(isoDate: string, timezone: string): string {
  return new Date(`${isoDate}T12:00:00.000Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: timezone,
  });
}

export function DailyChart({
  buckets,
  timezone,
  org,
}: {
  buckets: DailyBucket[];
  timezone: string;
  org: boolean;
}) {
  const valueOf = (bucket: DailyBucket) =>
    org ? (bucket.avgWorkedMinutesPerEmployee ?? 0) : bucket.workedMinutes;
  const max = Math.max(1, ...buckets.map(valueOf));
  const summary = org
    ? `Daily average worked time per employee for ${buckets.length} days.`
    : `Daily worked time for ${buckets.length} days.`;
  return (
    <div className="overflow-x-auto">
      <span className="sr-only">{summary}</span>
      <div className="min-w-[420px]" aria-hidden="true">
        <div className="flex h-44 items-stretch gap-2 border-b border-rule px-1">
          {buckets.map((bucket) => {
            const value = valueOf(bucket);
            return (
              <div
                key={bucket.date}
                className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                title={
                  org
                    ? `${monthDay(bucket.date, timezone)}: avg ${formatDuration(bucket.avgWorkedMinutesPerEmployee)} per employee (${bucket.employeeCount} employees), ${formatDuration(bucket.breakMinutes)} breaks`
                    : `${monthDay(bucket.date, timezone)}: ${formatDuration(bucket.workedMinutes)} worked, ${formatDuration(bucket.breakMinutes)} breaks`
                }
              >
                <span className="text-xs text-muted tabular-nums">
                  {value > 0 ? formatDuration(value) : ""}
                </span>
                <div
                  className="w-full max-w-12 rounded-t bg-accent"
                  style={{
                    height: `${Math.max(0, (value / max) * 100)}%`,
                  }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 px-1 pt-2">
          {buckets.map((bucket) => (
            <div
              key={bucket.date}
              className="min-w-0 flex-1 truncate text-center text-xs text-muted"
            >
              {monthDay(bucket.date, timezone)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AnalyticsDataFallback() {
  return (
    <>
      <Card>
        <CardHeader title="Worked hours by day" description="Loading…" />
        <CardBody>
          <div className="h-44 animate-pulse rounded-input bg-paper-2" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Contribution graph" description="Loading…" />
        <CardBody>
          <div className="h-32 animate-pulse rounded-input bg-paper-2" />
        </CardBody>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardBody>
            <div className="h-36 animate-pulse rounded-input bg-paper-2" />
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="h-36 animate-pulse rounded-input bg-paper-2" />
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function RepositoryBreakdownCard({
  rows,
  otherCommits,
  otherRepositories,
}: {
  rows: RepositoryBreakdown["rows"];
  otherCommits: number;
  otherRepositories: number;
}) {
  return (
    <Card>
      <CardHeader
        title="Repositories"
        description="Commits by repository in this range."
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState
            title="No repository activity"
            description="Commits will appear here once GitHub events are recorded in this range."
          />
        ) : (
          <>
            <ul className="flex flex-col gap-4">
              {rows.map((repo) => {
                const max = rows[0]?.commits ?? 1;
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
                          width: `${Math.max(2, (repo.commits / max) * 100)}%`,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            {otherCommits > 0 ? (
              <p className="pt-4 text-xs text-muted">
                +{otherCommits} {otherCommits === 1 ? "commit" : "commits"}{" "}
                across {otherRepositories} more{" "}
                {otherRepositories === 1 ? "repository" : "repositories"}
              </p>
            ) : null}
          </>
        )}
      </CardBody>
    </Card>
  );
}

export function PerEmployeeTableCard({
  rows,
}: {
  rows: Array<{
    employeeId: string;
    employeeName: string;
    employeeNumber: string | null;
    summary: {
      daysPresent: number;
      totalWorkedMinutes: number;
      totalBreakMinutesAll: number;
      incompleteDays: number;
      unacknowledgedDays: number;
    };
    commitTotal: number;
  }>;
}) {
  return (
    <Card>
      <CardHeader
        title="Per employee"
        description="Sorted by worked hours, highest first."
      />
      {rows.length === 0 ? (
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
              {rows.map((row) => (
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
  );
}
