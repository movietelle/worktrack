"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { pgTimeToInputValue } from "@/lib/dates/work-hours";
import {
  type AttendanceActionState,
  updateOrganizationWorkHoursAction,
} from "@/modules/attendance/actions";

const initialState: AttendanceActionState = {};

export function WorkHoursForm({
  initial,
}: {
  initial: {
    workday_start_time: string;
    workday_end_time: string;
    work_hours_enforced: boolean;
    clock_in_early_minutes: number;
  };
}) {
  const [state, action, pending] = useActionState(
    updateOrganizationWorkHoursAction,
    initialState,
  );

  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}

      <div className="flex items-center gap-2">
        <input
          id="work_hours_enforced"
          name="work_hours_enforced"
          type="checkbox"
          defaultChecked={initial.work_hours_enforced}
          className="h-4 w-4 rounded border-muted"
        />
        <label htmlFor="work_hours_enforced" className="text-sm text-ink">
          Enforce work hours for clock-in and early clock-out warnings
        </label>
      </div>

      <div>
        <Label htmlFor="workday_start_time">Workday starts</Label>
        <Input
          id="workday_start_time"
          name="workday_start_time"
          type="time"
          defaultValue={pgTimeToInputValue(initial.workday_start_time)}
          required
        />
      </div>

      <div>
        <Label htmlFor="workday_end_time">Workday ends</Label>
        <Input
          id="workday_end_time"
          name="workday_end_time"
          type="time"
          defaultValue={pgTimeToInputValue(initial.workday_end_time)}
          required
        />
      </div>

      <div>
        <Label htmlFor="clock_in_early_minutes">Early clock-in (minutes)</Label>
        <Input
          id="clock_in_early_minutes"
          name="clock_in_early_minutes"
          type="number"
          min={0}
          max={120}
          defaultValue={initial.clock_in_early_minutes}
          required
        />
        <p className="mt-1 text-xs text-muted">
          Employees may clock in this many minutes before the start time.
        </p>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save work hours"}
      </Button>
    </form>
  );
}
