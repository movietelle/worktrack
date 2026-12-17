"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  clockInTooEarlyMessage,
  earlyClockOutConfirm,
  isClockInAllowed,
  isClockOutBeforeWorkEnd,
  type OrganizationWorkHours,
} from "@/lib/dates/work-hours";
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
  workHours,
}: {
  record: AttendanceWithBreaks | null;
  timezone: string;
  todayWorkDate: string;
  asOf: string;
  workHours: OrganizationWorkHours | null;
}) {
  const asOfDate = new Date(asOf);
  const hours: OrganizationWorkHours | null = workHours
    ? { ...workHours, timezone: workHours.timezone || timezone }
    : null;
  const clockInAllowed = hours ? isClockInAllowed(asOfDate, hours) : true;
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
  const warning = outState.warning;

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
      {warning ? <Alert tone="info">{warning}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}
      {hours?.enforced ? (
        <p className="text-xs text-muted">
          Workday {hours.startTime.slice(0, 5)}–{hours.endTime.slice(0, 5)} (
          {timezone}). Clock-in opens {hours.earlyMinutes} minutes before start.
        </p>
      ) : null}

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

      {phase === "not_started" ? (
        <div className="flex flex-col gap-2">
          {!clockInAllowed && hours ? (
            <Alert tone="info">{clockInTooEarlyMessage(hours)}</Alert>
          ) : null}
          <form action={inAction} className="w-full sm:w-auto">
            <Button
              type="submit"
              disabled={inPending || !clockInAllowed}
              className="w-full sm:w-auto"
            >
              {inPending ? "Clocking in…" : "Clock in"}
            </Button>
          </form>
        </div>
      ) : null}
      {phase === "in_progress" ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <form
            action={outAction}
            className="w-full sm:w-auto"
            onSubmit={(event) => {
              if (
                hours &&
                isClockOutBeforeWorkEnd(asOfDate, hours) &&
                !window.confirm(earlyClockOutConfirm(hours))
              ) {
                event.preventDefault();
              }
            }}
          >
            <Button
              type="submit"
              variant="secondary"
              disabled={outPending}
              className="w-full sm:w-auto"
            >
              {outPending ? "Clocking out…" : "Clock out"}
            </Button>
          </form>
          <form
            action={breakStartAction}
            className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center"
          >
            <label htmlFor="break-type" className="sr-only">
              Break type
            </label>
            <select
              id="break-type"
              name="break_type"
              defaultValue="break"
              className="h-10 w-full rounded-input border border-muted bg-paper px-2 text-sm sm:w-auto"
            >
              <option value="break">Break</option>
              <option value="lunch">Lunch</option>
              <option value="personal">Personal</option>
            </select>
            <Button
              type="submit"
              variant="secondary"
              disabled={breakStartPending}
              className="w-full sm:w-auto"
            >
              {breakStartPending ? "Starting…" : "Start break"}
            </Button>
          </form>
        </div>
      ) : null}
      {phase === "on_break" ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <form action={breakEndAction} className="w-full sm:w-auto">
            <Button
              type="submit"
              disabled={breakEndPending}
              className="w-full sm:w-auto"
            >
              {breakEndPending ? "Ending…" : "End break"}
            </Button>
          </form>
        </div>
      ) : null}
      {phase === "incomplete" && record ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-2">
            No clock-out was recorded for{" "}
            {formatDate(`${record.work_date}T12:00:00Z`, timezone)}. Clocking in
            for today will mark that day as incomplete — you can still request a
            correction for it afterwards.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {record.work_date < todayWorkDate ? (
              <form action={inAction} className="w-full sm:w-auto">
                <Button
                  type="submit"
                  disabled={inPending}
                  className="w-full sm:w-auto"
                >
                  {inPending ? "Clocking in…" : "Clock in for today"}
                </Button>
              </form>
            ) : null}
            <Link
              href={`/attendance/adjustments?attendance=${record.id}`}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-input border border-rule-2 bg-paper px-4 text-sm font-medium whitespace-nowrap text-ink transition-colors duration-[var(--dur-micro)] hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
            >
              Request correction
            </Link>
          </div>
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
