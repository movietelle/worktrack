export function displayName(
  value: { first_name?: string | null; last_name?: string | null },
  fallback = "",
): string {
  return (
    [value.first_name, value.last_name].filter(Boolean).join(" ").trim() ||
    fallback
  );
}
