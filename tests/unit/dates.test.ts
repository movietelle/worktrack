import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEZONE,
  formatDateTimeInTimezone,
  normalizeTimezone,
} from "@/lib/dates/timezone";

describe("timezone helpers", () => {
  it("defaults to Asia/Manila", () => {
    expect(DEFAULT_TIMEZONE).toBe("Asia/Manila");
    expect(normalizeTimezone(null)).toBe("Asia/Manila");
    expect(normalizeTimezone("")).toBe("Asia/Manila");
    expect(normalizeTimezone("Not/AZone")).toBe("Asia/Manila");
  });

  it("keeps valid IANA timezones", () => {
    expect(normalizeTimezone("UTC")).toBe("UTC");
    expect(normalizeTimezone("Asia/Manila")).toBe("Asia/Manila");
  });

  it("formats instants in the organization timezone", () => {
    // 2026-01-01T00:30:00Z is 08:30 in Asia/Manila (UTC+8).
    const manila = formatDateTimeInTimezone(
      "2026-01-01T00:30:00.000Z",
      "Asia/Manila",
    );
    expect(manila).toContain("Jan");
    expect(manila).toContain("8:30");

    const utc = formatDateTimeInTimezone("2026-01-01T00:30:00.000Z", "UTC");
    expect(utc).toContain("12:30 AM");
  });

  it("renders invalid dates as an em dash", () => {
    expect(formatDateTimeInTimezone("not-a-date", "Asia/Manila")).toBe("—");
  });
});
