/** Organization timezone helpers. WorkTrack defaults to Asia/Manila. */

export const DEFAULT_TIMEZONE = "Asia/Manila";

/**
 * Intl.DateTimeFormat construction (plus timezone validation) is far more
 * expensive than formatting itself, and tables format dozens of cells per
 * request with the same few locale/timezone/option combinations. Cache both
 * the validation result and the formatters; the caches are bounded by the
 * small set of combinations callers actually use.
 */
const validTimezones = new Set<string>();
const formatterCache = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTERS = 64;

function getFormatter(
  locale: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let formatter = formatterCache.get(key);
  if (!formatter) {
    if (formatterCache.size >= MAX_FORMATTERS) formatterCache.clear();
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    formatterCache.set(key, formatter);
  }
  return formatter;
}

export function normalizeTimezone(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_TIMEZONE;
  if (validTimezones.has(raw)) return raw;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: raw }).format(new Date(0));
    validTimezones.add(raw);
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
  return getFormatter("en-PH", normalizeTimezone(timezone), {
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
export function workDateInTimezone(
  instant: Date | string,
  timezone?: string | null,
): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  const parts = getFormatter("en-CA", normalizeTimezone(timezone), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function todayInTimezone(
  timezone?: string | null,
  now: Date = new Date(),
): string {
  return workDateInTimezone(now, timezone);
}

/** Offset (ms) of `timezone` from UTC at the given instant (negative west of UTC). */
function timezoneOffsetMs(timezone: string, instant: Date): number {
  const parts = getFormatter("en-US", timezone, {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUTC = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return asUTC - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Convert a wall-clock date+time in `timezone` (e.g. from form inputs) to the
 * corresponding UTC instant. Handles DST by iterating the offset once.
 * Returns null for invalid input.
 */
export function zonedWallTimeToInstant(
  date: string,
  time: string,
  timezone?: string | null,
): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!dm || !tm) return null;
  const tz = normalizeTimezone(timezone);
  const wallAsUTC = Date.UTC(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    Number(tm[1]),
    Number(tm[2]),
    Number(tm[3] ?? 0),
  );
  if (Number.isNaN(wallAsUTC)) return null;
  let utc = wallAsUTC - timezoneOffsetMs(tz, new Date(wallAsUTC));
  const refined = wallAsUTC - timezoneOffsetMs(tz, new Date(utc));
  if (refined !== utc) utc = refined;
  const result = new Date(utc);
  return Number.isNaN(result.getTime()) ? null : result;
}

export function formatDate(
  value: string | Date,
  timezone?: string | null,
): string {
  return formatDateTimeInTimezone(value, timezone, {
    hour: undefined,
    minute: undefined,
  });
}
