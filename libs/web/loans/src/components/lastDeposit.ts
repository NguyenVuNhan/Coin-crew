import { addDaysUtc, addMonthsClamped, depositDays } from '@cc/core';
import { todayLocal } from '@cc/web-util/localDate';

export interface DepositSettings {
  rateText: string;
  startDate: string;
  endDate: string;
}

/** The same term from another start: whole months when the old one was, else as many days. */
export function sameTermEnd(startDate: string, endDate: string, nextStart: string): string {
  const [sy, sm] = startDate.split('-').map(Number);
  const [ey, em] = endDate.split('-').map(Number);
  const months = (ey! - sy!) * 12 + (em! - sm!);
  return months > 0 && addMonthsClamped(startDate, months) === endDate
    ? addMonthsClamped(nextStart, months)
    : addDaysUtc(nextStart, Math.max(1, depositDays(startDate, endDate)));
}

let last: (DepositSettings & { savedOn: string }) | null = null;

/** Kept in memory only, so closing or refreshing the app forgets it. */
export function rememberDeposit(settings: DepositSettings): void {
  last = { ...settings, savedOn: todayLocal() };
}

/** The settings of the last saved deposit. On a later day the dates move to today with the same term. */
export function lastDeposit(): DepositSettings | null {
  if (!last) return null;
  const { rateText, startDate, endDate, savedOn } = last;
  const today = todayLocal();
  if (savedOn === today) return { rateText, startDate, endDate };
  return { rateText, startDate: today, endDate: sameTermEnd(startDate, endDate, today) };
}

export function forgetDeposit(): void {
  last = null;
}
