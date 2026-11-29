import type { useT } from '@cc/web-i18n';
import { parseYmd } from '../budgets/budgetLabels';

/** Short date for event rows: "10/2" this year, "10/2/2027" otherwise. */
export function formatEventDate(ymd: string, currentYear: number): string {
  const [y, m, d] = parseYmd(ymd);
  return y === currentYear ? `${d}/${m}` : `${d}/${m}/${y}`;
}

export function formatEventShortDates(
  start: string,
  end: string | null,
  currentYear: number,
): string {
  const startText = formatEventDate(start, currentYear);
  if (end === null || end === start) {
    return startText;
  }
  return `${startText} \u2013 ${formatEventDate(end, currentYear)}`;
}

export function formatEventRange(
  start: string,
  end: string | null,
  opts: { currentYear: number; t: ReturnType<typeof useT> },
): string {
  const startText = formatEventDate(start, opts.currentYear);
  if (end === null) {
    return opts.t('events.openRange', { date: startText });
  }
  if (end === start) {
    return startText;
  }
  return `${startText} \u2013 ${formatEventDate(end, opts.currentYear)}`;
}
