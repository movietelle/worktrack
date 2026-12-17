import { normalizeTimezone } from "./timezone";

export interface OrganizationWorkHours {
  enforced: boolean;
  timezone: string;
  startTime: string;
  endTime: string;
  earlyMinutes: number;
}

function minutesFromPgTime(time: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function pgTimeToInputValue(time: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time.trim());
  if (!match) return "08:00";
  return `${match[1]}:${match[2]}`;
}

export function formatWorkdayTime(time: string, _timezone?: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(time.trim());
  if (!match) return time;
  const instant = new Date(
    Date.UTC(2026, 0, 1, Number(match[1]), Number(match[2]), 0),
  );
  return instant.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

export function localMinutesSinceMidnight(
  instant: Date,
  timezone: string,
): number {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (hour % 24) * 60 + minute;
}

export function isClockInAllowed(
  now: Date,
  hours: OrganizationWorkHours,
): boolean {
  if (!hours.enforced) return true;
  const nowMinutes = localMinutesSinceMidnight(now, hours.timezone);
  const startMinutes = minutesFromPgTime(hours.startTime);
  const earliest = startMinutes - hours.earlyMinutes;
  return nowMinutes >= earliest;
}

function padTimeUnit(n: number): string {
  return String(n).padStart(2, "0");
}

export function clockInOpensAtLabel(hours: OrganizationWorkHours): string {
  const startMinutes = minutesFromPgTime(hours.startTime);
  const earliest = Math.max(0, startMinutes - hours.earlyMinutes);
  const h = Math.floor(earliest / 60);
  const m = earliest % 60;
  return formatWorkdayTime(
    `${padTimeUnit(h)}:${padTimeUnit(m)}:00`,
    hours.timezone,
  );
}

export function isClockOutBeforeWorkEnd(
  now: Date,
  hours: OrganizationWorkHours,
): boolean {
  if (!hours.enforced) return false;
  const nowMinutes = localMinutesSinceMidnight(now, hours.timezone);
  const endMinutes = minutesFromPgTime(hours.endTime);
  return nowMinutes < endMinutes;
}

export function earlyClockOutConfirm(hours: OrganizationWorkHours): string {
  return `You are clocking out before the scheduled end of the workday (${formatWorkdayTime(hours.endTime, hours.timezone)}). Continue?`;
}

export function earlyClockOutNotice(hours: OrganizationWorkHours): string {
  return `You clocked out before the scheduled end of the workday (${formatWorkdayTime(hours.endTime, hours.timezone)}).`;
}

export function clockInTooEarlyMessage(hours: OrganizationWorkHours): string {
  return `Clock-in opens at ${clockInOpensAtLabel(hours)} (${hours.earlyMinutes} minutes before ${formatWorkdayTime(hours.startTime, hours.timezone)}).`;
}
