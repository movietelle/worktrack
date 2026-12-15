import { cache } from "react";
import { normalizeTimezone, todayInTimezone } from "@/lib/dates/timezone";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";
import { monthBounds } from "./calculations";
import type {
  AttendanceAdjustmentRow,
  AttendanceBreakRow,
  AttendanceFilters,
  AttendanceRecordRow,
  AttendanceWithBreaks,
  PaginatedResult,
} from "./types";

/**
 * Organization timezone from organization_settings (Asia/Manila default).
 * Memoized per request: pages and query helpers share one round-trip.
 */
export const getOrganizationTimezone = cache(async (): Promise<string> => {
  const supabase = await createClient();
  if (!supabase) return "Asia/Manila";
  const { data } = await supabase
    .from("organization_settings")
    .select("timezone")
    .eq("id", 1)
    .maybeSingle();
  return normalizeTimezone(data?.timezone);
});

async function attachBreaks(
  records: AttendanceWithBreaks[],
): Promise<AttendanceWithBreaks[]> {
  if (records.length === 0) return records;
  const supabase = await createClient();
  if (!supabase) return records.map((r) => ({ ...r, breaks: [] }));
  const { data } = await supabase
    .from("attendance_breaks")
    .select("id, attendance_id, break_type, break_start_at, break_end_at")
    .in(
      "attendance_id",
      records.map((r) => r.id),
    )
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
  // Profile and timezone are independent — fetch them concurrently.
  const [current, timezone] = await Promise.all([
    getCurrentProfile(),
    getOrganizationTimezone(),
  ]);
  if (!current.profile || current.status !== "active") return null;
  const supabase = await createClient();
  const todayWorkDate = todayInTimezone(timezone);
  if (!supabase) return { record: null, timezone, todayWorkDate };

  // One round-trip instead of probing for an open record and then (on a
  // miss) today's record serially: open records (clock_out_at nulls first)
  // win over today's closed record, matching the previous priority.
  // todayWorkDate is generated internally (YYYY-MM-DD), never user input.
  const { data } = await supabase
    .from("attendance_records")
    .select(
      "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
    )
    .eq("employee_id", current.profile.id)
    .or(`clock_out_at.is.null,work_date.eq.${todayWorkDate}`)
    .order("clock_out_at", { ascending: true, nullsFirst: true })
    .order("clock_in_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const record = data ?? null;

  if (!record) return { record: null, timezone, todayWorkDate };
  const [withBreaks] = await attachBreaks([
    { ...(record as unknown as AttendanceRecordRow), breaks: [] },
  ]);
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
    .select(
      "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
      { count: "exact" },
    )
    .eq("employee_id", current.profile.id)
    .gte("work_date", opts.from)
    .lte("work_date", opts.to)
    .order("work_date", { ascending: false })
    .range(start, start + pageSize - 1);
  if (error || !data) return empty;
  return {
    items: await attachBreaks(
      data.map((r) => ({
        ...(r as unknown as AttendanceRecordRow),
        breaks: [],
      })),
    ),
    total: count ?? data.length,
    page,
    pageSize,
  };
}

export interface DtrData {
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  timezone: string;
  year: number;
  month: number;
  daysInMonth: number;
  rows: Array<
    AttendanceWithBreaks & {
      hasApprovedAdjustment: boolean;
      hasPendingAdjustment: boolean;
    }
  >;
}

/** DTR for one employee/month. Identity comes from the restricted
 * employee_directory view (self, manager, or admin); attendance rows are
 * RLS-scoped independently. */
export async function getDTR(
  employeeId: string,
  year: number,
  month: number,
): Promise<DtrData | null> {
  const supabase = await createClient();
  if (!supabase) return null;

  const { from, to, daysInMonth } = monthBounds(year, month);

  // Timezone, identity, and the month's records are independent reads (RLS
  // scopes the records either way), so fetch them concurrently instead of
  // waiting for the identity lookup before starting the records query.
  const [timezone, { data: profile }, { data: records }] = await Promise.all([
    getOrganizationTimezone(),
    supabase
      .from("employee_directory")
      .select("id, employee_number, first_name, last_name")
      .eq("id", employeeId)
      .maybeSingle(),
    supabase
      .from("attendance_records")
      .select(
        "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
      )
      .eq("employee_id", employeeId)
      .gte("work_date", from)
      .lte("work_date", to)
      .order("work_date", { ascending: true }),
  ]);
  if (!profile) return null;

  const base = ((records ?? []) as unknown as AttendanceRecordRow[]).map(
    (r) => ({
      ...r,
      breaks: [] as AttendanceBreakRow[],
    }),
  );

  // Breaks and adjustment flags both depend only on the record IDs.
  const [withBreaks, adjustmentsResult] = await Promise.all([
    attachBreaks(base),
    base.length > 0
      ? supabase
          .from("attendance_adjustments")
          .select("attendance_id, status")
          .in(
            "attendance_id",
            base.map((r) => r.id),
          )
      : Promise.resolve({
          data: [] as Array<{ attendance_id: string; status: string }>,
        }),
  ]);

  const approvedIds = new Set<string>();
  const pendingIds = new Set<string>();
  for (const a of adjustmentsResult.data ?? []) {
    if (a.status === "approved") approvedIds.add(a.attendance_id);
    if (a.status === "pending") pendingIds.add(a.attendance_id);
  }

  return {
    employeeId,
    employeeName:
      [profile.first_name, profile.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() || profile.employee_number,
    employeeNumber: profile.employee_number,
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

/**
 * Management attendance listing. RLS scopes rows organization-wide for
 * managers and admins; employees never reach this query.
 */
export async function listAttendanceForManagement(
  filters: AttendanceFilters,
): Promise<PaginatedResult<AttendanceWithBreaks>> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const empty: PaginatedResult<AttendanceWithBreaks> = {
    items: [],
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return empty;
  if (!["manager", "admin", "super_admin"].includes(current.profile.role))
    return empty;
  const supabase = await createClient();
  if (!supabase) return empty;

  let employeeIds: string[] | null = filters.employeeId
    ? [filters.employeeId]
    : null;

  // Strip PostgREST filter-syntax and LIKE-wildcard characters so the search
  // term can never break out of the ilike patterns below or widen the match.
  const sanitizedSearch = filters.search
    ?.replace(/[%_,()"\\]/g, " ")
    .trim()
    .slice(0, 100);
  if (sanitizedSearch) {
    const q = sanitizedSearch;
    // Search via the restricted directory view (no email column): name or
    // employee number only, for managers and admins alike.
    const { data: matches } = await supabase
      .from("employee_directory")
      .select("id, first_name, last_name, employee_number")
      .or(
        `employee_number.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`,
      );
    const ids = (matches ?? []).map((p) => p.id);
    employeeIds = employeeIds
      ? employeeIds.filter((id) => ids.includes(id))
      : ids;
  }

  if (employeeIds && employeeIds.length === 0) return empty;

  let query = supabase
    .from("attendance_records")
    .select(
      "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
      { count: "exact" },
    )
    .order("work_date", { ascending: false })
    .order("clock_in_at", { ascending: false });
  if (filters.from) query = query.gte("work_date", filters.from);
  if (filters.to) query = query.lte("work_date", filters.to);
  if (filters.status) query = query.eq("status", filters.status as never);
  if (employeeIds) query = query.in("employee_id", employeeIds);

  const start = (page - 1) * pageSize;
  const { data, count, error } = await query.range(start, start + pageSize - 1);
  if (error || !data) return empty;

  return {
    items: await attachBreaks(
      data.map((r) => ({
        ...(r as unknown as AttendanceRecordRow),
        breaks: [],
      })),
    ),
    page,
    pageSize,
    total: count ?? data.length,
    totalPages: Math.max(1, Math.ceil((count ?? data.length) / pageSize)),
  };
}

export interface AdjustmentListItem {
  adjustment: import("./types").AttendanceAdjustmentRow;
  workDate: string | null;
  employeeId: string | null;
  employeeName: string | null;
}

async function loadAdjustmentItems(
  adjustments: import("./types").AttendanceAdjustmentRow[],
): Promise<AdjustmentListItem[]> {
  if (adjustments.length === 0) return [];
  const supabase = await createClient();
  if (!supabase)
    return adjustments.map((a) => ({
      adjustment: a,
      workDate: null,
      employeeId: null,
      employeeName: null,
    }));

  const recordIds = [...new Set(adjustments.map((a) => a.attendance_id))];
  const { data: records } = await supabase
    .from("attendance_records")
    .select("id, work_date, employee_id")
    .in("id", recordIds);
  const recordById = new Map((records ?? []).map((r) => [r.id, r]));

  const employeeIds = [...new Set((records ?? []).map((r) => r.employee_id))];
  const nameById = new Map<string, string>();
  if (employeeIds.length > 0) {
    const { data: profiles } = await supabase
      .from("employee_directory")
      .select("id, first_name, last_name, employee_number")
      .in("id", employeeIds);
    for (const p of profiles ?? []) {
      nameById.set(
        p.id,
        [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
          p.employee_number,
      );
    }
  }

  return adjustments.map((a) => {
    const rec = recordById.get(a.attendance_id);
    return {
      adjustment: a,
      workDate: rec?.work_date ?? null,
      employeeId: rec?.employee_id ?? null,
      employeeName: rec ? (nameById.get(rec.employee_id) ?? null) : null,
    };
  });
}

/** Correction requests submitted by the signed-in employee. */
export async function listMyAdjustments(): Promise<AdjustmentListItem[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("attendance_adjustments")
    .select(
      "id, attendance_id, requested_by, requested_clock_in, requested_clock_out, reason, reviewer_comments, status",
    )
    .eq("requested_by", current.profile.id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !data) return [];
  return loadAdjustmentItems(data as unknown as AttendanceAdjustmentRow[]);
}

/** Correction requests visible for review (RLS: organization-wide managers/admins). */
export async function listReviewableAdjustments(): Promise<
  AdjustmentListItem[]
> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  if (!["manager", "admin", "super_admin"].includes(current.profile.role))
    return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("attendance_adjustments")
    .select(
      "id, attendance_id, requested_by, requested_clock_in, requested_clock_out, reason, reviewer_comments, status",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (error || !data) return [];
  return loadAdjustmentItems(data as unknown as AttendanceAdjustmentRow[]);
}

/** Most recent records for the signed-in employee (newest work date first). */
export async function listMyRecentAttendance(
  limit = 7,
): Promise<AttendanceWithBreaks[]> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return [];
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("attendance_records")
    .select(
      "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
    )
    .eq("employee_id", current.profile.id)
    .order("work_date", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return attachBreaks(
    data.map((r) => ({
      ...(r as unknown as AttendanceRecordRow),
      breaks: [],
    })),
  );
}
