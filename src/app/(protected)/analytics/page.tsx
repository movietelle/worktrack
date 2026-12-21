import type { Metadata } from "next";
import { io } from "next/cache";
import Form from "next/form";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StatTile } from "@/components/shared/stat-tile";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { todayInTimezone } from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import {
  AnalyticsDataFallback,
  DailyChart,
  PerEmployeeTableCard,
  RepositoryBreakdownCard,
} from "@/modules/analytics/components/analytics-sections";
import { ContributionGraph } from "@/modules/analytics/components/contribution-graph";
import { getAnalytics } from "@/modules/analytics/queries";
import { parseAnalyticsDateRange } from "@/modules/analytics/validations/range";
import { getOrganizationTimezone } from "@/modules/attendance/queries";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";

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

async function AnalyticsDataContent({
  from,
  to,
}: {
  from: string;
  to: string;
}) {
  const data = await getAnalytics(from, to);
  if (!data) redirect("/login");

  const { attendance, gitHub } = data;

  return (
    <>
      <Card>
        <CardHeader
          title="Worked hours by day"
          description={
            data.scope === "org"
              ? "Average hours per employee per day. Breaks excluded; in-progress days count up to now."
              : "Breaks excluded; in-progress days count up to now."
          }
        />
        <CardBody>
          {attendance.daysPresent === 0 ? (
            <EmptyState
              title="No attendance in this range"
              description="Worked hours will appear here once attendance is recorded."
            />
          ) : (
            <DailyChart
              buckets={data.daily}
              timezone={data.timezone}
              org={data.scope === "org"}
            />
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
                ? `${gitHub.total} in range · pull requests are unique PRs with activity between From and To`
                : `${gitHub.total} of yours in range · pull requests are unique PRs with activity between From and To`
            }
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {gitHub.byType.map((row) => (
                <StatTile
                  key={row.type}
                  label={row.label}
                  value={String(row.count)}
                />
              ))}
              {data.scope === "org" ? (
                <StatTile
                  label="Unattributed"
                  value={String(gitHub.unattributed)}
                  detail="Not linked to an employee"
                />
              ) : null}
            </dl>
          </CardBody>
        </Card>

        <RepositoryBreakdownCard
          rows={data.repositories.rows}
          otherCommits={data.repositories.otherCommits}
          otherRepositories={data.repositories.otherRepositories}
        />
      </div>

      {data.scope === "org" ? (
        <PerEmployeeTableCard rows={data.perEmployee} />
      ) : null}
    </>
  );
}

async function AnalyticsPageInner({ searchParams }: AnalyticsPageProps) {
  await io();
  const [params, profile, timezone] = await Promise.all([
    searchParams,
    requireActiveProfileOrRedirect(),
    getOrganizationTimezone(),
  ]);
  const today = todayInTimezone(timezone);
  const { from, to } = parseAnalyticsDateRange(params, today);
  const orgScope = canAccessManagement(profile);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Analytics"
        description={
          orgScope
            ? `Organization-wide activity from ${from} to ${to} (${timezone}).`
            : `Your activity from ${from} to ${to} (${timezone}).`
        }
      />

      <Card>
        <Form
          action="/analytics"
          scroll={false}
          className="flex flex-wrap items-end gap-3 px-5 py-4 max-sm:flex-col max-sm:items-stretch"
        >
          <div>
            <Label htmlFor="from">From</Label>
            <Input
              key={from}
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
              key={to}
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

      <Suspense key={`${from}-${to}`} fallback={<AnalyticsDataFallback />}>
        <AnalyticsDataContent from={from} to={to} />
      </Suspense>
    </div>
  );
}
