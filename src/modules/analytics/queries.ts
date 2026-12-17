import {
  todayInTimezone,
  workDateInTimezone,
  zonedWallTimeToInstant,
} from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import {
  attachBreaksWithPastDayCache,
  getOrganizationTimezone,
} from "@/modules/attendance/queries";
import type { AttendanceRecordRow } from "@/modules/attendance/types";
import { getCurrentProfile } from "@/modules/auth/queries";
import {
  type AnalyticsAttendanceSummary,
  buildContributionGrid,
  type ContributionGrid,
  type DailyBucket,
  dailyBuckets,
  type GitHubActivityLike,
  type GitHubTypeCount,
  gitHubActivityTotal,
  gitHubByRepository,
  gitHubCommitTotalsByEmployee,
  gitHubCountsByType,
  gitHubUnattributedCount,
  type PerEmployeeAnalytics,
  perEmployeeAnalytics,
  type RepositoryBreakdown,
  shiftWorkDate,
  summarizeForAnalytics,
} from "./calculations";

interface AnalyticsData {
  scope: "own" | "org";
  timezone: string;
  from: string;
  to: string;
  attendance: AnalyticsAttendanceSummary;
  daily: DailyBucket[];
  gitHub: {
    total: number;
    byType: GitHubTypeCount[];
    unattributed: number;
  };
  contribution: ContributionGrid;
  repositories: RepositoryBreakdown;
  employeeCount: number;
  perEmployee: PerEmployeeAnalytics[];
}

const RECORD_COLUMNS =
  "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at";

const POSTGREST_PAGE_SIZE = 1000;
const ANALYTICS_MAX_ROWS = 100_000;

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

async function fetchAllPages<TRow>(
  fetchPage: (
    from: number,
    to: number,
  ) => Promise<{ data: TRow[] | null; error: unknown }>,
): Promise<TRow[]> {
  const rows: TRow[] = [];
  for (
    let offset = 0;
    offset < ANALYTICS_MAX_ROWS;
    offset += POSTGREST_PAGE_SIZE
  ) {
    const to = offset + POSTGREST_PAGE_SIZE - 1;
    const { data, error } = await fetchPage(offset, to);
    if (error || !data?.length) break;
    rows.push(...data);
    if (data.length < POSTGREST_PAGE_SIZE) break;
  }
  return rows;
}

function emptyData(
  scope: "own" | "org",
  timezone: string,
  from: string,
  to: string,
  todayWorkDate: string,
): AnalyticsData {
  return {
    scope,
    timezone,
    from,
    to,
    attendance: summarizeForAnalytics([], from, to, todayWorkDate),
    daily: dailyBuckets([], from, to, todayWorkDate),
    gitHub: { total: 0, byType: gitHubCountsByType([]), unattributed: 0 },
    contribution: buildContributionGrid([], todayWorkDate, todayWorkDate),
    repositories: gitHubByRepository([]),
    employeeCount: 0,
    perEmployee: [],
  };
}

async function getFirstAttendanceDate(): Promise<string | null> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  const supabase = await createClient();
  if (!supabase) return null;
  let query = supabase
    .from("attendance_records")
    .select("work_date")
    .order("work_date", { ascending: true })
    .limit(1);
  if (!canAccessManagement(current.profile)) {
    query = query.eq("employee_id", current.profile.id);
  }
  const { data } = await query.maybeSingle();
  return data?.work_date ?? null;
}

export async function getAnalytics(
  from: string,
  to: string,
): Promise<AnalyticsData | null> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  const profile = current.profile;
  const scope = canAccessManagement(profile) ? "org" : "own";
  const timezone = await getOrganizationTimezone();
  const todayWorkDate = todayInTimezone(timezone);
  const asOf = new Date();

  const supabase = await createClient();
  if (!supabase) return emptyData(scope, timezone, from, to, todayWorkDate);

  const dayStartInstant = (date: string) =>
    zonedWallTimeToInstant(date, "00:00", timezone)?.toISOString() ??
    `${date}T00:00:00.000Z`;
  const startInstant = dayStartInstant(from);
  const endInstant = dayStartInstant(shiftWorkDate(to, 1));
  const graphStartDate = shiftWorkDate(todayWorkDate, -29);
  const graphStartInstant = dayStartInstant(graphStartDate);
  const graphEndInstant = dayStartInstant(shiftWorkDate(todayWorkDate, 1));

  const db = supabase as SupabaseClient;
  const [firstAttendanceDate, recordRows, activityRows, graphRows] =
    await Promise.all([
      getFirstAttendanceDate(),
      fetchAllPages(async (pageFrom, pageTo) => {
        let q = db
          .from("attendance_records")
          .select(RECORD_COLUMNS)
          .gte("work_date", from)
          .lte("work_date", to)
          .order("work_date", { ascending: true })
          .order("employee_id", { ascending: true })
          .range(pageFrom, pageTo);
        if (scope === "own") {
          q = q.eq("employee_id", profile.id);
        }
        return q;
      }),
      fetchAllPages(async (pageFrom, pageTo) => {
        let q = db
          .from("github_activities")
          .select(
            "activity_type, employee_id, occurred_at, github_repository_id, external_ref_id, external_ref_number, metadata",
          )
          .gte("occurred_at", startInstant)
          .lt("occurred_at", endInstant)
          .order("occurred_at", { ascending: true })
          .order("id", { ascending: true })
          .range(pageFrom, pageTo);
        if (scope === "own") {
          q = q.eq("employee_id", profile.id);
        }
        return q;
      }),
      fetchAllPages(async (pageFrom, pageTo) => {
        let q = db
          .from("github_activities")
          .select("occurred_at, activity_type")
          .gte("occurred_at", graphStartInstant)
          .lt("occurred_at", graphEndInstant)
          .order("occurred_at", { ascending: true })
          .order("id", { ascending: true })
          .range(pageFrom, pageTo);
        if (scope === "own") {
          q = q.eq("employee_id", profile.id);
        }
        return q;
      }),
    ]);

  const chartStartDate =
    firstAttendanceDate && firstAttendanceDate > from
      ? firstAttendanceDate
      : from;

  const records = await attachBreaksWithPastDayCache(
    (recordRows as unknown as AttendanceRecordRow[]).map((r) => ({
      ...r,
      breaks: [],
    })),
    todayWorkDate,
  );
  interface ActivityRow {
    activity_type: GitHubActivityLike["activity_type"];
    employee_id: string | null;
    occurred_at: string;
    github_repository_id: number | null;
    external_ref_id: number | string | null;
    external_ref_number: number | null;
    metadata: Record<string, unknown>;
  }
  const activities: GitHubActivityLike[] = (
    activityRows as unknown as ActivityRow[]
  ).map((row) => ({
    activity_type: row.activity_type,
    employee_id: row.employee_id,
    workDate: workDateInTimezone(row.occurred_at, timezone),
    repositoryId: row.github_repository_id,
    externalRefId:
      row.external_ref_id == null ? null : Number(row.external_ref_id),
    externalRefNumber: row.external_ref_number,
    repositoryName:
      typeof row.metadata?.repositoryFullName === "string"
        ? row.metadata.repositoryFullName
        : null,
  }));
  const gitHubByEmployee = gitHubCommitTotalsByEmployee(activities);

  const repoIds = [
    ...new Set(
      activities
        .map((a) => a.repositoryId)
        .filter((id): id is number => id !== null),
    ),
  ];
  if (repoIds.length > 0) {
    const { data: repos } = await supabase
      .from("repository_directory")
      .select("github_repository_id, full_name")
      .in("github_repository_id", repoIds);
    const repoNames = new Map<number, string>();
    for (const repo of repos ?? []) {
      repoNames.set(repo.github_repository_id, repo.full_name);
    }
    for (const activity of activities) {
      if (activity.repositoryId != null) {
        const name = repoNames.get(activity.repositoryId);
        if (name) activity.repositoryName = name;
      }
    }
  }

  const contribution = buildContributionGrid(
    (
      graphRows as unknown as Array<{
        occurred_at: string;
        activity_type: GitHubActivityLike["activity_type"];
      }>
    ).map((row) => ({
      activity_type: row.activity_type,
      employee_id: null,
      workDate: workDateInTimezone(row.occurred_at, timezone),
    })),
    graphStartDate,
    todayWorkDate,
  );

  let perEmployee: PerEmployeeAnalytics[] = [];
  if (scope === "org") {
    const employeeIds = [
      ...new Set([
        ...records.map((r) => r.employee_id),
        ...gitHubByEmployee.keys(),
      ]),
    ];
    const names = new Map<
      string,
      { name: string; employeeNumber: string | null }
    >();
    if (employeeIds.length > 0) {
      const { data: directory } = await supabase
        .from("employee_directory")
        .select("id, first_name, last_name, employee_number")
        .in("id", employeeIds);
      for (const p of directory ?? []) {
        names.set(p.id, {
          name:
            [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
            p.employee_number,
          employeeNumber: p.employee_number,
        });
      }
    }
    perEmployee = perEmployeeAnalytics(
      records,
      gitHubByEmployee,
      names,
      from,
      to,
      todayWorkDate,
      asOf,
    );
  }

  return {
    scope,
    timezone,
    from,
    to,
    attendance: summarizeForAnalytics(records, from, to, todayWorkDate, asOf),
    daily: dailyBuckets(records, chartStartDate, to, todayWorkDate, asOf),
    gitHub: {
      total: gitHubActivityTotal(activities),
      byType: gitHubCountsByType(activities),
      unattributed: scope === "org" ? gitHubUnattributedCount(activities) : 0,
    },
    contribution,
    repositories: gitHubByRepository(activities),
    employeeCount: new Set(records.map((r) => r.employee_id)).size,
    perEmployee,
  };
}
