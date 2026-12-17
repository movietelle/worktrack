import { describe, expect, it } from "vitest";
import { parseAnalyticsDateRange } from "@/modules/analytics/validations/range";

describe("parseAnalyticsDateRange", () => {
  const today = "2026-06-15";

  it("defaults to the last 30 calendar days ending today", () => {
    expect(parseAnalyticsDateRange({}, today)).toEqual({
      from: "2026-05-17",
      to: today,
    });
  });

  it("rejects malformed dates by falling back to defaults", () => {
    expect(
      parseAnalyticsDateRange({ from: "06/15/2026", to: "not-a-date" }, today),
    ).toEqual({ from: "2026-05-17", to: today });
  });

  it("clamps future end dates and inverted ranges", () => {
    expect(
      parseAnalyticsDateRange({ from: "2026-07-01", to: "2026-12-31" }, today),
    ).toEqual({ from: "2026-05-17", to: today });
  });

  it("limits the inclusive span to 366 days", () => {
    const range = parseAnalyticsDateRange(
      { from: "2020-01-01", to: "2026-06-15" },
      today,
    );
    expect(range.to).toBe(today);
    expect(range.from).toBe("2025-06-15");
  });
});
