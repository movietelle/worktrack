export function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function numOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function strOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function errorMessage(error: unknown, maxLength = 1000): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > maxLength ? `${raw.slice(0, maxLength - 1)}…` : raw;
}
