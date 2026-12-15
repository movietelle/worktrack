import type { AttendanceBreakRow, AttendanceRecordRow } from "./types";

export type AttendancePhase =
  "not_started" | "in_progress" | "on_break" | "completed" | "incomplete";

export interface BreakLike {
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

/** Whole minutes between two instants; null when either is invalid or end < start. */
export function durationMinutes(
  start: string | Date,
  end: string | Date,
): number | null {
  const s = toTime(start);
  const e = toTime(end);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.floor((e - s) / MINUTE_MS);
}

/**
 * Total break minutes within [windowStart, windowEnd], merging overlapping
 * intervals so inconsistent data cannot double-count. Open breaks run to
 * windowEnd (defaults to `asOf`).
 */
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

/**
 * Worked duration: (clock_out or asOf) − clock_in − total breaks.
 * Returns null for invalid/inconsistent timestamps (e.g. out before in)
 * so callers can display "—" instead of a fabricated number.
 */
export function workedMinutes(
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at">,
  breaks: BreakLike[],
  asOf: Date = new Date(),
): number | null {
  return workedWithBreaks(
    record,
    totalBreakMinutes(breaks, record.clock_in_at, record.clock_out_at, asOf),
    asOf,
  );
}

/**
 * Worked minutes and total break minutes computed together, so tables and
 * summaries that need both don't merge the break intervals twice per row.
 */
export function workedAndBreakMinutes(
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at">,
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
  record: Pick<AttendanceRecordRow, "clock_in_at" | "clock_out_at">,
  breaksTotal: number,
  asOf: Date,
): number | null {
  const start = toTime(record.clock_in_at);
  if (Number.isNaN(start)) return null;
  const end = record.clock_out_at
    ? toTime(record.clock_out_at)
    : asOf.getTime();
  if (Number.isNaN(end) || end < start) return null;
  const net = Math.floor((end - start) / MINUTE_MS) - breaksTotal;
  return net >= 0 ? net : null;
}

/** "7h 30m" / "45m" / "—" for null. */
/** Display label for an attendance status (replaces raw enum text). */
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

export function hasActiveBreak(breaks: BreakLike[]): boolean {
  return breaks.some((b) => b.break_end_at === null);
}

/**
 * Authoritative UI phase derived from server-fetched state.
 * A still-open record from an earlier work date is reported as incomplete
 * (forgotten clock-out) rather than in progress.
 */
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

/** Monthly totals over fetched records. Invalid records contribute 0 worked minutes. */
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

/**
 * Recorded days not yet acknowledged by a manager/admin. A monthly DTR
 * may be printed only when this is 0 (days without records don't count —
 * they are not entries and can never be acknowledged).
 */
export function unacknowledgedDays(
  records: Array<Pick<AttendanceRecordRow, "acknowledged_at">>,
): number {
  return records.filter((r) => !r.acknowledged_at).length;
}

/**
 * Printing is gated only for employees viewing their own DTR: managers and
 * admins may print any visible DTR regardless of acknowledgement status.
 */
export function canPrintDtr(
  records: Array<Pick<AttendanceRecordRow, "acknowledged_at">>,
  isManagementViewer: boolean,
): boolean {
  return isManagementViewer || unacknowledgedDays(records) === 0;
}

/** First/last calendar dates (YYYY-MM-DD) for a month. */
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

export function activeBreak(
  breaks: AttendanceBreakRow[],
): AttendanceBreakRow | null {
  return breaks.find((b) => b.break_end_at === null) ?? null;
}
