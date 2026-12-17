import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isPastDayCacheableRecord,
  pastAttendanceRecordCacheKey,
} from "@/modules/attendance/attendance-records-cache";
import { attachBreaksWithPastDayCache } from "@/modules/attendance/queries";
import type { AttendanceWithBreaks } from "@/modules/attendance/types";

const createRedisClient = vi.fn<() => unknown>();

vi.mock("@/lib/redis", () => ({
  createRedisClient: () => createRedisClient(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn<() => Promise<unknown>>(async () => ({
    from: () => ({
      select: () => ({
        in: () => ({
          eq: () => Promise.resolve({ data: [] }),
        }),
      }),
    }),
  })),
}));

describe("pastAttendanceRecordCacheKey", () => {
  it("namespaces per employee and work date", () => {
    expect(pastAttendanceRecordCacheKey("emp-1", "2026-12-01")).toBe(
      "worktrack:cache:attendance_record:emp-1:2026-12-01",
    );
  });
});

describe("isPastDayCacheableRecord", () => {
  it("allows settled rows before today", () => {
    expect(
      isPastDayCacheableRecord(
        { work_date: "2026-12-16", status: "completed" },
        "2026-12-17",
      ),
    ).toBe(true);
  });

  it("rejects today and in-progress rows", () => {
    expect(
      isPastDayCacheableRecord(
        { work_date: "2026-12-17", status: "completed" },
        "2026-12-17",
      ),
    ).toBe(false);
    expect(
      isPastDayCacheableRecord(
        { work_date: "2026-12-16", status: "in_progress" },
        "2026-12-17",
      ),
    ).toBe(false);
  });
});

describe("attachBreaksWithPastDayCache", () => {
  beforeEach(() => {
    createRedisClient.mockReset();
  });

  it("returns cached breaks without querying attendance_breaks", async () => {
    const get = vi.fn<(key: string) => Promise<unknown>>().mockResolvedValue({
      id: "rec-1",
      employee_id: "emp-1",
      work_date: "2026-12-16",
      status: "completed",
      breaks: [{ id: "b1", attendance_id: "rec-1" }],
    });
    createRedisClient.mockReturnValue({
      get,
      set: vi.fn<
        (key: string, value: unknown, opts: { ex: number }) => Promise<string>
      >(),
    });

    const rows: AttendanceWithBreaks[] = [
      {
        id: "rec-1",
        employee_id: "emp-1",
        work_date: "2026-12-16",
        clock_in_at: "2026-12-16T01:00:00Z",
        clock_out_at: "2026-12-16T10:00:00Z",
        status: "completed",
        clock_in_method: "manual",
        clock_out_method: "manual",
        notes: null,
        acknowledged_by: null,
        acknowledged_at: null,
        created_at: "2026-12-16T01:00:00Z",
        updated_at: "2026-12-16T10:00:00Z",
        breaks: [],
      },
    ];

    const result = await attachBreaksWithPastDayCache(rows, "2026-12-17");
    expect(result[0]?.breaks).toHaveLength(1);
    expect(get).toHaveBeenCalledOnce();
  });
});
