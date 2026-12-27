import { createClient } from "@/lib/supabase/server";
import type {
  AttendanceAdjustmentRow,
  AttendanceBreakRow,
  AttendanceRecordRow,
} from "@/types/database";
import { invalidatePastAttendanceRecordCachesByIds } from "./attendance-records-cache";
import { attendanceErrorMessage } from "./errors";

type ModelResult<T> =
  | { status: "ok"; data: T }
  | { status: "unconfigured" }
  | { status: "error"; message: string };

export async function findEmployeeIdentity(
  employeeId: string,
): Promise<{ name: string; employeeNumber: string | null }> {
  const supabase = await createClient();
  if (!supabase) return { name: "An employee", employeeNumber: null };

  const { data } = await supabase
    .from("employee_directory")
    .select("first_name, last_name, employee_number")
    .eq("id", employeeId)
    .maybeSingle();
  if (!data) return { name: "An employee", employeeNumber: null };

  const name =
    [data.first_name, data.last_name].filter(Boolean).join(" ").trim() ||
    data.employee_number;
  return { name, employeeNumber: data.employee_number };
}

export async function invalidateAttendanceCacheForIds(
  attendanceIds: string[],
): Promise<void> {
  const supabase = await createClient();
  if (!supabase) return;
  await invalidatePastAttendanceRecordCachesByIds(supabase, attendanceIds);
}

export async function executeClockIn(): Promise<
  ModelResult<AttendanceRecordRow | null>
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("clock_in");
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceRecordRow | null,
  };
}

export async function executeClockOut(): Promise<
  ModelResult<AttendanceRecordRow | null>
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("clock_out", {});
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceRecordRow | null,
  };
}

export async function executeUpdateOrganizationWorkHours(input: {
  workdayStartTime: string;
  workdayEndTime: string;
  workHoursEnforced: boolean;
  clockInEarlyMinutes: number;
}): Promise<ModelResult<null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("update_organization_work_hours", {
    p_workday_start_time: input.workdayStartTime,
    p_workday_end_time: input.workdayEndTime,
    p_work_hours_enforced: input.workHoursEnforced,
    p_clock_in_early_minutes: input.clockInEarlyMinutes,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return { status: "ok", data: null };
}

export async function executeStartBreak(
  breakType: string,
): Promise<ModelResult<AttendanceBreakRow | null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("start_break", {
    p_break_type: breakType,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceBreakRow | null,
  };
}

export async function executeEndBreak(): Promise<
  ModelResult<AttendanceBreakRow | null>
> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("end_break");
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceBreakRow | null,
  };
}

export async function executeRequestAttendanceAdjustment(input: {
  attendanceId: string;
  requestedClockIn: string | null;
  requestedClockOut: string | null;
  reason: string;
}): Promise<ModelResult<AttendanceAdjustmentRow | null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("request_attendance_adjustment", {
    p_attendance_id: input.attendanceId,
    p_requested_clock_in: input.requestedClockIn,
    p_requested_clock_out: input.requestedClockOut,
    p_reason: input.reason,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceAdjustmentRow | null,
  };
}

export async function executeAcknowledgeAttendance(
  attendanceId: string,
): Promise<ModelResult<null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { error } = await supabase.rpc("acknowledge_attendance", {
    p_attendance_id: attendanceId,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return { status: "ok", data: null };
}

export async function executeApproveAdjustment(input: {
  adjustmentId: string;
  reviewerComments: string | null;
}): Promise<ModelResult<AttendanceAdjustmentRow | null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("approve_attendance_adjustment", {
    p_adjustment_id: input.adjustmentId,
    p_reviewer_comments: input.reviewerComments,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceAdjustmentRow | null,
  };
}

export async function executeRejectAdjustment(input: {
  adjustmentId: string;
  reviewerComments: string | null;
}): Promise<ModelResult<AttendanceAdjustmentRow | null>> {
  const supabase = await createClient();
  if (!supabase) return { status: "unconfigured" };

  const { data, error } = await supabase.rpc("reject_attendance_adjustment", {
    p_adjustment_id: input.adjustmentId,
    p_reviewer_comments: input.reviewerComments,
  });
  if (error) return { status: "error", message: attendanceErrorMessage(error) };
  return {
    status: "ok",
    data: data as unknown as AttendanceAdjustmentRow | null,
  };
}
