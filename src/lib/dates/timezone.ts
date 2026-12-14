/** Organization timezone helpers. WorkTrack defaults to Asia/Manila. */

export const DEFAULT_TIMEZONE = "Asia/Manila";

export function normalizeTimezone(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/** Format an instant (ISO string or Date) in the organization timezone. */
export function formatDateTimeInTimezone(
  value: string | Date,
  timezone: string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: normalizeTimezone(timezone),
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...options,
  }).format(date);
}

/**
 * Calendar date (YYYY-MM-DD) of an instant in the given timezone — the
 * "work date" used for attendance. Display/default logic only: the database
 * computes the authoritative work date for clock-in using the same rule.
 */
export function workDateInTimezone(instant: Date | string, timezone?: string | null): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: normalizeTimezone(timezone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function todayInTimezone(timezone?: string | null, now: Date = new Date()): string {
  return workDateInTimezone(now, timezone);
}

export function formatDate(value: string | Date, timezone?: string | null): string {
  return formatDateTimeInTimezone(value, timezone, {
    hour: undefined,
    minute: undefined,
  });
}
