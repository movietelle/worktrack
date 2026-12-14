"use client";

import { useActionState } from "react";
import {
  requestAdjustmentAction,
  type AttendanceActionState,
} from "@/modules/attendance/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import type { AttendanceRecordRow } from "@/modules/attendance/types";

const initialState: AttendanceActionState = {};

export function CorrectionRequestForm({ records }: { records: AttendanceRecordRow[] }) {
  const [state, formAction, pending] = useActionState(requestAdjustmentAction, initialState);
  if (records.length === 0) return null;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

      <div>
        <Label htmlFor="adj-record" required>Attendance record</Label>
        <Select id="adj-record" name="attendance_id" required defaultValue="">
          <option value="" disabled>Select a day</option>
          {records.map((r) => (
            <option key={r.id} value={r.id}>
              {r.work_date} — in {r.clock_in_at.slice(11, 16)} UTC
              {r.clock_out_at ? `, out ${r.clock_out_at.slice(11, 16)} UTC` : ", no clock-out"}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="adj-in-date">Corrected clock-in date</Label>
          <Input id="adj-in-date" name="clock_in_date" type="date" />
        </div>
        <div>
          <Label htmlFor="adj-in-time">Corrected clock-in time</Label>
          <Input id="adj-in-time" name="clock_in_time" type="time" />
        </div>
        <div>
          <Label htmlFor="adj-out-date">Corrected clock-out date</Label>
          <Input id="adj-out-date" name="clock_out_date" type="date" />
        </div>
        <div>
          <Label htmlFor="adj-out-time">Corrected clock-out time</Label>
          <Input id="adj-out-time" name="clock_out_time" type="time" />
        </div>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Times are interpreted in the organization timezone. Leave a pair blank to keep the current value.
      </p>

      <div>
        <Label htmlFor="adj-reason" required>Reason</Label>
        <Input id="adj-reason" name="reason" required minLength={3} maxLength={500} placeholder="e.g. Forgot to clock in after field work" />
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Request correction"}
        </Button>
      </div>
    </form>
  );
}
