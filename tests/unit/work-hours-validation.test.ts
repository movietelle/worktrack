import { describe, expect, it } from "vitest";
import { organizationWorkHoursSchema } from "@/modules/attendance/validations/work-hours";

describe("organizationWorkHoursSchema", () => {
  it("rejects end before start", () => {
    const parsed = organizationWorkHoursSchema.safeParse({
      workday_start_time: "17:00",
      workday_end_time: "08:00",
      work_hours_enforced: true,
      clock_in_early_minutes: 5,
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts a valid window", () => {
    const parsed = organizationWorkHoursSchema.safeParse({
      workday_start_time: "08:00",
      workday_end_time: "17:00",
      work_hours_enforced: true,
      clock_in_early_minutes: 5,
    });
    expect(parsed.success).toBe(true);
  });
});
