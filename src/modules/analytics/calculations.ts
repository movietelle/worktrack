import {
  type AttendanceSummary,
  summarizeRecords,
  unacknowledgedDays,
} from "@/modules/attendance/calculations";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";
import type { GitHubActivityType } from "@/types/database";

export interface AnalyticsAttendanceSummary extends AttendanceSummary {
  avgWorkedMinutesPerDay: number | null;
  unacknowledgedDays: number;
  weekdayPresent: number;
  weekdayTotal: number;
}

export interface WeeklyBucket {
  weekStart: string;
  daysPresent: number;
  workedMinutes: number;
  breakMinutes: number;
}

export interface GitHubActivityLike {
  activity_type: GitHubActivityType;
  employee_id: string | null;
  workDate?: string;
  repositoryId?: number | null;
  repositoryName?: string | null;
}

export interface GitHubTypeCount {
  type: GitHubActivityType;
  label: string;
  count: number;
}

const GITHUB_TYPE_LABELS: Array<{ type: GitHubActivityType; label: string }> = [
  { type: "commit", label: "Commits" },
  { type: "pull_request", label: "Pull requests" },
  { type: "pull_request_review", label: "PR reviews" },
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
  return {
    ...base,
    avgWorkedMinutesPerDay:
      base.daysPresent > 0
        ? Math.round(base.totalWorkedMinutes / base.daysPresent)
        : null,
    unacknowledgedDays: unacknowledgedDays(records),
    weekdayPresent: weekdayDates.size,
    weekdayTotal: countWeekdays(from, weekdayEnd),
  };
}

export function weeklyBuckets(
  records: AttendanceWithBreaks[],
  from: string,
  to: string,
  asOf: Date = new Date(),
): WeeklyBucket[] {
  if (to < from) return [];
  const byWeek = new Map<string, AttendanceWithBreaks[]>();
  for (const record of records) {
    const key = weekStartOf(record.work_date);
    const list = byWeek.get(key) ?? [];
    list.push(record);
    byWeek.set(key, list);
  }
  const buckets: WeeklyBucket[] = [];
  for (
    let week = weekStartOf(from);
    week <= weekStartOf(to);
    week = shiftWorkDate(week, 7)
  ) {
    const rows = byWeek.get(week) ?? [];
    const summary = summarizeRecords(rows, asOf);
    buckets.push({
      weekStart: week,
      daysPresent: summary.daysPresent,
      workedMinutes: summary.totalWorkedMinutes,
      breakMinutes: summary.totalBreakMinutesAll,
    });
  }
  return buckets;
}

export function gitHubCountsByType(
  activities: GitHubActivityLike[],
): GitHubTypeCount[] {
  const counts = new Map<GitHubActivityType, number>();
  for (const activity of activities) {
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

export interface ContributionCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export interface ContributionWeek {
  weekStart: string;
  days: ContributionCell[];
}

export interface ContributionGrid {
  weeks: ContributionWeek[];
  total: number;
  maxDaily: number;
}

export function buildContributionGrid(
  activities: Array<{ workDate: string }>,
  endDate: string,
  weeksCount = 53,
): ContributionGrid {
  const counts = new Map<string, number>();
  for (const activity of activities) {
    counts.set(activity.workDate, (counts.get(activity.workDate) ?? 0) + 1);
  }
  const endOffset = parseWorkDate(endDate).getUTCDay();
  const lastSunday = shiftWorkDate(endDate, -endOffset);
  const firstSunday = shiftWorkDate(lastSunday, -(weeksCount - 1) * 7);

  let maxDaily = 0;
  for (const count of counts.values()) maxDaily = Math.max(maxDaily, count);

  const weeks: ContributionWeek[] = [];
  let total = 0;
  for (let w = 0; w < weeksCount; w += 1) {
    const weekStart = shiftWorkDate(firstSunday, w * 7);
    const days: ContributionCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = shiftWorkDate(weekStart, d);
      const future = date > endDate;
      const count = future ? 0 : (counts.get(date) ?? 0);
      total += count;
      const level = (
        count === 0 || maxDaily === 0
          ? 0
          : Math.min(4, Math.ceil((count / maxDaily) * 4))
      ) as ContributionCell["level"];
      days.push({ date, count, level, future });
    }
    weeks.push({ weekStart, days });
  }
  return { weeks, total, maxDaily };
}

export interface RepositoryBreakdownRow {
  repositoryId: number | null;
  label: string;
  total: number;
  commits: number;
}

export interface RepositoryBreakdown {
  rows: RepositoryBreakdownRow[];
  otherActivities: number;
  otherRepositories: number;
}

export function gitHubByRepository(
  activities: GitHubActivityLike[],
  limit = 10,
): RepositoryBreakdown {
  const grouped = new Map<
    number | null,
    { label: string | null; total: number; commits: number }
  >();
  for (const activity of activities) {
    const key = activity.repositoryId ?? null;
    const entry = grouped.get(key) ?? {
      label: null,
      total: 0,
      commits: 0,
    };
    entry.total += 1;
    if (activity.activity_type === "commit") entry.commits += 1;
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
      total: entry.total,
      commits: entry.commits,
    }),
  );
  all.sort(
    (a, b) =>
      b.total - a.total ||
      b.commits - a.commits ||
      a.label.localeCompare(b.label),
  );

  const rows = all.slice(0, limit);
  const rest = all.slice(limit);
  return {
    rows,
    otherActivities: rest.reduce((sum, r) => sum + r.total, 0),
    otherRepositories: rest.length,
  };
}

export function gitHubTotalsByEmployee(
  activities: GitHubActivityLike[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const activity of activities) {
    if (!activity.employee_id) continue;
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
  gitHubTotal: number;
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
      gitHubTotal: gitHubByEmployee.get(employeeId) ?? 0,
    });
  }
  rows.sort(
    (a, b) =>
      b.summary.totalWorkedMinutes - a.summary.totalWorkedMinutes ||
      a.employeeName.localeCompare(b.employeeName),
  );
  return rows;
}
