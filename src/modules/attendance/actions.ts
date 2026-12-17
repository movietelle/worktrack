"use server";

import { revalidatePath } from "next/cache";
import { zonedWallTimeToInstant } from "@/lib/dates/timezone";
import {
  earlyClockOutNotice,
  isClockOutBeforeWorkEnd,
  type OrganizationWorkHours,
} from "@/lib/dates/work-hours";
import { canAccessManagement } from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { isSlackConfigured } from "@/modules/slack/config";
import { scheduleSlackNotification } from "@/modules/slack/schedule";
import type {
  AttendanceAdjustmentRow,
  AttendanceBreakRow,
  AttendanceRecordRow,
} from "@/types/database";
import {
  invalidatePastAttendanceRecordCache,
  invalidatePastAttendanceRecordCachesByIds,
} from "./attendance-records-cache";
import { attendanceErrorMessage } from "./errors";
import { invalidateOrganizationSettingsCache } from "./organization-settings-cache";
import { getOrganizationSettings, getOrganizationTimezone } from "./queries";
import {
  acknowledgeAttendanceSchema,
  correctionRequestSchema,
  reviewAdjustmentSchema,
} from "./validations/attendance";
import {
  organizationWorkHoursSchema,
  pgTimeFromInput,
} from "./validations/work-hours";

export interface AttendanceActionState {
  error?: string;
  success?: string;
  warning?: string;
}

async function loadWorkHours(): Promise<OrganizationWorkHours | null> {
  const settings = await getOrganizationSettings();
  if (!settings) return null;
  return {
    enforced: settings.work_hours_enforced,
    timezone: settings.timezone,
    startTime: settings.workday_start_time,
    endTime: settings.workday_end_time,
    earlyMinutes: settings.clock_in_early_minutes,
  };
}

async function requireActiveActor() {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  return current.profile;
}

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

function profileDisplayName(profile: {
  first_name: string;
  last_name: string;
  employee_number: string;
}): string {
  return (
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.employee_number
  );
}

async function loadEmployeeIdentity(
  supabase: SupabaseClient,
  employeeId: string,
): Promise<{ name: string; employeeNumber: string | null }> {
  const { data } = await supabase
    .from("employee_directory")
    .select("first_name, last_name, employee_number")
    .eq("id", employeeId)
    .maybeSingle();
  if (!data) return { name: "An employee", employeeNumber: null };
  return {
    name: profileDisplayName(data),
    employeeNumber: data.employee_number,
  };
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

  const { data, error } = await supabase.rpc("clock_in");
  if (error) return { error: attendanceErrorMessage(error) };
  const record = data as unknown as AttendanceRecordRow | null;
  if (record && isSlackConfigured()) {
    scheduleSlackNotification({
      kind: "clock_in",
      employeeName: profileDisplayName(actor),
      employeeNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: record.clock_in_at,
      workDate: record.work_date,
    });
  }
  if (record) {
    await invalidatePastAttendanceRecordCache(
      record.employee_id,
      record.work_date,
    );
  }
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

  const { data, error } = await supabase.rpc("clock_out", {});
  if (error) return { error: attendanceErrorMessage(error) };
  const record = data as unknown as AttendanceRecordRow | null;
  if (record && isSlackConfigured()) {
    scheduleSlackNotification({
      kind: "clock_out",
      employeeName: profileDisplayName(actor),
      employeeNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: record.clock_out_at ?? record.updated_at,
      workDate: record.work_date,
      clockInAt: record.clock_in_at,
    });
  }
  if (record) {
    await invalidatePastAttendanceRecordCache(
      record.employee_id,
      record.work_date,
    );
  }
  revalidateAttendance();
  const workHours = await loadWorkHours();
  if (
    workHours &&
    record?.clock_out_at &&
    isClockOutBeforeWorkEnd(new Date(record.clock_out_at), workHours)
  ) {
    return {
      success: "Clocked out.",
      warning: earlyClockOutNotice(workHours),
    };
  }
  return { success: "Clocked out." };
}

export async function updateOrganizationWorkHoursAction(
  _prev: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  void _prev;
  const actor = await requireActiveActor();
  if (!actor) {
    return { error: "Your session is not active. Please sign in again." };
  }
  if (!canAccessManagement(actor)) {
    return { error: "You are not permitted to perform this action." };
  }
  const parsed = organizationWorkHoursSchema.safeParse({
    workday_start_time: formData.get("workday_start_time"),
    workday_end_time: formData.get("workday_end_time"),
    work_hours_enforced: formData.get("work_hours_enforced") === "on",
    clock_in_early_minutes: formData.get("clock_in_early_minutes"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid work hours settings.",
    };
  }
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("update_organization_work_hours", {
    p_workday_start_time: pgTimeFromInput(parsed.data.workday_start_time),
    p_workday_end_time: pgTimeFromInput(parsed.data.workday_end_time),
    p_work_hours_enforced: parsed.data.work_hours_enforced,
    p_clock_in_early_minutes: parsed.data.clock_in_early_minutes,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  await invalidateOrganizationSettingsCache();
  revalidateAttendance();
  revalidatePath("/attendance/work-hours");
  return { success: "Work hours saved." };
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

  const { data, error } = await supabase.rpc("start_break", {
    p_break_type: breakType,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  const record = data as unknown as AttendanceBreakRow | null;
  if (record && isSlackConfigured()) {
    scheduleSlackNotification({
      kind: "break_start",
      employeeName: profileDisplayName(actor),
      employeeNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: record.break_start_at,
      breakType: record.break_type,
    });
  }
  if (record) {
    await invalidatePastAttendanceRecordCachesByIds(supabase, [
      record.attendance_id,
    ]);
  }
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

  const { data, error } = await supabase.rpc("end_break");
  if (error) return { error: attendanceErrorMessage(error) };
  const record = data as unknown as AttendanceBreakRow | null;
  if (record?.break_end_at && isSlackConfigured()) {
    scheduleSlackNotification({
      kind: "break_end",
      employeeName: profileDisplayName(actor),
      employeeNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: record.break_end_at,
      breakType: record.break_type,
      breakStartedAt: record.break_start_at,
    });
  }
  if (record) {
    await invalidatePastAttendanceRecordCachesByIds(supabase, [
      record.attendance_id,
    ]);
  }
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

  const { data, error } = await supabase.rpc("request_attendance_adjustment", {
    p_attendance_id: v.attendance_id,
    p_requested_clock_in: requestedIn?.toISOString() ?? null,
    p_requested_clock_out: requestedOut?.toISOString() ?? null,
    p_reason: v.reason,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  const adjustment = data as unknown as AttendanceAdjustmentRow | null;
  if (adjustment && isSlackConfigured()) {
    scheduleSlackNotification({
      kind: "adjustment_requested",
      employeeName: profileDisplayName(actor),
      employeeNumber: actor.employee_number,
      timezone,
      at: adjustment.created_at,
      reason: adjustment.reason,
      requestedClockIn: adjustment.requested_clock_in,
      requestedClockOut: adjustment.requested_clock_out,
      originalClockIn: adjustment.original_clock_in,
      originalClockOut: adjustment.original_clock_out,
    });
  }
  await invalidatePastAttendanceRecordCachesByIds(supabase, [v.attendance_id]);
  revalidateAttendance();
  return { success: "Correction request submitted for review." };
}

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
  await invalidatePastAttendanceRecordCachesByIds(supabase, [
    parsed.data.attendance_id,
  ]);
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
  if (!canAccessManagement(actor))
    return {
      error: "Only managers and administrators can review corrections.",
    };
  const parsed = reviewAdjustmentSchema.safeParse({
    adjustment_id: formData.get("adjustment_id"),
    reviewer_comments: formData.get("reviewer_comments") ?? "",
  });
  if (!parsed.success) return { error: "Invalid correction request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { data, error } = await supabase.rpc("approve_attendance_adjustment", {
    p_adjustment_id: parsed.data.adjustment_id,
    p_reviewer_comments: parsed.data.reviewer_comments?.trim()
      ? parsed.data.reviewer_comments.trim()
      : null,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  const adjustment = data as unknown as AttendanceAdjustmentRow | null;
  if (adjustment && isSlackConfigured()) {
    const subject = await loadEmployeeIdentity(
      supabase,
      adjustment.requested_by,
    );
    scheduleSlackNotification({
      kind: "adjustment_approved",
      employeeName: subject.name,
      employeeNumber: subject.employeeNumber,
      reviewerName: profileDisplayName(actor),
      reviewerNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: adjustment.reviewed_at ?? adjustment.updated_at,
      reason: adjustment.reason,
      reviewerComments: adjustment.reviewer_comments,
      requestedClockIn: adjustment.requested_clock_in,
      requestedClockOut: adjustment.requested_clock_out,
      originalClockIn: adjustment.original_clock_in,
      originalClockOut: adjustment.original_clock_out,
    });
  }
  if (adjustment) {
    await invalidatePastAttendanceRecordCachesByIds(supabase, [
      adjustment.attendance_id,
    ]);
  }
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
  if (!canAccessManagement(actor))
    return {
      error: "Only managers and administrators can review corrections.",
    };
  const parsed = reviewAdjustmentSchema.safeParse({
    adjustment_id: formData.get("adjustment_id"),
    reviewer_comments: formData.get("reviewer_comments") ?? "",
  });
  if (!parsed.success) return { error: "Invalid correction request." };

  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };
  const { data, error } = await supabase.rpc("reject_attendance_adjustment", {
    p_adjustment_id: parsed.data.adjustment_id,
    p_reviewer_comments: parsed.data.reviewer_comments?.trim()
      ? parsed.data.reviewer_comments.trim()
      : null,
  });
  if (error) return { error: attendanceErrorMessage(error) };
  const adjustment = data as unknown as AttendanceAdjustmentRow | null;
  if (adjustment && isSlackConfigured()) {
    const subject = await loadEmployeeIdentity(
      supabase,
      adjustment.requested_by,
    );
    scheduleSlackNotification({
      kind: "adjustment_rejected",
      employeeName: subject.name,
      employeeNumber: subject.employeeNumber,
      reviewerName: profileDisplayName(actor),
      reviewerNumber: actor.employee_number,
      timezone: await getOrganizationTimezone(),
      at: adjustment.reviewed_at ?? adjustment.updated_at,
      reason: adjustment.reason,
      reviewerComments: adjustment.reviewer_comments,
      requestedClockIn: adjustment.requested_clock_in,
      requestedClockOut: adjustment.requested_clock_out,
      originalClockIn: adjustment.original_clock_in,
      originalClockOut: adjustment.original_clock_out,
    });
  }
  if (adjustment) {
    await invalidatePastAttendanceRecordCachesByIds(supabase, [
      adjustment.attendance_id,
    ]);
  }
  revalidateAttendance();
  return { success: "Correction rejected. The record was not changed." };
}
