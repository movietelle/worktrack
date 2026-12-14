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

export function formatDate(value: string | Date, timezone?: string | null): string {
  return formatDateTimeInTimezone(value, timezone, {
    hour: undefined,
    minute: undefined,
  });
}
