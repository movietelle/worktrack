import { describe, expect, it } from "vitest";
import {
  workDateInTimezone,
  zonedWallTimeToInstant,
} from "@/lib/dates/timezone";

describe("workDateInTimezone", () => {
  it("derives the Manila work date (UTC+8)", () => {
    expect(workDateInTimezone("2026-01-01T00:30:00.000Z", "Asia/Manila")).toBe(
      "2026-01-01",
    );
    expect(workDateInTimezone("2026-01-01T16:30:00.000Z", "Asia/Manila")).toBe(
      "2026-01-02",
    );
  });

  it("falls back to Asia/Manila for unknown timezones", () => {
    expect(workDateInTimezone("2026-01-01T16:30:00.000Z", "Not/AZone")).toBe(
      "2026-01-02",
    );
  });

  it("handles US DST spring-forward dates", () => {
    // 2026-03-08T04:30Z is still Mar 7 in New York (EST before spring forward).
    expect(
      workDateInTimezone("2026-03-08T04:30:00.000Z", "America/New_York"),
    ).toBe("2026-03-07");
    // After the jump (EDT, UTC-4): 2026-03-08T12:00Z is Mar 8 morning in NY.
    expect(
      workDateInTimezone("2026-03-08T12:00:00.000Z", "America/New_York"),
    ).toBe("2026-03-08");
  });

  it("returns empty string for invalid instants", () => {
    expect(workDateInTimezone("nope", "Asia/Manila")).toBe("");
  });
});

describe("zonedWallTimeToInstant", () => {
  it("converts Manila wall time to UTC", () => {
    const d = zonedWallTimeToInstant("2026-01-05", "08:00", "Asia/Manila");
    expect(d?.toISOString()).toBe("2026-01-05T00:00:00.000Z");
  });

  it("converts New York wall time respecting DST", () => {
    // Winter EST (UTC-5): 09:00 -> 14:00Z
    expect(
      zonedWallTimeToInstant(
        "2026-01-05",
        "09:00",
        "America/New_York",
      )?.toISOString(),
    ).toBe("2026-01-05T14:00:00.000Z");
    // Summer EDT (UTC-4): 09:00 -> 13:00Z
    expect(
      zonedWallTimeToInstant(
        "2026-07-01",
        "09:00",
        "America/New_York",
      )?.toISOString(),
    ).toBe("2026-07-01T13:00:00.000Z");
    // DST transition day after the jump: 09:00 EDT -> 13:00Z
    expect(
      zonedWallTimeToInstant(
        "2026-03-08",
        "09:00",
        "America/New_York",
      )?.toISOString(),
    ).toBe("2026-03-08T13:00:00.000Z");
  });

  it("returns null for malformed input", () => {
    expect(
      zonedWallTimeToInstant("2026/01/05", "08:00", "Asia/Manila"),
    ).toBeNull();
    expect(
      zonedWallTimeToInstant("2026-01-05", "8am", "Asia/Manila"),
    ).toBeNull();
  });
});
