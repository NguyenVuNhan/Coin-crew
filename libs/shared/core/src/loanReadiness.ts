import { daysInMonth, parts, toDayNum, ymd } from './contractLoan';
import { addMonthsClamped } from './termDeposits';

export interface ReadinessHolding {
  /** Liquid reserved cash or locked principal, in whole VND. */
  amount: number;
  /** Null for liquid cash. Locked principal uses its maturity date. */
  availableOn: string | null;
}

export interface ReadinessObligation {
  id: string;
  kind: 'monthly' | 'annual';
  date: string;
  principalRemaining: number;
  interestRemaining: number;
}

/** Amounts and their totals fit safe integers in whole VND. Dates are local YYYY-MM-DD. */
export interface ReadinessInput {
  today: string;
  /** Selected deposit start date, defaulting to today. */
  startDate?: string;
  outstandingPrincipal: number;
  monthlyTarget: number;
  /** Net fresh contribution credit for the month containing today. */
  freshContributions: number;
  holdings: readonly ReadinessHolding[];
  obligations: readonly ReadinessObligation[];
}

export interface AnnualCoverage {
  id: string;
  date: string;
  outstanding: number;
  covered: number;
  shortfall: number;
}

export type ReadinessReason =
  | 'missing-schedule'
  | 'unfunded-annual-bill'
  | 'insufficient-funds'
  | 'inconsistent-schedule'
  | 'projection-out-of-range';

interface PayoffProjection {
  readyOn: string | null;
  reason: ReadinessReason | null;
  projectionGap: Pick<AnnualCoverage, 'id' | 'date' | 'shortfall'> | null;
  payoffShortfall: number | null;
}

export interface ReadinessResult extends PayoffProjection {
  monthlyRemaining: number;
  annualGaps: AnnualCoverage[];
  latestMaturity: string | null;
  maxMonths: number | null;
  /** Calendar days for a sub-month window, including zero for an overdue cutoff. */
  maxDays: number | null;
  /** Annual schedule missing or the estimate extends past its last entered row. */
  scheduleIncomplete: boolean;
}

function monthIndex(date: string): number {
  const [year, month] = parts(date);
  return year * 12 + month - 1;
}

function monthEnd(index: number): string {
  const year = Math.floor(index / 12);
  const month = index % 12 + 1;
  return ymd(year, month, daysInMonth(year, month));
}

function termWindow(start: string, deadline: string | null) {
  if (deadline === null) return { maxMonths: null, maxDays: null };
  if (deadline <= start) return { maxMonths: 0, maxDays: 0 };

  let maxMonths = monthIndex(deadline) - monthIndex(start);
  if (addMonthsClamped(start, maxMonths) > deadline) maxMonths--;
  return { maxMonths, maxDays: maxMonths === 0 ? toDayNum(deadline) - toDayNum(start) : null };
}

interface ReadinessDay {
  date: string;
  available: number;
  dues: ReadinessObligation[];
}

function readinessDays(input: ReadinessInput, annual: readonly ReadinessObligation[]): ReadinessDay[] {
  const days = new Map<string, ReadinessDay>();
  function dayFor(date: string | null): ReadinessDay {
    // An overdue bill needs funding today. Keep its original deadline in the result.
    const effectiveDate = date !== null && date > input.today ? date : input.today;
    const existing = days.get(effectiveDate);
    if (existing) return existing;
    const day = { date: effectiveDate, available: 0, dues: [] };
    days.set(effectiveDate, day);
    return day;
  }

  dayFor(input.today);
  for (const holding of input.holdings) dayFor(holding.availableOn).available += holding.amount;
  for (const due of annual) dayFor(due.date).dues.push(due);
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function coverAnnual(days: readonly ReadinessDay[]): AnnualCoverage[] {
  let cash = 0;
  const coverage: AnnualCoverage[] = [];
  for (const day of days) {
    cash += day.available;
    for (const due of day.dues) {
      const outstanding = due.principalRemaining + due.interestRemaining;
      const covered = Math.min(cash, outstanding);
      cash -= covered;
      coverage.push({ id: due.id, date: due.date, outstanding, covered, shortfall: outstanding - covered });
    }
  }
  return coverage;
}

function projectPayoff(
  input: ReadinessInput,
  days: readonly ReadinessDay[],
  monthlyRemaining: number,
  hasAnnualSchedule: boolean,
): PayoffProjection {
  const result: PayoffProjection = { readyOn: null, reason: null, projectionGap: null, payoffShortfall: null };
  if (!hasAnnualSchedule && input.outstandingPrincipal > 0) {
    return { ...result, reason: 'missing-schedule' };
  }

  let cash = 0;
  let principal = input.outstandingPrincipal;
  let nextMonth = monthIndex(input.today);
  let nextContribution = monthlyRemaining;

  function payoffMonth(): number {
    const needed = principal - cash;
    if (needed <= nextContribution) return nextMonth;
    if (input.monthlyTarget === 0) return Number.POSITIVE_INFINITY;
    return nextMonth + Math.ceil((needed - nextContribution) / input.monthlyTarget);
  }

  for (const day of days) {
    const month = monthIndex(day.date);
    const atMonthEnd = day.date === monthEnd(month);
    const candidate = payoffMonth();
    // Jump over quiet months. On the event date itself, apply maturities and
    // contributions first, then required bills before checking readiness.
    if (candidate < month) return { ...result, readyOn: monthEnd(candidate) };
    const lastContributionMonth = atMonthEnd ? month : month - 1;
    if (lastContributionMonth >= nextMonth) {
      cash += nextContribution + (lastContributionMonth - nextMonth) * input.monthlyTarget;
      nextMonth = lastContributionMonth + 1;
      nextContribution = input.monthlyTarget;
    }

    cash += day.available;
    for (const due of day.dues) {
      if (due.principalRemaining > principal) return { ...result, reason: 'inconsistent-schedule' };
      const payment = due.principalRemaining + due.interestRemaining;
      if (payment > cash) {
        return {
          ...result,
          reason: 'unfunded-annual-bill',
          projectionGap: { id: due.id, date: due.date, shortfall: payment - cash },
        };
      }
      cash -= payment;
      principal -= due.principalRemaining;
    }
    if (cash >= principal) return { ...result, readyOn: day.date };
  }

  const candidate = payoffMonth();
  if (!Number.isFinite(candidate)) {
    return { ...result, reason: 'insufficient-funds', payoffShortfall: principal - cash };
  }
  if (candidate > monthIndex('9999-12-31')) return { ...result, reason: 'projection-out-of-range' };
  return { ...result, readyOn: monthEnd(candidate) };
}

export function planReadiness(input: ReadinessInput): ReadinessResult {
  const monthlyRemaining = Math.max(0, input.monthlyTarget - input.freshContributions);
  const annual = input.obligations
    .filter((due) => due.kind === 'annual')
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const days = readinessDays(input, annual);
  const annualGaps = coverAnnual(days);
  const latestMaturity = annualGaps.find((row) => row.shortfall > 0)?.date ?? null;
  const start = input.startDate && input.startDate > input.today ? input.startDate : input.today;
  const projection = projectPayoff(input, days, monthlyRemaining, annual.length > 0);
  const lastAnnual = annual.at(-1);

  return {
    monthlyRemaining,
    annualGaps,
    latestMaturity,
    ...termWindow(start, latestMaturity),
    ...projection,
    scheduleIncomplete: !lastAnnual || (projection.readyOn !== null && projection.readyOn > lastAnnual.date),
  };
}
