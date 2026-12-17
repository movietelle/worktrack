import { describe, expect, it } from "vitest";
import {
  canPrintDtr,
  formatDuration,
  getAttendancePhase,
  monthBounds,
  summarizeRecords,
  summarizeTodayAttendance,
  totalBreakMinutes,
  unacknowledgedDays,
  workedMinutes,
} from "@/modules/attendance/calculations";
import { attendanceErrorMessage } from "@/modules/attendance/errors";
import type { AttendanceRecordRow } from "@/modules/attendance/types";

const record = (
  over: Partial<AttendanceRecordRow> = {},
): AttendanceRecordRow => ({
  id: "rec-1",
  employee_id: "emp-1",
  work_date: "2026-01-05",
  clock_in_at: "2026-01-05T08:00:00.000Z",
  clock_out_at: "2026-01-05T17:00:00.000Z",
  clock_in_method: "manual",
  clock_out_method: "manual",
  status: "completed",
  notes: null,
  acknowledged_by: null,
  acknowledged_at: null,
  created_at: "2026-01-05T08:00:00.000Z",
  updated_at: "2026-01-05T17:00:00.000Z",
  ...over,
});

const brk = (start: string, end: string | null) => ({
  id: `b-${start}`,
  attendance_id: "rec-1",
  break_type: "break",
  break_start_at: start,
  break_end_at: end,
  created_at: start,
});

describe("workedMinutes", () => {
  it("computes completed duration without breaks", () => {
    expect(workedMinutes(record(), [])).toBe(540);
  });

  it("subtracts a single break", () => {
    const breaks = [
      brk("2026-01-05T12:00:00.000Z", "2026-01-05T13:00:00.000Z"),
    ];
    expect(workedMinutes(record(), breaks)).toBe(480);
  });

  it("subtracts multiple breaks", () => {
    const breaks = [
      brk("2026-01-05T10:00:00.000Z", "2026-01-05T10:15:00.000Z"),
      brk("2026-01-05T12:00:00.000Z", "2026-01-05T13:00:00.000Z"),
      brk("2026-01-05T15:00:00.000Z", "2026-01-05T15:30:00.000Z"),
    ];
    expect(workedMinutes(record(), breaks)).toBe(540 - 15 - 60 - 30);
  });

  it("counts an open break up to asOf for in-progress records", () => {
    const open = record({
      clock_out_at: null,
      clock_out_method: null,
      status: "in_progress",
    });
    const breaks = [brk("2026-01-05T12:00:00.000Z", null)];
    const asOf = new Date("2026-01-05T12:30:00.000Z");
    expect(workedMinutes(open, breaks, asOf)).toBe(240); // 08:00-12:30 minus 30m break
  });

  it("returns null for incomplete records instead of accruing against asOf", () => {
    const incomplete = record({
      clock_out_at: null,
      clock_out_method: null,
      status: "incomplete",
    });
    const asOf = new Date("2026-01-07T08:00:00.000Z");
    expect(workedMinutes(incomplete, [], asOf)).toBeNull();
  });

  it("returns null for invalid timestamps instead of fabricating a duration", () => {
    const bad = record({ clock_out_at: "2026-01-05T07:00:00.000Z" });
    expect(workedMinutes(bad, [])).toBeNull();
    const invalid = record({ clock_in_at: "not-a-date" });
    expect(workedMinutes(invalid, [])).toBeNull();
  });

  it("does not double-count overlapping breaks", () => {
    const breaks = totalBreakMinutes(
      [
        {
          break_start_at: "2026-01-05T12:00:00.000Z",
          break_end_at: "2026-01-05T13:00:00.000Z",
        },
        {
          break_start_at: "2026-01-05T12:30:00.000Z",
          break_end_at: "2026-01-05T13:30:00.000Z",
        },
      ],
      "2026-01-05T08:00:00.000Z",
      "2026-01-05T17:00:00.000Z",
    );
    expect(breaks).toBe(90);
  });
});

describe("formatDuration", () => {
  it("formats hours/minutes and null", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(60)).toBe("1h");
    expect(formatDuration(450)).toBe("7h 30m");
  });
});

describe("getAttendancePhase (transition states)", () => {
  const today = "2026-01-05";
  it("not_started with no record", () => {
    expect(getAttendancePhase(null, [], today)).toBe("not_started");
  });
  it("in_progress for an open record today", () => {
    const r = record({
      clock_out_at: null,
      clock_out_method: null,
      status: "in_progress",
    });
    expect(getAttendancePhase(r, [], today)).toBe("in_progress");
  });
  it("on_break when a break is active (clock-out invalid in this phase)", () => {
    const r = record({
      clock_out_at: null,
      clock_out_method: null,
      status: "in_progress",
    });
    expect(
      getAttendancePhase(r, [brk("2026-01-05T12:00:00.000Z", null)], today),
    ).toBe("on_break");
  });
  it("completed after clock-out (further clock-in/out invalid)", () => {
    expect(getAttendancePhase(record(), [], today)).toBe("completed");
  });
  it("incomplete for a forgotten clock-out from an earlier work date", () => {
    const r = record({
      work_date: "2026-01-02",
      clock_out_at: null,
      clock_out_method: null,
      status: "in_progress",
    });
    expect(getAttendancePhase(r, [], today)).toBe("incomplete");
  });
  it("incomplete for a record the database already marked incomplete", () => {
    const r = record({
      clock_out_at: null,
      clock_out_method: null,
      status: "incomplete",
    });
    expect(getAttendancePhase(r, [], today)).toBe("incomplete");
  });
});

describe("summarizeRecords / monthBounds", () => {
  it("aggregates monthly totals consistently", () => {
    const rows = [
      {
        ...record(),
        breaks: [brk("2026-01-05T12:00:00.000Z", "2026-01-05T13:00:00.000Z")],
      },
      {
        ...record({
          id: "rec-2",
          work_date: "2026-01-06",
          clock_in_at: "2026-01-06T08:00:00.000Z",
          status: "in_progress",
          clock_out_at: null,
          clock_out_method: null,
        }),
        breaks: [],
      },
    ];
    const s = summarizeRecords(rows, new Date("2026-01-06T09:00:00.000Z"));
    expect(s.daysPresent).toBe(2);
    expect(s.completedDays).toBe(1);
    expect(s.incompleteDays).toBe(1);
    expect(s.totalWorkedMinutes).toBe(480 + 60);
  });

  it("does not add incomplete days to worked totals", () => {
    const rows = [
      {
        ...record({
          clock_out_at: null,
          clock_out_method: null,
          status: "incomplete" as const,
        }),
        breaks: [],
      },
    ];
    const s = summarizeRecords(rows, new Date("2026-01-09T08:00:00.000Z"));
    expect(s.incompleteDays).toBe(1);
    expect(s.totalWorkedMinutes).toBe(0);
  });

  it("computes month bounds including leap February", () => {
    expect(monthBounds(2024, 2)).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
      daysInMonth: 29,
    });
    expect(monthBounds(2026, 1).to).toBe("2026-01-31");
  });
});

describe("unacknowledgedDays", () => {
  it("counts recorded days without an acknowledgement", () => {
    expect(unacknowledgedDays([])).toBe(0);
    expect(
      unacknowledgedDays([
        record({ acknowledged_at: "2026-01-05T18:00:00.000Z" }),
        record(),
        record({ status: "in_progress", clock_out_at: null }),
      ]),
    ).toBe(2);
    expect(
      unacknowledgedDays([
        record({ acknowledged_at: "2026-01-05T18:00:00.000Z" }),
      ]),
    ).toBe(0);
  });

  it("gates printing for employees only, not managers/admins", () => {
    const unacked = [record()];
    const acked = [record({ acknowledged_at: "2026-01-05T18:00:00.000Z" })];
    expect(canPrintDtr(unacked, false)).toBe(false);
    expect(canPrintDtr(unacked, true)).toBe(true);
    expect(canPrintDtr(acked, false)).toBe(true);
    expect(canPrintDtr([], false)).toBe(true);
  });
});

describe("summarizeTodayAttendance", () => {
  it("counts in-progress, on-break, completed, and not-yet-in employees", () => {
    const rows = [
      {
        ...record({
          employee_id: "emp-1",
          status: "in_progress",
          clock_out_at: null,
        }),
        breaks: [brk("2026-01-05T12:00:00.000Z", null)],
      },
      {
        ...record({
          id: "rec-2",
          employee_id: "emp-2",
          status: "in_progress",
          clock_out_at: null,
        }),
        breaks: [],
      },
      {
        ...record({ id: "rec-3", employee_id: "emp-3", status: "completed" }),
        breaks: [],
      },
      {
        ...record({ id: "rec-4", employee_id: "emp-4", status: "corrected" }),
        breaks: [],
      },
    ];
    expect(
      summarizeTodayAttendance(rows, [
        "emp-1",
        "emp-2",
        "emp-3",
        "emp-4",
        "emp-5",
      ]),
    ).toEqual({
      clockedInNow: 2,
      onBreakNow: 1,
      completedToday: 2,
      notInYet: 1,
    });
  });

  it("ignores records from employees outside the active set for notInYet", () => {
    const rows = [
      {
        ...record({ employee_id: "gone", status: "completed" }),
        breaks: [],
      },
    ];
    expect(summarizeTodayAttendance(rows, ["emp-1"])).toEqual({
      clockedInNow: 0,
      onBreakNow: 0,
      completedToday: 1,
      notInYet: 1,
    });
    expect(summarizeTodayAttendance([], [])).toEqual({
      clockedInNow: 0,
      onBreakNow: 0,
      completedToday: 0,
      notInYet: 0,
    });
  });
});

describe("attendanceErrorMessage", () => {
  it("maps duplicate clock-in and active-break errors to safe messages", () => {
    expect(
      attendanceErrorMessage({
        message: "An unfinished attendance record already exists",
      }),
    ).toMatch(/unfinished/);
    expect(
      attendanceErrorMessage({
        message: "Cannot clock out while a break is active",
      }),
    ).toMatch(/end your break/);
    expect(
      attendanceErrorMessage({ message: "some raw internal detail" }),
    ).toBe("The operation could not be completed. Please try again.");
  });
});
