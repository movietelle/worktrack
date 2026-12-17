import type { AttendanceBreakRow, AttendanceRecordRow } from "./types";

type AttendancePhase =
  "not_started" | "in_progress" | "on_break" | "completed" | "incomplete";

interface BreakLike {
  break_start_at: string;
  break_end_at: string | null;
}

const MINUTE_MS = 60_000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toTime(value: string | Date): number {
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return t;
}

export function totalBreakMinutes(
  breaks: BreakLike[],
  windowStart: string | Date,
  windowEnd?: string | Date | null,
  asOf: Date = new Date(),
): number {
  const start = toTime(windowStart);
  const end = windowEnd ? toTime(windowEnd) : asOf.getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;

  const intervals: Array<[number, number]> = [];
  for (const b of breaks) {
    const bs = toTime(b.break_start_at);
    const be = b.break_end_at ? toTime(b.break_end_at) : end;
    if (Number.isNaN(bs) || Number.isNaN(be)) continue;
    const clippedStart = Math.max(bs, start);
    const clippedEnd = Math.min(be, end);
    if (clippedEnd > clippedStart) intervals.push([clippedStart, clippedEnd]);
  }
  intervals.sort((a, b2) => a[0] - b2[0]);

  let totalMs = 0;
  let current: [number, number] | null = null;
  for (const interval of intervals) {
    if (!current) {
      current = [...interval];
    } else if (interval[0] <= current[1]) {
      current[1] = Math.max(current[1], interval[1]);
    } else {
      totalMs += current[1] - current[0];
      current = [...interval];
    }
  }
  if (current) totalMs += current[1] - current[0];
  return Math.floor(totalMs / MINUTE_MS);
}

export function workedMinutes(
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at" | "status">,
  breaks: BreakLike[],
  asOf: Date = new Date(),
): number | null {
  return workedWithBreaks(
    record,
    totalBreakMinutes(breaks, record.clock_in_at, record.clock_out_at, asOf),
    asOf,
  );
}

export function workedAndBreakMinutes(
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at" | "status">,
  breaks: BreakLike[],
  asOf: Date = new Date(),
): { worked: number | null; breaks: number } {
  const breaksTotal = totalBreakMinutes(
    breaks,
    record.clock_in_at,
    record.clock_out_at,
    asOf,
  );
  return {
    worked: workedWithBreaks(record, breaksTotal, asOf),
    breaks: breaksTotal,
  };
}

function workedWithBreaks(
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at" | "status">,
  breaksTotal: number,
  asOf: Date,
): number | null {
  // An incomplete day was closed without a clock-out, so its worked time is
  // unknown until a correction supplies one — never accrue it against now.
  if (record.status === "incomplete") return null;
  const start = toTime(record.clock_in_at);
  if (Number.isNaN(start)) return null;
  const end = record.clock_out_at
    ? toTime(record.clock_out_at)
    : asOf.getTime();
  if (Number.isNaN(end) || end < start) return null;
  const net = Math.floor((end - start) / MINUTE_MS) - breaksTotal;
  return net >= 0 ? net : null;
}

export function attendanceStatusLabel(status: string): string {
  switch (status) {
    case "in_progress":
      return "In progress";
    case "completed":
      return "Completed";
    case "incomplete":
      return "Incomplete";
    case "corrected":
      return "Corrected";
    default:
      return status;
  }
}

export function formatDuration(minutes: number | null): string {
  if (minutes === null || Number.isNaN(minutes) || minutes < 0) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}m`;
}

function hasActiveBreak(breaks: BreakLike[]): boolean {
  return breaks.some((b) => b.break_end_at === null);
}

export function getAttendancePhase(
  record: AttendanceRecordRow | null,
  breaks: BreakLike[],
  todayWorkDate?: string,
): AttendancePhase {
  if (!record) return "not_started";
  if (hasActiveBreak(breaks)) return "on_break";
  if (record.clock_out_at) return "completed";
  if (record.status === "incomplete") return "incomplete";
  if (todayWorkDate && record.work_date < todayWorkDate) return "incomplete";
  return "in_progress";
}

export interface AttendanceSummary {
  daysPresent: number;
  completedDays: number;
  incompleteDays: number;
  correctedDays: number;
  totalWorkedMinutes: number;
  totalBreakMinutesAll: number;
}

export function summarizeRecords(
  records: Array<AttendanceRecordRow & { breaks: AttendanceBreakRow[] }>,
  asOf: Date = new Date(),
): AttendanceSummary {
  let worked = 0;
  let breaks = 0;
  let completed = 0;
  let incomplete = 0;
  let corrected = 0;
  for (const r of records) {
    const { worked: w, breaks: b } = workedAndBreakMinutes(r, r.breaks, asOf);
    if (w !== null) worked += w;
    breaks += b;
    if (r.status === "completed") completed += 1;
    else if (
      r.status === "incomplete" ||
      (r.status === "in_progress" && !r.clock_out_at)
    )
      incomplete += 1;
    else if (r.status === "corrected") corrected += 1;
  }
  return {
    daysPresent: records.length,
    completedDays: completed,
    incompleteDays: incomplete,
    correctedDays: corrected,
    totalWorkedMinutes: worked,
    totalBreakMinutesAll: breaks,
  };
}

export function unacknowledgedDays(
  records: Array<Pick<AttendanceRecordRow, "acknowledged_at">>,
): number {
  return records.filter((r) => !r.acknowledged_at).length;
}

export interface TodayAttendanceSnapshot {
  clockedInNow: number;
  onBreakNow: number;
  completedToday: number;
  notInYet: number;
}

/** Org-wide snapshot for one workday, used by the management dashboard. */
export function summarizeTodayAttendance(
  records: Array<
    Pick<AttendanceRecordRow, "employee_id" | "status"> & {
      breaks: AttendanceBreakRow[];
    }
  >,
  activeEmployeeIds: Iterable<string>,
): TodayAttendanceSnapshot {
  const active = new Set(activeEmployeeIds);
  const presentActive = new Set<string>();
  let clockedInNow = 0;
  let onBreakNow = 0;
  let completedToday = 0;
  for (const r of records) {
    if (active.has(r.employee_id)) presentActive.add(r.employee_id);
    if (r.status === "in_progress") {
      clockedInNow += 1;
      if (hasActiveBreak(r.breaks)) onBreakNow += 1;
    } else if (r.status === "completed" || r.status === "corrected") {
      completedToday += 1;
    }
  }
  return {
    clockedInNow,
    onBreakNow,
    completedToday,
    notInYet: Math.max(0, active.size - presentActive.size),
  };
}

export function canPrintDtr(
  records: Array<Pick<AttendanceRecordRow, "acknowledged_at">>,
  isManagementViewer: boolean,
): boolean {
  return isManagementViewer || unacknowledgedDays(records) === 0;
}

export function monthBounds(
  year: number,
  month: number,
): { from: string; to: string; daysInMonth: number } {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(daysInMonth)}`,
    daysInMonth,
  };
}
