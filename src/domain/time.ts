/** ISO 8601 UTC timestamp with milliseconds. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Device-local calendar date as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
