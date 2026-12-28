import { addMonthsClamped, parseYmd } from '@cc/core';

export const MAX_TERM_MONTHS = 120;

export function matchingTerm(startDate: string, endDate: string | null): number | null {
  if (!endDate) return null;
  const [sy, sm] = parseYmd(startDate);
  const [ey, em] = parseYmd(endDate);
  const months = (ey - sy) * 12 + em - sm;
  return months >= 1 && months <= MAX_TERM_MONTHS && addMonthsClamped(startDate, months) === endDate
    ? months : null;
}

export function usualDepositTerms(
  deposits: readonly { startDate: string; endDate: string; createdAt?: string }[],
  max = 3,
): number[] {
  const terms = new Map<number, { count: number; latest: string }>();
  for (const { startDate, endDate } of deposits) {
    const months = matchingTerm(startDate, endDate);
    if (months === null) continue;
    const term = terms.get(months) ?? { count: 0, latest: startDate };
    term.count++;
    if (startDate > term.latest) term.latest = startDate;
    terms.set(months, term);
  }
  return [...terms]
    .sort(([, a], [, b]) => b.count - a.count || b.latest.localeCompare(a.latest))
    .slice(0, max)
    .map(([months]) => months);
}
