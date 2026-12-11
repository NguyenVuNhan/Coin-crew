/** Local calendar date as `YYYY-MM-DD` (never UTC). */
export function todayLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Local calendar month as `YYYY-MM` (never UTC). */
export function currentMonthLocal(now: Date = new Date()): string {
  return todayLocal(now).slice(0, 7);
}

/** `YYYY-MM-DD` → `dd/MM/yyyy`; anything else comes back as it was. */
export function formatDayMonthYear(date: string): string {
  const [y, m, d] = date.split('-');
  return y && m && d ? `${d}/${m}/${y}` : date;
}

/** `YYYY-MM-DD` → `dd/MM`; anything else comes back as it was. */
export function formatDayMonth(date: string): string {
  const [y, m, d] = date.split('-');
  return y && m && d ? `${d}/${m}` : date;
}

/** A `YYYY-MM-DD` calendar date moved by `days` (calendar arithmetic, no time zone). */
export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
