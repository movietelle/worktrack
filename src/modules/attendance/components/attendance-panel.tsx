"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  type AttendanceActionState,
  clockInAction,
  clockOutAction,
  endBreakAction,
  startBreakAction,
} from "@/modules/attendance/actions";
import {
  formatDuration,
  getAttendancePhase,
  workedAndBreakMinutes,
} from "@/modules/attendance/calculations";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";

const initialState: AttendanceActionState = {};

const phaseLabels: Record<string, string> = {
  not_started: "Not clocked in",
  in_progress: "Clocked in",
  on_break: "On break",
  completed: "Completed",
  incomplete: "Incomplete (no clock-out)",
};

export function AttendancePanel({
  record,
  timezone,
  todayWorkDate,
  asOf,
}: {
  record: AttendanceWithBreaks | null;
  timezone: string;
  todayWorkDate: string;
  /** Server-computed request time (ISO string). Passed in so this Client
   * Component never reads the clock itself during SSR/prerender. */
  asOf: string;
}) {
  const asOfDate = new Date(asOf);
  const [inState, inAction, inPending] = useActionState(
    clockInAction,
    initialState,
  );
  const [outState, outAction, outPending] = useActionState(
    clockOutAction,
    initialState,
  );
  const [breakStartState, breakStartAction, breakStartPending] = useActionState(
    startBreakAction,
    initialState,
  );
  const [breakEndState, breakEndAction, breakEndPending] = useActionState(
    endBreakAction,
    initialState,
  );

  const phase = getAttendancePhase(record, record?.breaks ?? [], todayWorkDate);
  const breaks = record?.breaks ?? [];
  const { worked, breaks: breakTotal } = record
    ? workedAndBreakMinutes(record, breaks, asOfDate)
    : { worked: null, breaks: 0 };

  const error =
    inState.error ??
    outState.error ??
    breakStartState.error ??
    breakEndState.error;
  const success =
    inState.success ??
    outState.success ??
    breakStartState.success ??
    breakEndState.success;

  const rows: Array<[string, string]> = record
    ? [
        ["Work date", formatDate(`${record.work_date}T12:00:00Z`, timezone)],
        ["Clock in", formatDateTimeInTimezone(record.clock_in_at, timezone)],
        [
          "Clock out",
          record.clock_out_at
            ? formatDateTimeInTimezone(record.clock_out_at, timezone)
            : "—",
        ],
        ["Break duration", formatDuration(breakTotal)],
        ["Worked", formatDuration(worked)],
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge>{phaseLabels[phase]}</Badge>
        {record?.status === "corrected" ? (
          <Badge className="border-accent bg-accent-wash text-accent-deep">
            Corrected
          </Badge>
        ) : null}
      </div>

      {record ? (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted">{label}</dt>
              <dd className="mt-0.5 font-medium text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-ink-2">
          You have not clocked in for today ({todayWorkDate}, {timezone}).
        </p>
      )}

      {/* Only the actions valid for the current phase are shown — the rest
          would just sit disabled (and unexplained) otherwise. */}
      {phase === "not_started" ? (
        <div className="flex flex-wrap gap-2">
          <form action={inAction}>
            <Button type="submit" disabled={inPending}>
              {inPending ? "Clocking in…" : "Clock in"}
            </Button>
          </form>
        </div>
      ) : null}
      {phase === "in_progress" ? (
        <div className="flex flex-wrap gap-2">
          <form action={outAction}>
            <Button type="submit" variant="secondary" disabled={outPending}>
              {outPending ? "Clocking out…" : "Clock out"}
            </Button>
          </form>
          <form action={breakStartAction} className="flex items-center gap-2">
            <label htmlFor="break-type" className="sr-only">
              Break type
            </label>
            <select
              id="break-type"
              name="break_type"
              defaultValue="break"
              className="h-10 rounded-input border border-muted bg-paper px-2 text-sm"
            >
              <option value="break">Break</option>
              <option value="lunch">Lunch</option>
              <option value="personal">Personal</option>
            </select>
            <Button
              type="submit"
              variant="secondary"
              disabled={breakStartPending}
            >
              {breakStartPending ? "Starting…" : "Start break"}
            </Button>
          </form>
        </div>
      ) : null}
      {phase === "on_break" ? (
        <div className="flex flex-wrap gap-2">
          <form action={breakEndAction}>
            <Button type="submit" disabled={breakEndPending}>
              {breakEndPending ? "Ending…" : "End break"}
            </Button>
          </form>
        </div>
      ) : null}

      {breaks.length > 0 ? (
        <div>
          <h3 className="text-xs font-medium text-muted">Breaks today</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-ink-2">
            {breaks.map((b) => (
              <li key={b.id} className="flex flex-wrap gap-2">
                <span className="capitalize">{b.break_type}</span>
                <span>
                  {formatDateTimeInTimezone(b.break_start_at, timezone, {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {" → "}
                  {b.break_end_at
                    ? formatDateTimeInTimezone(b.break_end_at, timezone, {
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "active"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {phase === "on_break" ? (
        <p className="text-xs text-muted">
          Clock-out is unavailable while a break is active. End the break first.
        </p>
      ) : null}
    </div>
  );
}
