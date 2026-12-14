import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { todayInTimezone, normalizeTimezone } from "@/lib/dates/timezone";
import type { AttendanceBreakRow, AttendanceWithBreaks } from "./types";

/** Organization timezone from organization_settings (Asia/Manila default). */
export async function getOrganizationTimezone(): Promise<string> {
  const supabase = await createClient();
  if (!supabase) return "Asia/Manila";
  const { data } = await supabase
    .from("organization_settings")
    .select("timezone")
    .eq("id", 1)
    .maybeSingle();
  return normalizeTimezone(data?.timezone);
}

async function attachBreaks(records: AttendanceWithBreaks[]): Promise<AttendanceWithBreaks[]> {
  if (records.length === 0) return records;
  const supabase = await createClient();
  if (!supabase) return records.map((r) => ({ ...r, breaks: [] }));
  const { data } = await supabase
    .from("attendance_breaks")
    .select("*")
    .in("attendance_id", records.map((r) => r.id))
    .order("break_start_at", { ascending: true });
  const byId = new Map<string, AttendanceBreakRow[]>();
  for (const b of (data ?? []) as AttendanceBreakRow[]) {
    const list = byId.get(b.attendance_id) ?? [];
    list.push(b);
    byId.set(b.attendance_id, list);
  }
  return records.map((r) => ({ ...r, breaks: byId.get(r.id) ?? [] }));
}

export interface TodayAttendance {
  record: AttendanceWithBreaks | null;
  timezone: string;
  todayWorkDate: string;
}

/** The signed-in employee's open record (any date), else today's record if closed. */
export async function getMyTodayAttendance(): Promise<TodayAttendance | null> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  const supabase = await createClient();
  const timezone = await getOrganizationTimezone();
  const todayWorkDate = todayInTimezone(timezone);
  if (!supabase) return { record: null, timezone, todayWorkDate };

  const { data: open } = await supabase
    .from("attendance_records")
    .select("*")
    .eq("employee_id", current.profile.id)
    .is("clock_out_at", null)
    .order("clock_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let record = open ?? null;
  if (!record) {
    const { data: today } = await supabase
      .from("attendance_records")
      .select("*")
      .eq("employee_id", current.profile.id)
      .eq("work_date", todayWorkDate)
      .maybeSingle();
    record = today ?? null;
  }

  if (!record) return { record: null, timezone, todayWorkDate };
  const [withBreaks] = await attachBreaks([{ ...record, breaks: [] }]);
  return { record: withBreaks, timezone, todayWorkDate };
}

/** Most recent records for the signed-in employee (newest work date first). */
export async function listMyRecentAttendance(limit = 7): Promise<AttendanceWithBreaks[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("attendance_records")
    .select("*")
    .eq("employee_id", current.profile.id)
    .order("work_date", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return attachBreaks(data.map((r) => ({ ...r, breaks: [] })));
}
