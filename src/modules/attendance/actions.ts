"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { attendanceErrorMessage } from "./errors";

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
  if (!actor) return { error: "Your session is not active. Please sign in again." };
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
  if (!actor) return { error: "Your session is not active. Please sign in again." };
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
  if (!actor) return { error: "Your session is not active. Please sign in again." };
  const rawType = formData.get("break_type");
  const breakType = (breakTypeSchema as readonly string[]).includes(String(rawType))
    ? (rawType as string)
    : "break";
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("start_break", { p_break_type: breakType });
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
  if (!actor) return { error: "Your session is not active. Please sign in again." };
  const supabase = await createClient();
  if (!supabase) return { error: "Supabase is not configured." };

  const { error } = await supabase.rpc("end_break");
  if (error) return { error: attendanceErrorMessage(error) };
  revalidateAttendance();
  return { success: "Break ended." };
}
