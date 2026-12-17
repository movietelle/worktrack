import { describe, expect, it } from "vitest";
import {
  isClockInAllowed,
  isClockOutBeforeWorkEnd,
  localMinutesSinceMidnight,
} from "@/lib/dates/work-hours";

const hours = {
  enforced: true,
  timezone: "Asia/Manila",
  startTime: "08:00:00",
  endTime: "17:00:00",
  earlyMinutes: 5,
};

describe("work hours", () => {
  it("allows clock-in at the early window boundary", () => {
    const at = new Date("2026-01-05T23:55:00.000Z"); // 07:55 Manila (UTC+8)
    expect(isClockInAllowed(at, hours)).toBe(true);
  });

  it("blocks clock-in before the early window", () => {
    const at = new Date("2026-01-05T23:50:00.000Z"); // 07:50 Manila
    expect(isClockInAllowed(at, hours)).toBe(false);
  });

  it("detects clock-out before workday end", () => {
    const at = new Date("2026-01-05T08:30:00.000Z"); // 16:30 Manila
    expect(isClockOutBeforeWorkEnd(at, hours)).toBe(true);
  });

  it("skips enforcement when disabled", () => {
    const early = new Date("2026-01-05T22:00:00.000Z");
    expect(isClockInAllowed(early, { ...hours, enforced: false })).toBe(true);
  });

  it("computes local minutes in org timezone", () => {
    const at = new Date("2026-01-05T00:00:00.000Z"); // 08:00 Manila
    expect(localMinutesSinceMidnight(at, "Asia/Manila")).toBe(8 * 60);
  });
});
