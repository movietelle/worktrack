import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { getSlackConfig, isSlackConfigured, type SlackConfig } from "./config";

interface EmployeeFields {
  employeeName: string;
  employeeNumber?: string | null;
  timezone: string;
}

interface AdjustmentFields {
  reason: string;
  reviewerComments?: string | null;
  requestedClockIn: string | null;
  requestedClockOut: string | null;
  originalClockIn?: string | null;
  originalClockOut?: string | null;
}

export type SlackAttendanceEvent =
  | (EmployeeFields & { kind: "clock_in"; at: string; workDate: string })
  | (EmployeeFields & {
      kind: "clock_out";
      at: string;
      workDate: string;
      clockInAt?: string | null;
    })
  | (EmployeeFields & { kind: "break_start"; at: string; breakType: string })
  | (EmployeeFields & {
      kind: "break_end";
      at: string;
      breakType: string;
      breakStartedAt?: string | null;
    })
  | (EmployeeFields &
      AdjustmentFields & { kind: "adjustment_requested"; at: string })
  | (EmployeeFields &
      AdjustmentFields & {
        kind: "adjustment_approved" | "adjustment_rejected";
        at: string;
        reviewerName: string;
        reviewerNumber?: string | null;
      });

export interface SlackMessageBlock {
  type: string;
  text?: { type: string; text: string };
  elements?: Array<{ type: string; text: string }>;
}

export interface SlackMessage {
  text: string;
  blocks: SlackMessageBlock[];
}

export type SlackSendResult =
  | { status: "sent"; httpStatus: number }
  | { status: "skipped" }
  | { status: "failed"; httpStatus?: number };

export function escapeMrkdwn(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function breakLabel(breakType: string): string {
  switch (breakType) {
    case "lunch":
      return "lunch break";
    case "personal":
      return "personal break";
    default:
      return "break";
  }
}

function formatElapsed(
  start: string | null | undefined,
  end: string,
): string | null {
  if (!start) return null;
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs)
    return null;
  const minutes = Math.floor((endMs - startMs) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function formatWhen(at: string, timezone: string): string {
  return formatDateTimeInTimezone(at, timezone);
}

function adjustmentLines(event: EmployeeFields & AdjustmentFields): string[] {
  const lines: string[] = [];
  if (event.requestedClockIn) {
    lines.push(
      `Requested clock-in: ${formatWhen(event.requestedClockIn, event.timezone)}`,
    );
  }
  if (event.requestedClockOut) {
    lines.push(
      `Requested clock-out: ${formatWhen(event.requestedClockOut, event.timezone)}`,
    );
  }
  if (event.originalClockIn) {
    lines.push(
      `Original clock-in: ${formatWhen(event.originalClockIn, event.timezone)}`,
    );
  }
  if (event.originalClockOut) {
    lines.push(
      `Original clock-out: ${formatWhen(event.originalClockOut, event.timezone)}`,
    );
  }
  if (event.reason.trim())
    lines.push(`Reason: ${escapeMrkdwn(event.reason.trim())}`);
  if (event.reviewerComments?.trim()) {
    lines.push(`Reviewer note: ${escapeMrkdwn(event.reviewerComments.trim())}`);
  }
  return lines;
}

export function buildSlackMessage(event: SlackAttendanceEvent): SlackMessage {
  const name = escapeMrkdwn(event.employeeName);
  const when = formatWhen(event.at, event.timezone);
  let headline: string;
  let detailLines: string[] = [];

  switch (event.kind) {
    case "clock_in":
      headline = `*${name}* clocked in`;
      detailLines = [`Work date: ${event.workDate}`];
      break;
    case "clock_out": {
      headline = `*${name}* clocked out`;
      const elapsed = formatElapsed(event.clockInAt, event.at);
      detailLines = [
        `Work date: ${event.workDate} (${event.timezone})`,
        ...(elapsed ? [`Shift length incl. breaks: ${elapsed}`] : []),
      ];
      break;
    }
    case "break_start":
      headline = `*${name}* started a ${breakLabel(event.breakType)}`;
      break;
    case "break_end": {
      const elapsed = formatElapsed(event.breakStartedAt, event.at);
      headline = `*${name}* ended a ${breakLabel(event.breakType)}`;
      if (elapsed) detailLines = [`Break length: ${elapsed}`];
      break;
    }
    case "adjustment_requested":
      headline = `*${name}* requested a correction`;
      detailLines = adjustmentLines(event);
      break;
    case "adjustment_approved":
      headline = `*${escapeMrkdwn(event.reviewerName)}* approved a correction for *${name}*`;
      detailLines = adjustmentLines(event);
      break;
    case "adjustment_rejected":
      headline = `*${escapeMrkdwn(event.reviewerName)}* rejected a correction for *${name}*`;
      detailLines = adjustmentLines(event);
      break;
  }

  const text = `${headline.replace(/\*/g, "")} — ${when} (${event.timezone})`;
  const body = [`${headline} — ${when}`, ...detailLines].join("\n");
  const contextParts = [event.timezone];
  if (event.employeeNumber)
    contextParts.push(`Employee #${event.employeeNumber}`);
  if (
    event.kind === "adjustment_approved" ||
    event.kind === "adjustment_rejected"
  ) {
    if (event.reviewerNumber) {
      contextParts.push(`Reviewer #${event.reviewerNumber}`);
    }
  }

  return {
    text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: body } },
      {
        type: "context",
        elements: [
          { type: "mrkdwn", text: escapeMrkdwn(contextParts.join(" · ")) },
        ],
      },
    ],
  };
}

export interface SlackSendDeps {
  config?: SlackConfig;
  fetchFn?: typeof fetch;
}

const SEND_TIMEOUT_MS = 5_000;

export async function postSlackMessage(
  message: SlackMessage,
  webhookUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<SlackSendResult> {
  try {
    const response = await fetchFn(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) return { status: "failed", httpStatus: response.status };
    return { status: "sent", httpStatus: response.status };
  } catch {
    return { status: "failed" };
  }
}

export async function sendSlackNotification(
  event: SlackAttendanceEvent,
  deps: SlackSendDeps = {},
): Promise<SlackSendResult> {
  const config = deps.config ?? getSlackConfig();
  if (!isSlackConfigured(config) || !config.webhookUrl) {
    return { status: "skipped" };
  }
  return postSlackMessage(
    buildSlackMessage(event),
    config.webhookUrl,
    deps.fetchFn ?? fetch,
  );
}
