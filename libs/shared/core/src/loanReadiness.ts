import { daysInMonth, parts, toDayNum, ymd } from './contractLoan';
import { addMonthsClamped } from './termDeposits';

export interface ReadinessHolding {
  /** Liquid reserved cash or locked principal, in whole VND. */
  amount: number;
  /** Date the lot is accessible. Null means cash known to be available today. */
  availableOn: string | null;
}

export interface ReadinessObligation {
  id: string;
  kind: 'monthly' | 'annual';
  date: string;
  principalRemaining: number;
  interestRemaining: number;
}

/** Individual amounts are safe integers in whole VND. Dates are local YYYY-MM-DD. */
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
  /** Amount lacking funds on the original deadline. */
  shortfall: number;
  /** Amount still needed today for a due or overdue bill. Zero for future bills. */
  cashNeededNow: number;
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

function termWindow(today: string, start: string, deadline: string | null) {
  if (deadline === null) return { maxMonths: null, maxDays: null };
  if (deadline <= today || deadline <= start) return { maxMonths: 0, maxDays: 0 };

  let maxMonths = monthIndex(deadline) - monthIndex(start);
  if (addMonthsClamped(start, maxMonths) > deadline) maxMonths--;
  return { maxMonths, maxDays: maxMonths === 0 ? toDayNum(deadline) - toDayNum(start) : null };
}

interface ReadinessDay {
  date: string;
  available: bigint;
  dues: ReadinessObligation[];
}

function exactVnd(amount: number): bigint {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Invalid whole VND amount');
  return BigInt(amount);
}

function safeVnd(amount: bigint): number {
  const value = Number(amount);
  if (!Number.isSafeInteger(value)) throw new RangeError('VND result exceeds safe integer range');
  return value;
}

function readinessDays(input: ReadinessInput, annual: readonly ReadinessObligation[]): ReadinessDay[] {
  const days = new Map<string, ReadinessDay>();
  function dayFor(date: string): ReadinessDay {
    const existing = days.get(date);
    if (existing) return existing;
    const day = { date, available: 0n, dues: [] };
    days.set(date, day);
    return day;
  }

  dayFor(input.today);
  for (const holding of input.holdings) {
    dayFor(holding.availableOn ?? input.today).available += exactVnd(holding.amount);
  }
  for (const due of annual) dayFor(due.date).dues.push(due);
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function coverAnnual(today: string, days: readonly ReadinessDay[]): AnnualCoverage[] {
  let cash = 0n;
  let firstUnfunded = 0;
  const coverage: AnnualCoverage[] = [];
  const arrears: { row: AnnualCoverage; remaining: bigint }[] = [];
  for (const day of days) {
    cash += day.available;
    // Later receipts fund arrears before new bills. Freeze today's balance
    // for each overdue bill while future events continue consuming arrears.
    while (cash > 0n) {
      const overdue = arrears[firstUnfunded];
      if (!overdue) break;
      const catchUp = cash < overdue.remaining ? cash : overdue.remaining;
      cash -= catchUp;
      overdue.remaining -= catchUp;
      if (day.date <= today) overdue.row.cashNeededNow = safeVnd(overdue.remaining);
      if (overdue.remaining === 0n) firstUnfunded++;
    }
    for (const due of day.dues) {
      const outstanding = exactVnd(due.principalRemaining) + exactVnd(due.interestRemaining);
      const covered = cash < outstanding ? cash : outstanding;
      cash -= covered;
      const shortfall = outstanding - covered;
      const row: AnnualCoverage = {
        id: due.id,
        date: due.date,
        outstanding: safeVnd(outstanding),
        covered: safeVnd(covered),
        shortfall: safeVnd(shortfall),
        cashNeededNow: day.date <= today ? safeVnd(shortfall) : 0,
      };
      coverage.push(row);
      if (shortfall > 0n) arrears.push({ row, remaining: shortfall });
    }
  }
  return coverage;
}

function projectPayoff(
  input: ReadinessInput,
  days: readonly ReadinessDay[],
  monthlyRemaining: bigint,
  hasAnnualSchedule: boolean,
): PayoffProjection {
  const result: PayoffProjection = { readyOn: null, reason: null, projectionGap: null, payoffShortfall: null };
  if (!hasAnnualSchedule && input.outstandingPrincipal > 0) {
    return { ...result, reason: 'missing-schedule' };
  }

  let cash = 0n;
  let principal = exactVnd(input.outstandingPrincipal);
  const monthlyTarget = exactVnd(input.monthlyTarget);
  let nextMonth = monthIndex(input.today);
  let nextContribution = monthlyRemaining;

  // The payoff simulation starts today with all accessible funds and unpaid
  // bills so it can use current reserves for past deadlines.
  const todayIndex = days.findIndex((day) => day.date === input.today);
  const elapsed = days.slice(0, todayIndex + 1);
  const today: ReadinessDay = {
    date: input.today,
    available: elapsed.reduce((sum, day) => sum + day.available, 0n),
    dues: elapsed.flatMap((day) => day.dues),
  };

  function payoffMonth(): bigint | null {
    const needed = principal - cash - nextContribution;
    if (needed <= 0n) return BigInt(nextMonth);
    if (monthlyTarget === 0n) return null;
    return BigInt(nextMonth) + (needed + monthlyTarget - 1n) / monthlyTarget;
  }

  for (const day of [today, ...days.slice(todayIndex + 1)]) {
    const month = monthIndex(day.date);
    const atMonthEnd = day.date === monthEnd(month);
    const candidate = payoffMonth();
    // Jump over quiet months. On the event date itself, apply maturities and
    // contributions first, then required bills before checking readiness.
    if (candidate !== null && candidate < BigInt(month)) {
      return { ...result, readyOn: monthEnd(Number(candidate)) };
    }
    const lastContributionMonth = atMonthEnd ? month : month - 1;
    if (lastContributionMonth >= nextMonth) {
      cash += nextContribution + BigInt(lastContributionMonth - nextMonth) * monthlyTarget;
      nextMonth = lastContributionMonth + 1;
      nextContribution = monthlyTarget;
    }

    cash += day.available;
    for (const due of day.dues) {
      const principalPayment = exactVnd(due.principalRemaining);
      if (principalPayment > principal) return { ...result, reason: 'inconsistent-schedule' };
      const payment = principalPayment + exactVnd(due.interestRemaining);
      if (payment > cash) {
        return {
          ...result,
          reason: 'unfunded-annual-bill',
          projectionGap: { id: due.id, date: due.date, shortfall: safeVnd(payment - cash) },
        };
      }
      cash -= payment;
      principal -= principalPayment;
    }
    if (cash >= principal) return { ...result, readyOn: day.date };
  }

  const candidate = payoffMonth();
  if (candidate === null) {
    return { ...result, reason: 'insufficient-funds', payoffShortfall: safeVnd(principal - cash) };
  }
  if (candidate > BigInt(monthIndex('9999-12-31'))) {
    return { ...result, reason: 'projection-out-of-range' };
  }
  return { ...result, readyOn: monthEnd(Number(candidate)) };
}

/** Throws RangeError when a VND input or result cannot be expressed as a safe integer. */
export function planReadiness(input: ReadinessInput): ReadinessResult {
  const remainder = exactVnd(input.monthlyTarget) - exactVnd(input.freshContributions);
  const monthlyRemaining = remainder > 0n ? remainder : 0n;
  const annual = input.obligations
    .filter((due) => due.kind === 'annual')
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const days = readinessDays(input, annual);
  const annualGaps = coverAnnual(input.today, days);
  const latestMaturity = annualGaps.find((row) =>
    (row.date <= input.today ? row.cashNeededNow : row.shortfall) > 0)?.date ?? null;
  const projection = projectPayoff(input, days, monthlyRemaining, annual.length > 0);
  const lastAnnual = annual.at(-1);

  return {
    monthlyRemaining: safeVnd(monthlyRemaining),
    annualGaps,
    latestMaturity,
    ...termWindow(input.today, input.startDate ?? input.today, latestMaturity),
    ...projection,
    scheduleIncomplete: !lastAnnual || (projection.readyOn !== null && projection.readyOn > lastAnnual.date),
  };
}
