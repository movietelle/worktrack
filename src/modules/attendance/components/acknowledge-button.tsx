"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  type AttendanceActionState,
  acknowledgeAttendanceAction,
} from "@/modules/attendance/actions";

const initialState: AttendanceActionState = {};

export function AcknowledgeButton({ attendanceId }: { attendanceId: string }) {
  const [state, action, pending] = useActionState(
    acknowledgeAttendanceAction,
    initialState,
  );

  return (
    <div className="flex flex-col gap-1.5">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <form action={action}>
        <input type="hidden" name="attendance_id" value={attendanceId} />
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {pending ? "Acknowledging…" : "Acknowledge"}
        </Button>
      </form>
    </div>
  );
}
