import { describe, expect, it } from "vitest";
import { clientIpFromHeaders } from "@/lib/request-ip";

describe("clientIpFromHeaders", () => {
  it("uses the first x-forwarded-for address", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.1, 10.0.0.1",
    });
    expect(clientIpFromHeaders(headers)).toBe("203.0.113.1");
  });

  it("falls back to x-real-ip", () => {
    const headers = new Headers({ "x-real-ip": "198.51.100.2" });
    expect(clientIpFromHeaders(headers)).toBe("198.51.100.2");
  });

  it("returns undefined when no proxy headers are present", () => {
    expect(clientIpFromHeaders(new Headers())).toBeUndefined();
  });
});
