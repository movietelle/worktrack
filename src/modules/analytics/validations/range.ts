import { z } from "zod";
import { shiftWorkDate } from "../calculations";

export const MAX_ANALYTICS_RANGE_DAYS = 366;

const workDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");

function coerceWorkDate(value: string | undefined, fallback: string): string {
  const parsed = workDateSchema.safeParse(value?.trim());
  return parsed.success ? parsed.data : fallback;
}

/** Clamp untrusted query params to a safe inclusive work-date window. */
export function parseAnalyticsDateRange(
  raw: { from?: string; to?: string },
  todayWorkDate: string,
): { from: string; to: string } {
  const defaultTo = todayWorkDate;
  const defaultFrom = shiftWorkDate(todayWorkDate, -29);

  let to = coerceWorkDate(raw.to, defaultTo);
  let from = coerceWorkDate(raw.from, defaultFrom);

  if (to > todayWorkDate) to = todayWorkDate;
  if (from > to) from = shiftWorkDate(to, -29);

  const earliestAllowed = shiftWorkDate(to, -(MAX_ANALYTICS_RANGE_DAYS - 1));
  if (from < earliestAllowed) from = earliestAllowed;

  return { from, to };
}