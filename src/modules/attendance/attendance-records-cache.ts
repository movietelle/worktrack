import {
  deleteRedisCacheKey,
  readRedisJsonCache,
  redisCacheKey,
  writeRedisJsonCache,
} from "@/lib/redis-cache";
import { createClient } from "@/lib/supabase/server";
import type { AttendanceRecordRow, AttendanceWithBreaks } from "./types";

/** Safety TTL; writes invalidate eagerly. */
export const PAST_ATTENDANCE_RECORD_CACHE_TTL_SECONDS = 86_400;

export function pastAttendanceRecordCacheKey(
  employeeId: string,
  workDate: string,
): string {
  return redisCacheKey("attendance_record", employeeId, workDate);
}

export function isPastDayCacheableRecord(
  record: Pick<AttendanceRecordRow, "work_date" | "status">,
  todayWorkDate: string,
): boolean {
  return record.work_date < todayWorkDate && record.status !== "in_progress";
}

export async function getCachedPastAttendanceRecord(
  employeeId: string,
  workDate: string,
): Promise<AttendanceWithBreaks | null> {
  return readRedisJsonCache<AttendanceWithBreaks>(
    pastAttendanceRecordCacheKey(employeeId, workDate),
  );
}

export async function setCachedPastAttendanceRecord(
  record: AttendanceWithBreaks,
): Promise<void> {
  await writeRedisJsonCache(
    pastAttendanceRecordCacheKey(record.employee_id, record.work_date),
    record,
    PAST_ATTENDANCE_RECORD_CACHE_TTL_SECONDS,
  );
}

export async function invalidatePastAttendanceRecordCache(
  employeeId: string,
  workDate: string,
): Promise<void> {
  await deleteRedisCacheKey(pastAttendanceRecordCacheKey(employeeId, workDate));
}

export async function invalidatePastAttendanceRecordCaches(
  pairs: Array<{ employeeId: string; workDate: string }>,
): Promise<void> {
  await Promise.all(
    pairs.map((p) =>
      invalidatePastAttendanceRecordCache(p.employeeId, p.workDate),
    ),
  );
}

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;

export async function invalidatePastAttendanceRecordCachesByIds(
  supabase: SupabaseClient,
  attendanceIds: string[],
): Promise<void> {
  if (attendanceIds.length === 0) return;
  const { data } = await supabase
    .from("attendance_records")
    .select("employee_id, work_date")
    .in("id", attendanceIds);
  if (!data?.length) return;
  await invalidatePastAttendanceRecordCaches(
    data.map((r) => ({
      employeeId: r.employee_id,
      workDate: r.work_date,
    })),
  );
}

export async function loadPendingAdjustmentAttendanceIds(
  attendanceIds: string[],
): Promise<Set<string>> {
  if (attendanceIds.length === 0) return new Set();
  const supabase = await createClient();
  if (!supabase) return new Set();
  const { data } = await supabase
    .from("attendance_adjustments")
    .select("attendance_id")
    .in("attendance_id", attendanceIds)
    .eq("status", "pending");
  return new Set((data ?? []).map((r) => r.attendance_id));
}
