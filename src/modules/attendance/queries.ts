import { cache } from "react";
import { normalizeTimezone, todayInTimezone } from "@/lib/dates/timezone";
import { createClient } from "@/lib/supabase/server";
import { displayName } from "@/lib/utils/display-name";
import { getCurrentProfile } from "@/modules/auth/queries";
import { loadActiveEmployeeIds } from "@/modules/employees/employee-directory-cache";
import {
  getCachedPastAttendanceRecord,
  isPastDayCacheableRecord,
  loadPendingAdjustmentAttendanceIds,
  setCachedPastAttendanceRecord,
} from "./attendance-records-cache";
import {
  monthBounds,
  summarizeTodayAttendance,
  type TodayAttendanceSnapshot,
} from "./calculations";
import {
  getCachedOrganizationSettings,
  setCachedOrganizationSettings,
} from "./organization-settings-cache";
import type {
  AttendanceAdjustmentRow,
  AttendanceBreakRow,
  AttendanceFilters,
  AttendanceRecordRow,
  AttendanceWithBreaks,
  PaginatedResult,
} from "./types";

export type OrganizationSettings = {
  name: string;
  timezone: string;
  workday_start_time: string;
  workday_end_time: string;
  work_hours_enforced: boolean;
  clock_in_early_minutes: number;
};

export type OrganizationSettingsLoadResult =
  | { ok: true; settings: OrganizationSettings }
  | {
      ok: false;
      code: "unconfigured" | "query_failed" | "missing_row";
      detail?: string;
    };

function mapOrganizationSettingsRow(data: {
  name: string;
  timezone: string;
  workday_start_time: string;
  workday_end_time: string;
  work_hours_enforced: boolean | null;
  clock_in_early_minutes: number | null;
}): OrganizationSettings {
  return {
    name: data.name,
    timezone: normalizeTimezone(data.timezone),
    workday_start_time: data.workday_start_time,
    workday_end_time: data.workday_end_time,
    work_hours_enforced: data.work_hours_enforced ?? false,
    clock_in_early_minutes: data.clock_in_early_minutes ?? 5,
  };
}

export const loadOrganizationSettings = cache(
  async (): Promise<OrganizationSettingsLoadResult> => {
    const cached = await getCachedOrganizationSettings();
    if (cached) return { ok: true, settings: cached };

    const supabase = await createClient();
    if (!supabase) return { ok: false, code: "unconfigured" };
    const { data, error } = await supabase
      .from("organization_settings")
      .select(
        "name, timezone, workday_start_time, workday_end_time, work_hours_enforced, clock_in_early_minutes",
      )
      .eq("id", 1)
      .maybeSingle();
    if (error) {
      return { ok: false, code: "query_failed", detail: error.message };
    }
    if (!data) return { ok: false, code: "missing_row" };
    const settings = mapOrganizationSettingsRow(data);
    await setCachedOrganizationSettings(settings);
    return { ok: true, settings };
  },
);

export const getOrganizationTimezone = cache(async (): Promise<string> => {
  const settings = await getOrganizationSettings();
  return settings?.timezone ?? "Asia/Manila";
});

export const getOrganizationSettings = cache(
  async (): Promise<OrganizationSettings | null> => {
    const result = await loadOrganizationSettings();
    return result.ok ? result.settings : null;
  },
);

export async function attachBreaks(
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

/** Loads breaks; reuses Redis for settled days before today. */
export async function attachBreaksWithPastDayCache(
  records: AttendanceWithBreaks[],
  todayWorkDate: string,
): Promise<AttendanceWithBreaks[]> {
  if (records.length === 0) return records;

  const resolved = new Map<string, AttendanceWithBreaks>();
  const needsBreakFetch: AttendanceWithBreaks[] = [];

  for (const record of records) {
    if (!isPastDayCacheableRecord(record, todayWorkDate)) {
      needsBreakFetch.push(record);
      continue;
    }
    const cached = await getCachedPastAttendanceRecord(
      record.employee_id,
      record.work_date,
    );
    if (cached && cached.id === record.id) {
      resolved.set(record.id, cached);
    } else {
      needsBreakFetch.push(record);
    }
  }

  if (needsBreakFetch.length > 0) {
    const hydrated = await attachBreaks(needsBreakFetch);
    const cacheCandidates = hydrated.filter((r) =>
      isPastDayCacheableRecord(r, todayWorkDate),
    );
    const pendingIds = await loadPendingAdjustmentAttendanceIds(
      cacheCandidates.map((r) => r.id),
    );
    for (const record of hydrated) {
      resolved.set(record.id, record);
      if (
        isPastDayCacheableRecord(record, todayWorkDate) &&
        !pendingIds.has(record.id)
      ) {
        await setCachedPastAttendanceRecord(record);
      }
    }
  }

  return records.map((r) => resolved.get(r.id) ?? r);
}

interface TodayAttendance {
  record: AttendanceWithBreaks | null;
  timezone: string;
  todayWorkDate: string;
}

export async function getMyTodayAttendance(): Promise<TodayAttendance | null> {
  const [current, timezone] = await Promise.all([
    getCurrentProfile(),
    getOrganizationTimezone(),
  ]);
  if (!current.profile || current.status !== "active") return null;
  const supabase = await createClient();
  const todayWorkDate = todayInTimezone(timezone);
  if (!supabase) return { record: null, timezone, todayWorkDate };

  // Prefer today's record; fall back to the newest still-open one (a
  // forgotten clock-out from an earlier day, shown as incomplete in the
  // panel). Records already marked incomplete are closed history and never
  // shadow today.
  const { data } = await supabase
    .from("attendance_records")
    .select(
      "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at",
    )
    .eq("employee_id", current.profile.id)
    .or(
      `work_date.eq.${todayWorkDate},and(clock_out_at.is.null,status.eq.in_progress)`,
    )
    .order("work_date", { ascending: false })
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

interface MyAttendancePage {
  items: AttendanceWithBreaks[];
  total: number;
  page: number;
  pageSize: number;
}

export async function listMyAttendancePage(opts: {
  from: string;
  to: string;
  page?: number;
  pageSize?: number;
}): Promise<MyAttendancePage> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
  const empty: MyAttendancePage = { items: [], total: 0, page, pageSize };
  const [current, timezone, supabase] = await Promise.all([
    getCurrentProfile(),
    getOrganizationTimezone(),
    createClient(),
  ]);
  if (!current.profile || current.status !== "active") return empty;
  if (!supabase) return empty;

  const todayWorkDate = todayInTimezone(timezone);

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
    items: await attachBreaksWithPastDayCache(
      data.map((r) => ({
        ...(r as unknown as AttendanceRecordRow),
        breaks: [],
      })),
      todayWorkDate,
    ),
    total: count ?? data.length,
    page,
    pageSize,
  };
}

interface DtrData {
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

export async function getDTR(
  employeeId: string,
  year: number,
  month: number,
): Promise<DtrData | null> {
  const supabase = await createClient();
  if (!supabase) return null;

  const { from, to, daysInMonth } = monthBounds(year, month);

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

  const todayWorkDate = todayInTimezone(timezone);

  const [withBreaks, adjustmentsResult] = await Promise.all([
    attachBreaksWithPastDayCache(base, todayWorkDate),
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

  const [current, supabase] = await Promise.all([
    getCurrentProfile(),
    createClient(),
  ]);
  if (!current.profile || current.status !== "active") return empty;
  if (!["manager", "admin", "super_admin"].includes(current.profile.role))
    return empty;
  if (!supabase) return empty;

  const todayWorkDate = todayInTimezone(await getOrganizationTimezone());

  let employeeIds: string[] | null = filters.employeeId
    ? [filters.employeeId]
    : null;

  // Strip PostgREST filter-syntax and LIKE wildcards so the term cannot
  // break out of the ilike patterns below or widen the match.
  const sanitizedSearch = filters.search
    ?.replace(/[%_,()"\\]/g, " ")
    .trim()
    .slice(0, 100);
  if (sanitizedSearch) {
    const q = sanitizedSearch;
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
    items: await attachBreaksWithPastDayCache(
      data.map((r) => ({
        ...(r as unknown as AttendanceRecordRow),
        breaks: [],
      })),
      todayWorkDate,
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
      nameById.set(p.id, displayName(p) || p.employee_number);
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

export async function listMyAdjustments(): Promise<AdjustmentListItem[]> {
  const [current, supabase] = await Promise.all([
    getCurrentProfile(),
    createClient(),
  ]);
  if (!current.profile || current.status !== "active") return [];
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

export async function listReviewableAdjustments(opts?: {
  status?: AttendanceAdjustmentRow["status"];
  limit?: number;
}): Promise<AdjustmentListItem[]> {
  const [current, supabase] = await Promise.all([
    getCurrentProfile(),
    createClient(),
  ]);
  if (!current.profile || current.status !== "active") return [];
  if (!["manager", "admin", "super_admin"].includes(current.profile.role))
    return [];
  if (!supabase) return [];
  const limit = Math.min(100, Math.max(1, opts?.limit ?? 100));
  let query = supabase
    .from("attendance_adjustments")
    .select(
      "id, attendance_id, requested_by, requested_clock_in, requested_clock_out, reason, reviewer_comments, status",
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (opts?.status) {
    query = query.eq("status", opts.status);
  }
  const { data, error } = await query;
  if (error || !data) return [];
  return loadAdjustmentItems(data as unknown as AttendanceAdjustmentRow[]);
}

export interface ManagementDashboardData {
  timezone: string;
  todayWorkDate: string;
  todayRecords: AttendanceWithBreaks[];
  snapshot: TodayAttendanceSnapshot;
  staleOpen: { items: AttendanceWithBreaks[]; total: number };
  unacknowledged: { items: AttendanceWithBreaks[]; total: number };
  activeEmployeeIds: string[];
}

function toAttendanceRecords(rows: unknown[] | null): AttendanceWithBreaks[] {
  return ((rows ?? []) as unknown as AttendanceRecordRow[]).map((r) => ({
    ...r,
    breaks: [],
  }));
}

const DASHBOARD_STALE_LIMIT = 10;
const DASHBOARD_UNACK_LIMIT = 10;

/** Everything the management dashboard needs in one round trip: today's
 *  records, stale still-open days from earlier dates (forgotten
 *  clock-outs), and completed days awaiting acknowledgement by someone
 *  other than the employee. Lists are preview-sized; totals are exact. */
export async function getManagementDashboardData(): Promise<ManagementDashboardData | null> {
  const current = await getCurrentProfile();
  if (!current.profile || current.status !== "active") return null;
  if (!["manager", "admin", "super_admin"].includes(current.profile.role))
    return null;

  const [timezone, supabase] = await Promise.all([
    getOrganizationTimezone(),
    createClient(),
  ]);
  const todayWorkDate = todayInTimezone(timezone);
  const empty: ManagementDashboardData = {
    timezone,
    todayWorkDate,
    todayRecords: [],
    snapshot: summarizeTodayAttendance([], []),
    staleOpen: { items: [], total: 0 },
    unacknowledged: { items: [], total: 0 },
    activeEmployeeIds: [],
  };

  if (!supabase) return empty;

  const columns =
    "id, employee_id, work_date, clock_in_at, clock_out_at, status, acknowledged_by, acknowledged_at";
  const [todayRes, activeEmployeeIds, staleRes, unackRes] = await Promise.all([
    supabase
      .from("attendance_records")
      .select(columns)
      .eq("work_date", todayWorkDate)
      .order("clock_in_at", { ascending: false }),
    loadActiveEmployeeIds(),
    supabase
      .from("attendance_records")
      .select(columns, { count: "exact" })
      .eq("status", "in_progress")
      .lt("work_date", todayWorkDate)
      .order("work_date", { ascending: true })
      .range(0, DASHBOARD_STALE_LIMIT - 1),
    supabase
      .from("attendance_records")
      .select(columns, { count: "exact" })
      .in("status", ["completed", "corrected"])
      .is("acknowledged_at", null)
      .neq("employee_id", current.profile.id)
      .order("work_date", { ascending: false })
      .range(0, DASHBOARD_UNACK_LIMIT - 1),
  ]);

  const todayBase = toAttendanceRecords(todayRes.data);
  const staleBase = toAttendanceRecords(staleRes.data);
  const unackBase = toAttendanceRecords(unackRes.data);
  const combined = [...todayBase, ...staleBase, ...unackBase];
  const withBreaks = await attachBreaksWithPastDayCache(
    combined,
    todayWorkDate,
  );
  const byId = new Map(withBreaks.map((r) => [r.id, r]));
  const pick = (base: AttendanceWithBreaks[]) =>
    base.map((r) => byId.get(r.id) ?? r);
  const todayRecords = pick(todayBase);
  const staleItems = pick(staleBase);
  const unackItems = pick(unackBase);

  return {
    timezone,
    todayWorkDate,
    todayRecords,
    snapshot: summarizeTodayAttendance(todayRecords, activeEmployeeIds),
    staleOpen: {
      items: staleItems,
      total: staleRes.count ?? staleItems.length,
    },
    unacknowledged: {
      items: unackItems,
      total: unackRes.count ?? unackItems.length,
    },
    activeEmployeeIds,
  };
}

export async function listMyRecentAttendance(
  limit = 7,
): Promise<AttendanceWithBreaks[]> {
  const [current, timezone, supabase] = await Promise.all([
    getCurrentProfile(),
    getOrganizationTimezone(),
    createClient(),
  ]);
  if (!current.profile || current.status !== "active") return [];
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
  const todayWorkDate = todayInTimezone(timezone);
  return attachBreaksWithPastDayCache(
    data.map((r) => ({
      ...(r as unknown as AttendanceRecordRow),
      breaks: [],
    })),
    todayWorkDate,
  );
}
