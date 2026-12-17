import { describe, expect, it } from "vitest";
import {
  averagePerEmployee,
  buildContributionGrid,
  countWeekdays,
  dailyBuckets,
  gitHubByRepository,
  gitHubCommitTotalsByEmployee,
  gitHubCountsByType,
  perEmployeeAnalytics,
  summarizeForAnalytics,
  weekStartOf,
} from "@/modules/analytics/calculations";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";

const record = (
  over: Partial<AttendanceWithBreaks> = {},
): AttendanceWithBreaks => ({
  id: `rec-${Math.random()}`,
  employee_id: "emp-1",
  work_date: "2026-01-05",
  clock_in_at: "2026-01-05T00:00:00.000Z",
  clock_out_at: "2026-01-05T09:00:00.000Z",
  clock_in_method: "manual",
  clock_out_method: "manual",
  status: "completed",
  notes: null,
  acknowledged_by: "mgr-1",
  acknowledged_at: "2026-01-06T00:00:00.000Z",
  created_at: "2026-01-05T00:00:00.000Z",
  updated_at: "2026-01-05T09:00:00.000Z",
  breaks: [],
  ...over,
});

const commitOn = (workDate: string) => ({
  activity_type: "commit" as const,
  employee_id: "e1",
  workDate,
});

describe("averagePerEmployee", () => {
  it("divides org totals by distinct employees with records", () => {
    expect(averagePerEmployee(9108, 10)).toBe(911);
    expect(averagePerEmployee(9108, 0)).toBeNull();
  });
});

describe("countWeekdays", () => {
  it("counts Monday to Friday only", () => {
    expect(countWeekdays("2026-01-05", "2026-01-11")).toBe(5);
    expect(countWeekdays("2026-01-10", "2026-01-11")).toBe(0);
    expect(countWeekdays("2026-01-11", "2026-01-05")).toBe(0);
  });
});

describe("weekStartOf", () => {
  it("returns the Monday of the week", () => {
    expect(weekStartOf("2026-01-05")).toBe("2026-01-05");
    expect(weekStartOf("2026-01-07")).toBe("2026-01-05");
    expect(weekStartOf("2026-01-11")).toBe("2026-01-05");
    expect(weekStartOf("2026-01-12")).toBe("2026-01-12");
  });
});

describe("summarizeForAnalytics", () => {
  it("averages worked minutes and counts weekdays present once", () => {
    const records = [
      record(),
      record({ work_date: "2026-01-06", acknowledged_at: null }),
      record({ work_date: "2026-01-10" }),
      record({
        work_date: "2026-01-07",
        clock_in_at: "2026-01-07T00:00:00.000Z",
        clock_out_at: null,
        status: "incomplete",
      }),
    ];
    const summary = summarizeForAnalytics(
      records,
      "2026-01-05",
      "2026-01-11",
      "2026-01-11",
      new Date("2026-01-11T00:00:00.000Z"),
    );
    expect(summary.daysPresent).toBe(4);
    expect(summary.totalWorkedMinutes).toBe(540 * 3);
    expect(summary.avgWorkedMinutesPerDay).toBe(540);
    expect(summary.unacknowledgedDays).toBe(1);
    expect(summary.weekdayPresent).toBe(3);
    expect(summary.weekdayTotal).toBe(5);
    expect(summary.completedCalendarDays).toBe(3);
  });

  it("excludes in-progress days from the average and strict incomplete count", () => {
    const summary = summarizeForAnalytics(
      [
        record(),
        record({
          work_date: "2026-01-06",
          clock_in_at: "2026-01-06T00:00:00.000Z",
          clock_out_at: null,
          status: "in_progress",
          acknowledged_at: null,
        }),
      ],
      "2026-01-05",
      "2026-01-11",
      "2026-01-11",
      new Date("2026-01-06T03:00:00.000Z"),
    );
    expect(summary.avgWorkedMinutesPerDay).toBe(540);
    expect(summary.incompleteDays).toBe(0);
    expect(summary.unacknowledgedDays).toBe(0);
    expect(summary.totalWorkedMinutes).toBe(540);
  });

  it("excludes stale open records from worked totals", () => {
    const summary = summarizeForAnalytics(
      [
        record(),
        record({
          work_date: "2026-01-06",
          clock_in_at: "2026-01-06T00:00:00.000Z",
          clock_out_at: null,
          status: "in_progress",
        }),
      ],
      "2026-01-05",
      "2026-01-11",
      "2026-01-11",
      new Date("2026-01-11T00:00:00.000Z"),
    );
    expect(summary.totalWorkedMinutes).toBe(540);
    expect(summary.totalBreakMinutesAll).toBe(0);
  });

  it("caps weekday totals at today and at the first record", () => {
    const empty = summarizeForAnalytics(
      [],
      "2026-01-05",
      "2026-01-31",
      "2026-01-07",
      new Date("2026-01-07T00:00:00.000Z"),
    );
    expect(empty.weekdayTotal).toBe(0);
    expect(empty.avgWorkedMinutesPerDay).toBeNull();

    const summary = summarizeForAnalytics(
      [
        record({
          work_date: "2026-01-07",
          clock_in_at: "2026-01-07T00:00:00.000Z",
          clock_out_at: "2026-01-07T09:00:00.000Z",
        }),
      ],
      "2026-01-05",
      "2026-01-31",
      "2026-01-09",
      new Date("2026-01-09T00:00:00.000Z"),
    );
    expect(summary.weekdayTotal).toBe(3);
    expect(summary.weekdayPresent).toBe(1);
  });
});

describe("dailyBuckets", () => {
  it("includes empty days and excludes break time from worked", () => {
    const records = [
      record({
        breaks: [
          {
            id: "b1",
            attendance_id: "r",
            break_type: "lunch",
            break_start_at: "2026-01-05T04:00:00.000Z",
            break_end_at: "2026-01-05T05:00:00.000Z",
            created_at: "2026-01-05T04:00:00.000Z",
          },
        ],
      }),
      record({
        employee_id: "emp-2",
        work_date: "2026-01-06",
        clock_in_at: "2026-01-06T00:00:00.000Z",
        clock_out_at: "2026-01-06T04:30:00.000Z",
      }),
    ];
    const buckets = dailyBuckets(
      records,
      "2026-01-05",
      "2026-01-07",
      "2026-01-18",
      new Date("2026-01-18T00:00:00.000Z"),
    );
    expect(buckets.map((b) => b.date)).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
    ]);
    expect(buckets[0]?.workedMinutes).toBe(480);
    expect(buckets[0]?.breakMinutes).toBe(60);
    expect(buckets[0]?.avgWorkedMinutesPerEmployee).toBe(480);
    expect(buckets[1]?.workedMinutes).toBe(270);
    expect(buckets[1]?.avgWorkedMinutesPerEmployee).toBe(270);
    expect(buckets[2]?.workedMinutes).toBe(0);
    expect(buckets[2]?.avgWorkedMinutesPerEmployee).toBeNull();
    expect(buckets[2]?.daysPresent).toBe(0);
  });
});

describe("gitHub aggregation", () => {
  const activities = [
    { activity_type: "commit" as const, employee_id: "emp-1" },
    { activity_type: "commit" as const, employee_id: "emp-1" },
    { activity_type: "pull_request" as const, employee_id: null },
    { activity_type: "issue" as const, employee_id: "emp-2" },
  ];

  it("counts every type in order, zero-filled", () => {
    const byType = gitHubCountsByType(activities);
    expect(byType.map((r) => [r.type, r.count])).toEqual([
      ["commit", 2],
      ["pull_request", 1],
      ["pull_request_review", 0],
      ["issue", 1],
      ["issue_comment", 0],
      ["release", 0],
    ]);
  });

  it("counts distinct pull requests, not webhook events", () => {
    const byType = gitHubCountsByType([
      {
        activity_type: "pull_request",
        employee_id: "emp-1",
        externalRefId: 7001,
      },
      {
        activity_type: "pull_request",
        employee_id: "emp-1",
        externalRefId: 7001,
      },
      {
        activity_type: "pull_request",
        employee_id: null,
        externalRefId: 7002,
      },
    ]);
    expect(byType.find((r) => r.type === "pull_request")?.count).toBe(2);
  });

  it("totals attributed commits per employee, ignoring other types", () => {
    const totals = gitHubCommitTotalsByEmployee(activities);
    expect(totals.get("emp-1")).toBe(2);
    expect(totals.has("emp-2")).toBe(false);
    expect(totals.size).toBe(1);
  });
});

describe("buildContributionGrid", () => {
  it("aligns weeks Sunday-first and blanks days outside the range", () => {
    const grid = buildContributionGrid(
      [
        commitOn("2026-01-05"),
        commitOn("2026-01-05"),
        commitOn("2026-01-06"),
        commitOn("2025-12-01"),
        {
          activity_type: "pull_request" as const,
          employee_id: "e1",
          workDate: "2026-01-05",
        },
      ],
      "2026-01-05",
      "2026-01-11",
    );
    expect(grid.weeks).toHaveLength(2);
    expect(grid.weeks[0]?.weekStart).toBe("2026-01-04");
    expect(grid.weeks[1]?.weekStart).toBe("2026-01-11");
    expect(grid.total).toBe(3);
    const monday = grid.weeks[0]?.days[1];
    expect(monday).toMatchObject({ date: "2026-01-05", count: 2, level: 4 });
    const tuesday = grid.weeks[0]?.days[2];
    expect(tuesday?.level).toBe(2);
    const beforeStart = grid.weeks[0]?.days[0];
    expect(beforeStart).toMatchObject({
      date: "2026-01-04",
      blank: true,
      count: 0,
    });
    const last = grid.weeks[1]?.days[6];
    expect(last).toMatchObject({ date: "2026-01-17", blank: true, count: 0 });
  });

  it("spans only the weeks covering a 30-day window", () => {
    const grid = buildContributionGrid([], "2026-01-05", "2026-02-03");
    expect(grid.weeks).toHaveLength(5);
    expect(grid.weeks[0]?.weekStart).toBe("2026-01-04");
    expect(grid.weeks[4]?.weekStart).toBe("2026-02-01");
    expect(grid.total).toBe(0);
    expect(grid.maxDaily).toBe(0);
  });
});

describe("gitHubByRepository", () => {
  it("groups, labels, and sorts by total activity", () => {
    const result = gitHubByRepository([
      {
        activity_type: "commit",
        employee_id: "e1",
        repositoryId: 2,
        repositoryName: "acme/web",
      },
      {
        activity_type: "commit",
        employee_id: "e1",
        repositoryId: 1,
        repositoryName: "acme/api",
      },
      {
        activity_type: "pull_request",
        employee_id: "e1",
        repositoryId: 1,
        repositoryName: "acme/api",
      },
      {
        activity_type: "issue",
        employee_id: "e1",
        repositoryId: null,
        repositoryName: null,
      },
      {
        activity_type: "commit",
        employee_id: "e1",
        repositoryId: 99,
        repositoryName: null,
      },
    ]);
    expect(result.rows.map((r) => [r.label, r.commits])).toEqual([
      ["acme/api", 1],
      ["acme/web", 1],
      ["Repository 99", 1],
    ]);
    expect(result.otherCommits).toBe(0);
  });

  it("rolls repositories past the limit into other counts", () => {
    const activities = Array.from({ length: 12 }, (_, i) => ({
      activity_type: "commit" as const,
      employee_id: "e1",
      repositoryId: i + 1,
      repositoryName: `acme/repo-${i + 1}`,
    }));
    const result = gitHubByRepository(activities, 10);
    expect(result.rows).toHaveLength(10);
    expect(result.otherRepositories).toBe(2);
    expect(result.otherCommits).toBe(2);
  });
});

describe("perEmployeeAnalytics", () => {
  it("summarizes per employee, sorted by worked time desc", () => {
    const records = [
      record({ employee_id: "emp-2", acknowledged_at: null }),
      record({ employee_id: "emp-1" }),
      record({
        employee_id: "emp-1",
        work_date: "2026-01-06",
        clock_in_at: "2026-01-06T00:00:00.000Z",
        clock_out_at: "2026-01-06T09:00:00.000Z",
      }),
    ];
    const rows = perEmployeeAnalytics(
      records,
      new Map([["emp-2", 7]]),
      new Map([
        ["emp-1", { name: "Ana Cruz", employeeNumber: "EMP-1" }],
        ["emp-2", { name: "Ben Reyes", employeeNumber: "EMP-2" }],
      ]),
      "2026-01-05",
      "2026-01-11",
      "2026-01-11",
      new Date("2026-01-11T00:00:00.000Z"),
    );
    expect(rows.map((r) => r.employeeId)).toEqual(["emp-1", "emp-2"]);
    expect(rows[0]?.employeeName).toBe("Ana Cruz");
    expect(rows[0]?.summary.daysPresent).toBe(2);
    expect(rows[1]?.commitTotal).toBe(7);
    expect(rows[1]?.summary.unacknowledgedDays).toBe(1);
  });
});
