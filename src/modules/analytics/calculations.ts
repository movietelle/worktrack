import {
  type AttendanceSummary,
  summarizeRecords,
  workedAndBreakMinutes,
} from "@/modules/attendance/calculations";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";
import type { GitHubActivityType } from "@/types/database";

export interface AnalyticsAttendanceSummary extends AttendanceSummary {
  avgWorkedMinutesPerDay: number | null;
  unacknowledgedDays: number;
  weekdayPresent: number;
  weekdayTotal: number;
  completedCalendarDays: number;
}

export interface DailyBucket {
  date: string;
  daysPresent: number;
  workedMinutes: number;
  breakMinutes: number;
  employeeCount: number;
  avgWorkedMinutesPerEmployee: number | null;
}

export interface GitHubActivityLike {
  activity_type: GitHubActivityType;
  employee_id: string | null;
  workDate?: string;
  repositoryId?: number | null;
  repositoryName?: string | null;
  externalRefId?: number | null;
  externalRefNumber?: number | null;
}

export interface GitHubTypeCount {
  type: GitHubActivityType;
  label: string;
  count: number;
}

const GITHUB_TYPE_LABELS: Array<{ type: GitHubActivityType; label: string }> = [
  { type: "commit", label: "Commits" },
  { type: "pull_request", label: "Pull requests (distinct)" },
  { type: "pull_request_review", label: "Pull request reviews" },
  { type: "issue", label: "Issues" },
  { type: "issue_comment", label: "Issue comments" },
  { type: "release", label: "Releases" },
];

function parseWorkDate(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

export function shiftWorkDate(iso: string, days: number): string {
  const d = parseWorkDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isWeekday(workDate: string): boolean {
  const day = parseWorkDate(workDate).getUTCDay();
  return day >= 1 && day <= 5;
}

export function countWeekdays(from: string, to: string): number {
  if (to < from) return 0;
  let count = 0;
  for (let d = from; d <= to; d = shiftWorkDate(d, 1)) {
    if (isWeekday(d)) count += 1;
  }
  return count;
}

export function weekStartOf(workDate: string): string {
  const d = parseWorkDate(workDate);
  const offset = (d.getUTCDay() + 6) % 7;
  return shiftWorkDate(workDate, -offset);
}

export function summarizeForAnalytics(
  records: AttendanceWithBreaks[],
  from: string,
  to: string,
  todayWorkDate: string,
  asOf: Date = new Date(),
): AnalyticsAttendanceSummary {
  const base = summarizeRecords(records, asOf);
  const weekdayEnd = to < todayWorkDate ? to : todayWorkDate;
  const weekdayDates = new Set(
    records.filter((r) => isWeekday(r.work_date)).map((r) => r.work_date),
  );
  const finished = records.filter((r) => r.clock_out_at !== null);
  const finishedWorkedMinutes = finished.reduce(
    (sum, r) => sum + (workedAndBreakMinutes(r, r.breaks, asOf).worked ?? 0),
    0,
  );
  const countable = records.filter(
    (r) => !(r.clock_out_at === null && r.work_date < todayWorkDate),
  );
  const countableTotals = countable.reduce(
    (acc, r) => {
      const { worked, breaks } = workedAndBreakMinutes(r, r.breaks, asOf);
      return {
        worked: acc.worked + (worked ?? 0),
        breaks: acc.breaks + breaks,
      };
    },
    { worked: 0, breaks: 0 },
  );
  const firstRecordDate = records.reduce(
    (min, r) => (r.work_date < min ? r.work_date : min),
    to,
  );
  const weekdayStart = firstRecordDate > from ? firstRecordDate : from;
  return {
    ...base,
    totalWorkedMinutes: countableTotals.worked,
    totalBreakMinutesAll: countableTotals.breaks,
    incompleteDays: records.filter((r) => r.status === "incomplete").length,
    avgWorkedMinutesPerDay:
      finished.length > 0
        ? Math.round(finishedWorkedMinutes / finished.length)
        : null,
    unacknowledgedDays: finished.filter((r) => r.acknowledged_at === null)
      .length,
    weekdayPresent: weekdayDates.size,
    weekdayTotal:
      records.length > 0 ? countWeekdays(weekdayStart, weekdayEnd) : 0,
    completedCalendarDays: new Set(finished.map((r) => r.work_date)).size,
  };
}

export function averagePerEmployee(
  totalMinutes: number,
  employeeCount: number,
): number | null {
  return employeeCount > 0 ? Math.round(totalMinutes / employeeCount) : null;
}

export function dailyBuckets(
  records: AttendanceWithBreaks[],
  from: string,
  to: string,
  todayWorkDate: string,
  asOf: Date = new Date(),
): DailyBucket[] {
  if (to < from) return [];
  const byDay = new Map<string, AttendanceWithBreaks[]>();
  for (const record of records) {
    const list = byDay.get(record.work_date) ?? [];
    list.push(record);
    byDay.set(record.work_date, list);
  }
  const buckets: DailyBucket[] = [];
  for (let date = from; date <= to; date = shiftWorkDate(date, 1)) {
    const rows = byDay.get(date) ?? [];
    const countable = rows.filter(
      (r) => !(r.clock_out_at === null && r.work_date < todayWorkDate),
    );
    const totals = countable.reduce(
      (acc, r) => {
        const { worked, breaks } = workedAndBreakMinutes(r, r.breaks, asOf);
        return {
          worked: acc.worked + (worked ?? 0),
          breaks: acc.breaks + breaks,
        };
      },
      { worked: 0, breaks: 0 },
    );
    const employeeCount = new Set(countable.map((r) => r.employee_id)).size;
    buckets.push({
      date,
      daysPresent: rows.length,
      workedMinutes: totals.worked,
      breakMinutes: totals.breaks,
      employeeCount,
      avgWorkedMinutesPerEmployee: averagePerEmployee(
        totals.worked,
        employeeCount,
      ),
    });
  }
  return buckets;
}

function pullRequestDedupeKey(activity: GitHubActivityLike): string | null {
  if (activity.activity_type !== "pull_request") return null;
  if (activity.externalRefId != null) {
    return `id:${activity.externalRefId}`;
  }
  if (activity.repositoryId != null && activity.externalRefNumber != null) {
    return `repo:${activity.repositoryId}:pr:${activity.externalRefNumber}`;
  }
  return null;
}

function countDistinctPullRequest(
  activity: GitHubActivityLike,
  seen: Set<string>,
): boolean {
  if (activity.activity_type !== "pull_request") return true;
  const key = pullRequestDedupeKey(activity);
  if (key === null) return true;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

export function gitHubCountsByType(
  activities: GitHubActivityLike[],
): GitHubTypeCount[] {
  const counts = new Map<GitHubActivityType, number>();
  const seenPullRequests = new Set<string>();
  for (const activity of activities) {
    if (!countDistinctPullRequest(activity, seenPullRequests)) continue;
    counts.set(
      activity.activity_type,
      (counts.get(activity.activity_type) ?? 0) + 1,
    );
  }
  return GITHUB_TYPE_LABELS.map(({ type, label }) => ({
    type,
    label,
    count: counts.get(type) ?? 0,
  }));
}

export function gitHubActivityTotal(activities: GitHubActivityLike[]): number {
  return gitHubCountsByType(activities).reduce(
    (sum, row) => sum + row.count,
    0,
  );
}

export function gitHubUnattributedCount(
  activities: GitHubActivityLike[],
): number {
  const seenPullRequests = new Set<string>();
  let total = 0;
  for (const activity of activities) {
    if (activity.employee_id !== null) continue;
    if (!countDistinctPullRequest(activity, seenPullRequests)) continue;
    total += 1;
  }
  return total;
}

interface ContributionCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  blank: boolean;
}

interface ContributionWeek {
  weekStart: string;
  days: ContributionCell[];
}

export interface ContributionGrid {
  weeks: ContributionWeek[];
  total: number;
  maxDaily: number;
}

export function buildContributionGrid(
  activities: GitHubActivityLike[],
  startDate: string,
  endDate: string,
): ContributionGrid {
  const counts = new Map<string, number>();
  for (const activity of activities) {
    if (activity.activity_type !== "commit" || !activity.workDate) continue;
    counts.set(activity.workDate, (counts.get(activity.workDate) ?? 0) + 1);
  }
  const firstSunday = shiftWorkDate(
    startDate,
    -parseWorkDate(startDate).getUTCDay(),
  );
  const lastSunday = shiftWorkDate(
    endDate,
    -parseWorkDate(endDate).getUTCDay(),
  );
  const weeksCount =
    Math.round(
      (parseWorkDate(lastSunday).getTime() -
        parseWorkDate(firstSunday).getTime()) /
        (7 * 24 * 60 * 60 * 1000),
    ) + 1;

  let maxDaily = 0;
  for (const count of counts.values()) maxDaily = Math.max(maxDaily, count);

  const weeks: ContributionWeek[] = [];
  let total = 0;
  for (let w = 0; w < weeksCount; w += 1) {
    const weekStart = shiftWorkDate(firstSunday, w * 7);
    const days: ContributionCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = shiftWorkDate(weekStart, d);
      const blank = date > endDate || date < startDate;
      const count = blank ? 0 : (counts.get(date) ?? 0);
      total += count;
      const level = (
        count === 0 || maxDaily === 0
          ? 0
          : Math.min(4, Math.ceil((count / maxDaily) * 4))
      ) as ContributionCell["level"];
      days.push({ date, count, level, blank });
    }
    weeks.push({ weekStart, days });
  }
  return { weeks, total, maxDaily };
}

interface RepositoryBreakdownRow {
  repositoryId: number | null;
  label: string;
  commits: number;
}

export interface RepositoryBreakdown {
  rows: RepositoryBreakdownRow[];
  otherCommits: number;
  otherRepositories: number;
}

export function gitHubByRepository(
  activities: GitHubActivityLike[],
  limit = 10,
): RepositoryBreakdown {
  const grouped = new Map<
    number | null,
    { label: string | null; commits: number }
  >();
  for (const activity of activities) {
    if (activity.activity_type !== "commit") continue;
    const key = activity.repositoryId ?? null;
    const entry = grouped.get(key) ?? {
      label: null,
      commits: 0,
    };
    entry.commits += 1;
    if (!entry.label && activity.repositoryName) {
      entry.label = activity.repositoryName;
    }
    grouped.set(key, entry);
  }

  const all: RepositoryBreakdownRow[] = [...grouped.entries()].map(
    ([repositoryId, entry]) => ({
      repositoryId,
      label:
        entry.label ??
        (repositoryId !== null
          ? `Repository ${repositoryId}`
          : "Unknown repository"),
      commits: entry.commits,
    }),
  );
  all.sort((a, b) => b.commits - a.commits || a.label.localeCompare(b.label));

  const rows = all.slice(0, limit);
  const rest = all.slice(limit);
  return {
    rows,
    otherCommits: rest.reduce((sum, r) => sum + r.commits, 0),
    otherRepositories: rest.length,
  };
}

export function gitHubCommitTotalsByEmployee(
  activities: GitHubActivityLike[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const activity of activities) {
    if (activity.activity_type !== "commit" || !activity.employee_id) continue;
    totals.set(
      activity.employee_id,
      (totals.get(activity.employee_id) ?? 0) + 1,
    );
  }
  return totals;
}

export interface PerEmployeeAnalytics {
  employeeId: string;
  employeeName: string;
  employeeNumber: string | null;
  summary: AnalyticsAttendanceSummary;
  commitTotal: number;
}

export function perEmployeeAnalytics(
  records: AttendanceWithBreaks[],
  gitHubByEmployee: Map<string, number>,
  names: Map<string, { name: string; employeeNumber: string | null }>,
  from: string,
  to: string,
  todayWorkDate: string,
  asOf: Date = new Date(),
): PerEmployeeAnalytics[] {
  const byEmployee = new Map<string, AttendanceWithBreaks[]>();
  for (const record of records) {
    const list = byEmployee.get(record.employee_id) ?? [];
    list.push(record);
    byEmployee.set(record.employee_id, list);
  }
  const rows: PerEmployeeAnalytics[] = [];
  for (const [employeeId, employeeRecords] of byEmployee) {
    const identity = names.get(employeeId);
    rows.push({
      employeeId,
      employeeName: identity?.name ?? employeeId,
      employeeNumber: identity?.employeeNumber ?? null,
      summary: summarizeForAnalytics(
        employeeRecords,
        from,
        to,
        todayWorkDate,
        asOf,
      ),
      commitTotal: gitHubByEmployee.get(employeeId) ?? 0,
    });
  }
  rows.sort(
    (a, b) =>
      b.summary.totalWorkedMinutes - a.summary.totalWorkedMinutes ||
      a.employeeName.localeCompare(b.employeeName),
  );
  return rows;
}
