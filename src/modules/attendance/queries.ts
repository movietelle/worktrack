import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { todayInTimezone, normalizeTimezone } from "@/lib/dates/timezone";
import type { AttendanceBreakRow, AttendanceWithBreaks } from "./types";
import { monthBounds } from "./calculations";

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

export interface MyAttendancePage {
  items: AttendanceWithBreaks[];
  total: number;
  page: number;
  pageSize: number;
}

/** Signed-in employee's attendance within a work-date range, paginated (newest first). */
export async function listMyAttendancePage(opts: {
  from: string;
  to: string;
  page?: number;
  pageSize?: number;
}): Promise<MyAttendancePage> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
  const empty: MyAttendancePage = { items: [], total: 0, page, pageSize };
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return empty;
  const supabase = await createClient();
  if (!supabase) return empty;

  const start = (page - 1) * pageSize;
  const { data, count, error } = await supabase
    .from("attendance_records")
    .select("*", { count: "exact" })
    .eq("employee_id", current.profile.id)
    .gte("work_date", opts.from)
    .lte("work_date", opts.to)
    .order("work_date", { ascending: false })
    .range(start, start + pageSize - 1);
  if (error || !data) return empty;
  return {
    items: await attachBreaks(data.map((r) => ({ ...r, breaks: [] }))),
    total: count ?? data.length,
    page,
    pageSize,
  };
}

export interface DtrData {
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  timezone: string;
  year: number;
  month: number;
  daysInMonth: number;
  rows: Array<AttendanceWithBreaks & { hasApprovedAdjustment: boolean; hasPendingAdjustment: boolean }>;
}

/** DTR for one employee/month. RLS scopes visibility (self, dept manager, admin). */
export async function getDTR(employeeId: string, year: number, month: number): Promise<DtrData | null> {
  const supabase = await createClient();
  if (!supabase) return null;
  const timezone = await getOrganizationTimezone();

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, employee_number, first_name, last_name, email, department_id")
    .eq("id", employeeId)
    .maybeSingle();
  if (!profile) return null;

  let departmentName: string | null = null;
  if (profile.department_id) {
    const { data: dept } = await supabase
      .from("departments")
      .select("name")
      .eq("id", profile.department_id)
      .maybeSingle();
    departmentName = dept?.name ?? null;
  }

  const { from, to, daysInMonth } = monthBounds(year, month);

  const { data: records } = await supabase
    .from("attendance_records")
    .select("*")
    .eq("employee_id", employeeId)
    .gte("work_date", from)
    .lte("work_date", to)
    .order("work_date", { ascending: true });

  const base = (records ?? []).map((r) => ({ ...r, breaks: [] as AttendanceBreakRow[] }));
  const withBreaks = await attachBreaks(base);

  const approvedIds = new Set<string>();
  const pendingIds = new Set<string>();
  if (withBreaks.length > 0) {
    const { data: adjustments } = await supabase
      .from("attendance_adjustments")
      .select("attendance_id, status")
      .in("attendance_id", withBreaks.map((r) => r.id));
    for (const a of adjustments ?? []) {
      if (a.status === "approved") approvedIds.add(a.attendance_id);
      if (a.status === "pending") pendingIds.add(a.attendance_id);
    }
  }

  return {
    employeeId,
    employeeName:
      [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() || profile.email,
    employeeNumber: profile.employee_number,
    departmentName,
    timezone,
    year,
    month,
    daysInMonth,
    rows: withBreaks.map((r) => ({
      ...r,
      hasApprovedAdjustment: approvedIds.has(r.id),
      hasPendingAdjustment: pendingIds.has(r.id),
    })),
  };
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
