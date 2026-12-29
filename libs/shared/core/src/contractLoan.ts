/**
 * Contract (bank) loans — rates, interest dates, period interest and loan state.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §4–§5.
 *
 * Interest follows Circular 14/2017/TT-NHNN: it accrues daily on the end-of-day
 * outstanding principal at that day's rate, year = 365 days. A period's interest is
 * the exact sum, rounded once to whole ₫ (half up). Amounts are integer VND; rates are
 * stored in millionths (95_000 = 9,5%).
 */

export type LoanInterestSchedule =
  | { kind: 'weekly'; weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 }
  | { kind: 'monthly'; day: number; every?: number; anchorDate?: string } // 1..31, clamps to month end; every 1..12 (default 1); optional 'YYYY-MM-DD' anchor
  | { kind: 'yearly'; mmdd: string; every?: number } // 'MM-DD'; every 1..5 (default 1)
  | { kind: 'dates'; dates: string[]; atEnd?: boolean }; // 'YYYY-MM-DD', sorted; atEnd: true for maturity-only interest
export type LoanPrincipalMode = 'free' | 'equal' | 'annuity';
export interface LoanRateEntry {
  fromDate: string;
  partAMicro: number;
  partBMicro: number;
}
export interface LoanFeeTier {
  fromMonth: number;
  feeBps: number;
} // loan month 1-based
export interface LoanState {
  principalLeft: number;
  interestAccrued: number;
  interestOverdue: number;
  lastInterestDate: string | null;
  nextInterestDate: string | null;
  nextInterestEstimate: number;
  figureDiff: { date: string; app: number; bank: number } | null; // principal at the latest figure's date
  paidOff: boolean;
}

// ---- dates (UTC calendar days, 'YYYY-MM-DD') ----

export const DAY_MS = 86_400_000;

export function parts(date: string): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

export function toDayNum(date: string): number {
  return Math.floor(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) /
      DAY_MS,
  );
}

export function ymd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampedDate(year: number, month: number, day: number): string {
  return ymd(year, month, Math.min(day, daysInMonth(year, month)));
}
