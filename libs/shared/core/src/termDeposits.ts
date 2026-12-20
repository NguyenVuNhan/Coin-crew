import type { TermDepositInput, TermDepositView } from './api-types';
import { clampedDate, parts, toDayNum } from './contractLoan';

/** Days before the end date the first deposit reminder goes out, until the user picks another lead. */
export const DEFAULT_DEPOSIT_REMINDER_DAYS = 5;

/** Calendar days between `startDate` and `endDate` (`YYYY-MM-DD`, UTC). */
export function depositDays(startDate: string, endDate: string): number {
  return Math.max(0, toDayNum(endDate) - toDayNum(startDate));
}

/** Simple interest in whole VND: `round(amount * rateBps * days / (10000 * 365))`. */
export function depositInterest(
  amount: number,
  rateBps: number,
  startDate: string,
  endDate: string,
): number {
  const days = depositDays(startDate, endDate);
  return Math.round((amount * rateBps * days) / (10_000 * 365));
}

/** Add `months` to a `YYYY-MM-DD` date, clamping the day to the target month's length. */
export function addMonthsClamped(date: string, months: number): string {
  const [y, m, d] = parts(date);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return clampedDate(targetYear, targetMonth, d);
}

/** Sum of `returnAmount` for `active` deposits maturing on or before `date`. */
export function depositReturnsBy(
  deposits: Pick<TermDepositView, 'endDate' | 'returnAmount' | 'status'>[],
  date: string,
): number {
  let sum = 0;
  for (const d of deposits) {
    if (d.status === 'active' && d.endDate <= date) {
      sum += d.returnAmount;
    }
  }
  return sum;
}

/** Validate a term deposit input against `today` (`YYYY-MM-DD`, VN local). Returns error message or null. */
export function validateDepositInput(i: TermDepositInput, today: string): string | null {
  if (!Number.isSafeInteger(i.amount) || i.amount <= 0) return 'Invalid amount';
  if (!Number.isSafeInteger(i.rateBps) || i.rateBps < 0 || i.rateBps > 10_000) return 'Invalid rate';
  if (i.endDate <= i.startDate) return 'End date must be after start date';
  if (i.startDate > today) return 'Start date cannot be in the future';
  if (i.fundingLots?.some((lot) => !lot.lotId || !Number.isSafeInteger(lot.amount) || lot.amount <= 0)) {
    return 'Invalid funding lot';
  }
  if ((i.fundingLots?.reduce((total, lot) => total + lot.amount, 0) ?? 0) > i.amount) {
    return 'Funding lots exceed deposit principal';
  }
  if (!Number.isSafeInteger(i.amount + depositInterest(i.amount, i.rateBps, i.startDate, i.endDate))) {
    return 'Invalid return amount';
  }
  return null;
}
