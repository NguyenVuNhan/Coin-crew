import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';

/** Format an import's inclusive date range as "16/11–29/11" or a single date "16/11". */
export function formatImportDateRange(
  firstDate: string | null,
  lastDate: string | null,
): string | null {
  if (!firstDate && !lastDate) return null;
  if (firstDate && lastDate && firstDate !== lastDate) {
    return `${formatDayMonth(firstDate)}–${formatDayMonth(lastDate)}`;
  }
  return formatDayMonth(firstDate ?? lastDate!);
}

/** Format a whole count using the app's dot-grouped thousands style (e.g. 2500 -> "2.500"). */
export function formatImportCount(value: number): string {
  const n = Math.trunc(value);
  const sign = n < 0 ? '-' : '';
  return `${sign}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}
