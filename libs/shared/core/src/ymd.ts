/**
 * Calendar arithmetic on `YYYY-MM-DD` strings, in UTC so no time zone can move the day.
 * The one home for these helpers: import them, never write a local copy (web: `@cc/core`).
 * "Today" is not here on purpose: web uses `todayLocal()`, the API uses `requestToday()`.
 */

export function parseYmd(ymd: string): [number, number, number] {
  const [y, m, d] = ymd.split('-').map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

export function formatYmd(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysInMonthUtc(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** `[year, month]` moved by whole months; month stays 1-12. */
export function shiftYearMonth(year: number, month: number, deltaMonths: number): [number, number] {
  const total = year * 12 + (month - 1) + deltaMonths;
  return [Math.floor(total / 12), (((total % 12) + 12) % 12) + 1];
}

export function addDaysUtc(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDaysUtc(from: string, to: string): number {
  const [y1, m1, d1] = parseYmd(from);
  const [y2, m2, d2] = parseYmd(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}
