"use server";

import { revalidatePath } from "next/cache";
import { zonedWallTimeToInstant } from "@/lib/dates/timezone";
import { canAccessManagement } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { attendanceErrorMessage } from "./errors";
import { getOrganizationTimezone } from "./queries";
import {
  acknowledgeAttendanceSchema,
  correctionRequestSchema,
  reviewAdjustmentSchema,
} from "./validations/attendance";

export interface AttendanceActionState {
  error?: string;
  success?: string;
}

async function requireActiveActor() {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  return current.profile;
}

function revalidateAttendance() {
  revalidatePath("/attendance");
  revalidatePath("/attendance/history");
  revalidatePath("/attendance/dtr");
  revalidatePath("/attendance/adjustments");
}

export async function clockInAction(
  _prev: AttendanceActionState,
  _formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  void _formData;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("clock_in");
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Clocked in." };
}

export async function clockOutAction(
  _prev: AttendanceActionState,
  _formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  void _formData;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("clock_out", {});
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Clocked out." };
}

const breakTypeSchema = ["break", "lunch", "personal"] as const;

export async function startBreakAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const rawType = formData.get("break_type");
  const breakType = (breakTypeSchema as readonly string[]).includes(
    String(rawType),
  )
    ? (rawType as string)
    : "break";
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("start_break", {
    p_break_type: breakType,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Break started." };
}

export async function endBreakAction(
  _prev: AttendanceActionState,
  _formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  void _formData;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("end_break");
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Break ended." };
}

export async function requestAdjustmentAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };

  const parsed = correctionRequestSchema.safeParse({
    attendance_id: formData.get("attendance_id"),
    clock_in_date: formData.get("clock_in_date") ?? "",
    clock_in_time: formData.get("clock_in_time") ?? "",
    clock_out_date: formData.get("clock_out_date") ?? "",
    clock_out_time: formData.get("clock_out_time") ?? "",
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid correction request.",
    };
  }
  const v = parsed.data;

  const timezone = await getOrganizationTimezone();
  const requestedIn =
    v.clock_in_date && v.clock_in_time
      ? zonedWallTimeToInstant(v.clock_in_date, v.clock_in_time, timezone)
      : null;
  const requestedOut =
    v.clock_out_date && v.clock_out_time
      ? zonedWallTimeToInstant(v.clock_out_date, v.clock_out_time, timezone)
      : null;
  if (
    (v.clock_in_date && !requestedIn) ||
    (v.clock_out_date && !requestedOut)
  ) {
    return {
      error:
        "The entered date/time could not be understood in the organization timezone.",
    };
  }
  if (requestedIn && requestedOut && requestedOut < requestedIn) {
    return { error: "Corrected clock-out is before corrected clock-in." };
  }

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("request_attendance_adjustment", {
    p_attendance_id: v.attendance_id,
    p_requested_clock_in: requestedIn?.toISOString() ?? null,
    p_requested_clock_out: requestedOut?.toISOString() ?? null,
    p_reason: v.reason,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Correction request submitted for review." };
}

/** Acknowledge a completed day's reported hours (managers/admins, not own records). */
export async function acknowledgeAttendanceAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  if (!canAccessManagement(actor))
    return { error: "Only managers and administrators can acknowledge hours." };

  const parsed = acknowledgeAttendanceSchema.safeParse({
    attendance_id: formData.get("attendance_id"),
  });
  if (!parsed.success) return { error: "Invalid attendance record." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("acknowledge_attendance", {
    p_attendance_id: parsed.data.attendance_id,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Hours acknowledged." };
}

export async function approveAdjustmentAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const parsed = reviewAdjustmentSchema.safeParse({
    adjustment_id: formData.get("adjustment_id"),
    reviewer_comments: formData.get("reviewer_comments") ?? "",
  });
  if (!parsed.success) return { error: "Invalid correction request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("approve_attendance_adjustment", {
    p_adjustment_id: parsed.data.adjustment_id,
    p_reviewer_comments: parsed.data.reviewer_comments?.trim()
      ? parsed.data.reviewer_comments.trim()
      : null,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Correction approved and applied." };
}

export async function rejectAdjustmentAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor)
    return { error: "Your session is not active. Please sign in again." };
  const parsed = reviewAdjustmentSchema.safeParse({
    adjustment_id: formData.get("adjustment_id"),
    reviewer_comments: formData.get("reviewer_comments") ?? "",
  });
  if (!parsed.success) return { error: "Invalid correction request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { error } = await supabase.rpc("reject_attendance_adjustment", {
    p_adjustment_id: parsed.data.adjustment_id,
    p_reviewer_comments: parsed.data.reviewer_comments?.trim()
      ? parsed.data.reviewer_comments.trim()
      : null,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Correction rejected. The record was not changed." };
}
