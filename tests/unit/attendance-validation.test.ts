import { describe, expect, it } from "vitest";
import {
  correctionRequestSchema,
  reviewAdjustmentSchema,
} from "@/modules/attendance/validations/attendance";

const recordId = "10000000-0000-4000-8000-000000000010";

describe("correctionRequestSchema", () => {
  it("accepts a clock-out-only correction", () => {
    const r = correctionRequestSchema.safeParse({
      attendance_id: recordId,
      clock_out_date: "2026-01-05",
      clock_out_time: "17:00",
      reason: "Forgot to clock out",
    });
    expect(r.success).toBe(true);
  });

  it("rejects a request with no corrected timestamps", () => {
    const r = correctionRequestSchema.safeParse({
      attendance_id: recordId,
      reason: "fix it",
    });
    expect(r.success).toBe(false);
  });

  it("rejects a partial timestamp pair", () => {
    const r = correctionRequestSchema.safeParse({
      attendance_id: recordId,
      clock_in_date: "2026-01-05",
      reason: "fix it please",
    });
    expect(r.success).toBe(false);
  });

  it("rejects short reasons and privileged fields", () => {
    expect(
      correctionRequestSchema.safeParse({
        attendance_id: recordId,
        clock_in_date: "2026-01-05",
        clock_in_time: "08:00",
        reason: "x",
      }).success,
    ).toBe(false);
    expect(
      correctionRequestSchema.safeParse({
        attendance_id: recordId,
        clock_in_date: "2026-01-05",
        clock_in_time: "08:00",
        reason: "valid reason",
        status: "approved",
      }).success,
    ).toBe(false);
  });
});

describe("reviewAdjustmentSchema", () => {
  it("accepts adjustment id with optional comments", () => {
    expect(
      reviewAdjustmentSchema.safeParse({ adjustment_id: recordId }).success,
    ).toBe(true);
    expect(
      reviewAdjustmentSchema.safeParse({
        adjustment_id: recordId,
        reviewer_comments: "Verified with supervisor",
      }).success,
    ).toBe(true);
  });
});
