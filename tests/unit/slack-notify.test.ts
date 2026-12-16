import { describe, expect, it } from "vitest";
import { isSlackConfigured } from "@/modules/slack/config";
import {
  buildSlackMessage,
  type SlackAttendanceEvent,
  sendSlackNotification,
} from "@/modules/slack/notify";

const base = {
  employeeName: "Ana Cruz",
  employeeNumber: "EMP-001",
  timezone: "Asia/Manila",
} as const;

describe("slack config", () => {
  it("treats an unset webhook URL as not configured", () => {
    expect(isSlackConfigured({ webhookUrl: null })).toBe(false);
    expect(isSlackConfigured({ webhookUrl: "  " })).toBe(false);
  });

  it("requires a valid https URL", () => {
    expect(
      isSlackConfigured({
        webhookUrl: "https://hooks.slack.com/services/T1/B1/secret",
      }),
    ).toBe(true);
    expect(isSlackConfigured({ webhookUrl: "http://hooks.slack.com/x" })).toBe(
      false,
    );
    expect(isSlackConfigured({ webhookUrl: "not-a-url" })).toBe(false);
  });
});

describe("buildSlackMessage", () => {
  it("builds a clock-in message with the org-timezone time", () => {
    const message = buildSlackMessage({
      ...base,
      kind: "clock_in",
      at: "2026-01-05T00:02:00.000Z",
      workDate: "2026-01-05",
    });
    expect(message.text).toContain("Ana Cruz clocked in");
    expect(message.text).toContain("Asia/Manila");
    const section = message.blocks[0]?.text?.text ?? "";
    expect(section).toContain("*Ana Cruz*");
    expect(section).toContain("Work date: 2026-01-05");
  });

  it("includes shift length on clock-out", () => {
    const message = buildSlackMessage({
      ...base,
      kind: "clock_out",
      at: "2026-01-05T09:00:00.000Z",
      workDate: "2026-01-05",
      clockInAt: "2026-01-05T00:00:00.000Z",
    });
    expect(message.blocks[0]?.text?.text).toContain(
      "Shift length incl. breaks: 9h 00m",
    );
  });

  it("labels break types and break length", () => {
    const started = buildSlackMessage({
      ...base,
      kind: "break_start",
      at: "2026-01-05T04:00:00.000Z",
      breakType: "lunch",
    });
    expect(started.text).toContain("started a lunch break");

    const ended = buildSlackMessage({
      ...base,
      kind: "break_end",
      at: "2026-01-05T04:45:00.000Z",
      breakType: "lunch",
      breakStartedAt: "2026-01-05T04:00:00.000Z",
    });
    expect(ended.text).toContain("ended a lunch break");
    expect(ended.blocks[0]?.text?.text).toContain("Break length: 45m");
  });

  it("includes requested/original times and reason for corrections", () => {
    const message = buildSlackMessage({
      ...base,
      kind: "adjustment_requested",
      at: "2026-01-06T01:00:00.000Z",
      reason: "Forgot to clock in",
      requestedClockIn: "2026-01-05T00:00:00.000Z",
      requestedClockOut: null,
      originalClockIn: "2026-01-05T00:30:00.000Z",
      originalClockOut: null,
    });
    expect(message.text).toContain("requested a correction");
    const section = message.blocks[0]?.text?.text ?? "";
    expect(section).toContain("Reason: Forgot to clock in");
    expect(section).toContain("Requested clock-in:");
    expect(section).toContain("Original clock-in:");
  });

  it("names the reviewer on approve/reject", () => {
    const message = buildSlackMessage({
      ...base,
      kind: "adjustment_approved",
      reviewerName: "Maria Manager",
      reviewerNumber: "EMP-900",
      at: "2026-01-06T02:00:00.000Z",
      reason: "Forgot to clock in",
      reviewerComments: "Verified with timesheet",
      requestedClockIn: "2026-01-05T00:00:00.000Z",
      requestedClockOut: null,
    });
    expect(message.text).toContain("Maria Manager approved a correction");
    expect(message.blocks[0]?.text?.text).toContain(
      "Reviewer note: Verified with timesheet",
    );
  });

  it("escapes mrkdwn metacharacters in names and reasons", () => {
    const message = buildSlackMessage({
      ...base,
      employeeName: "A <B> & C",
      kind: "adjustment_requested",
      at: "2026-01-06T01:00:00.000Z",
      reason: "x < y & z > w",
      requestedClockIn: null,
      requestedClockOut: null,
    });
    const section = message.blocks[0]?.text?.text ?? "";
    expect(section).toContain("A &lt;B&gt; &amp; C");
    expect(section).toContain("x &lt; y &amp; z &gt; w");
  });
});

describe("sendSlackNotification", () => {
  const event: SlackAttendanceEvent = {
    ...base,
    kind: "clock_in",
    at: "2026-01-05T00:02:00.000Z",
    workDate: "2026-01-05",
  };
  const configured = {
    webhookUrl: "https://hooks.slack.com/services/T1/B1/secret",
  };

  it("skips without calling fetch when not configured", async () => {
    let called = false;
    const fetchFn = (async () => {
      called = true;
      return new Response("ok");
    }) as typeof fetch;
    const result = await sendSlackNotification(event, {
      config: { webhookUrl: null },
      fetchFn,
    });
    expect(result.status).toBe("skipped");
    expect(called).toBe(false);
  });

  it("posts the payload to the webhook URL", async () => {
    const calls: Array<[string, RequestInit]> = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const result = await sendSlackNotification(event, {
      config: configured,
      fetchFn,
    });
    expect(result).toEqual({ status: "sent", httpStatus: 200 });
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toBe(configured.webhookUrl);
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body)) as { text: string };
    expect(body.text).toContain("Ana Cruz clocked in");
  });

  it("reports failure on non-2xx without throwing", async () => {
    const fetchFn = (async () =>
      new Response("no", { status: 404 })) as typeof fetch;
    const result = await sendSlackNotification(event, {
      config: configured,
      fetchFn,
    });
    expect(result).toEqual({ status: "failed", httpStatus: 404 });
  });

  it("reports failure instead of throwing when fetch rejects", async () => {
    const fetchFn = (async () => {
      throw new Error("network down");
    }) as typeof fetch;
    const result = await sendSlackNotification(event, {
      config: configured,
      fetchFn,
    });
    expect(result.status).toBe("failed");
  });
});
