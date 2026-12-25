import {
  addMonthsClamped, clampedDate, daysInMonth, parts, toDayNum, type LoanObligationView, type LoanRepaymentTerms, type ObligationInput,
} from '@cc/core';
import type { ReadinessInput } from './loanReadiness';

/** 50 years, longer than any bank loan. */
export const MAX_LOAN_MONTHS = 600;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Suggested targets are rounded up to a whole 1,000₫. */
const TARGET_STEP = 1_000n;

export interface LoanDuePlanInput extends LoanRepaymentTerms {
  startDate: string;
  endDate: string;
  /** Principal still owed today. */
  principal: number;
  today: string;
  /** The current schedule. Past dues and dues with payments are kept as they are. */
  saved: readonly LoanObligationView[];
}

function dueOrder(a: ObligationInput, b: ObligationInput): number {
  return a.date.localeCompare(b.date) || a.type.localeCompare(b.type);
}

function periodInterest(principal: number, rateMicro: number, days: number): number {
  const yearly = 365_000_000n;
  return Number((BigInt(principal) * BigInt(rateMicro) * BigInt(days) + yearly / 2n) / yearly);
}

/** The due day of every month after the start date, ending on the end date. `offset` counts months from the start month. */
function dueDates(startDate: string, endDate: string, dueDay: number): { date: string; offset: number }[] {
  const [year, month] = parts(startDate);
  const dates: { date: string; offset: number }[] = [];
  for (let offset = 0; ; offset++) {
    const index = year * 12 + month - 1 + offset;
    const date = clampedDate(Math.floor(index / 12), index % 12 + 1, dueDay);
    if (date >= endDate) return [...dates, { date: endDate, offset }];
    if (date > startDate) dates.push({ date, offset });
  }
}

/**
 * The full schedule for a loan: interest every month or every few months, the yearly minimum
 * principal, and whatever is left on the end date. Interest is `monthly` and principal `annual`,
 * because interest is paid from salary and principal from savings.
 */
export function planLoanDues(input: LoanDuePlanInput): ObligationInput[] {
  const { startDate, endDate, rateMicro, dueDay, minPrincipalPerYear, principal, today, saved,
    interestEveryMonths = 1 } = input;
  if (!DATE.test(startDate) || !DATE.test(endDate) || endDate <= startDate || endDate <= today ||
      endDate > addMonthsClamped(startDate, MAX_LOAN_MONTHS) || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31 ||
      !Number.isInteger(interestEveryMonths) || interestEveryMonths < 1 || interestEveryMonths > 12 ||
      ![rateMicro, minPrincipalPerYear, principal].every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new RangeError('Invalid loan terms');
  }

  const kept = saved.filter((row) => row.date <= today || row.paidPrincipal > 0 || row.paidInterest > 0);
  const keptAnnual = kept.filter((row) => row.type === 'annual').sort(dueOrder);
  const keptInterest = kept.filter((row) => row.type === 'monthly').map((row) => row.date).sort();
  const keptInterestMonths = new Set(keptInterest.map((date) => date.slice(0, 7)));
  const rows: ObligationInput[] = kept.map(({ type, date, principal, interest }) => ({ type, date, principal, interest }));

  let balance = principal;
  let nextKept = 0;
  // Principal still due on a kept row leaves the balance on that row's date.
  function applyKept(through: string) {
    for (let row = keptAnnual[nextKept]; row && row.date <= through; row = keptAnnual[++nextKept]) {
      balance = Math.max(0, balance - Math.max(0, row.principal - row.paidPrincipal));
    }
  }

  applyKept(today);
  let previous = startDate;
  let yearStart = startDate;
  let accrued = 0;
  dueDates(startDate, endDate, dueDay).forEach(({ date, offset }, index) => {
    const onEndDate = date === endDate;
    const paysInterest = onEndDate || interestEveryMonths === 1 || (offset > 0 && offset % interestEveryMonths === 0);
    // With longer intervals the yearly principal falls on an interest date, so both are paid together.
    const yearly = interestEveryMonths === 1 ? (index + 1) % 12 === 0 : offset > 0 && offset % 12 === 0;
    // A kept due already covers interest up to its date.
    const covered = keptInterest.filter((kept) => kept > previous && kept < date).at(-1);
    if (covered) {
      accrued = 0;
      previous = covered;
    }
    accrued += periodInterest(balance, rateMicro, toDayNum(date) - toDayNum(previous));
    const keptThisMonth = keptInterestMonths.has(date.slice(0, 7));
    if (date > today) {
      if (paysInterest && accrued > 0 && !keptThisMonth) rows.push({ type: 'monthly', date, principal: 0, interest: accrued });
      applyKept(date);
      const coveredByKept = keptAnnual.some((row) => row.date > yearStart && row.date <= date);
      const due = onEndDate ? balance : yearly && !coveredByKept ? Math.min(minPrincipalPerYear, balance) : 0;
      if (due > 0 && !keptAnnual.some((row) => row.date === date)) {
        rows.push({ type: 'annual', date, principal: due, interest: 0 });
        balance -= due;
      }
    }
    if (paysInterest || keptThisMonth) accrued = 0;
    if (yearly) yearStart = date;
    previous = date;
  });
  return rows.sort(dueOrder);
}

export interface MinimumTarget {
  amount: number;
  /** The first bill that falls before enough month-end savings can arrive. */
  gap: { date: string; shortfall: number } | null;
}

function monthEndsThrough(today: string, date: string): number {
  if (date < today) return 0;
  const [startYear, startMonth] = parts(today);
  const [year, month, day] = parts(date);
  return (year - startYear) * 12 + month - startMonth + (day === daysInMonth(year, month) ? 1 : 0);
}

function divideUp(value: bigint, by: bigint): bigint {
  return (value + by - 1n) / by;
}

/**
 * The lowest monthly saving that pays every annual bill on its date, using the same
 * assumptions as `planReadiness`: contributions land at month end and monthly interest
 * is paid from salary.
 */
export function minimumMonthlyTarget(input: Omit<ReadinessInput, 'monthlyTarget'>): MinimumTarget {
  const fresh = BigInt(input.freshContributions);
  let target = 0n;
  let billed = 0n;
  let gap: MinimumTarget['gap'] = null;
  const bills = input.obligations.filter((due) => due.kind === 'annual').sort((a, b) => a.date.localeCompare(b.date));
  for (const bill of bills) {
    billed += BigInt(bill.principalRemaining) + BigInt(bill.interestRemaining);
    const by = bill.date > input.today ? bill.date : input.today;
    const available = input.holdings.reduce((sum, holding) =>
      (holding.availableOn ?? input.today) <= by ? sum + BigInt(holding.amount) : sum, 0n);
    const needed = billed - available;
    if (needed <= 0n) continue;
    const months = BigInt(monthEndsThrough(input.today, by));
    if (months === 0n) {
      gap ??= { date: bill.date, shortfall: Number(needed) };
      continue;
    }
    // Money already saved this month counts toward this month's target, but not toward later ones.
    const fromLaterMonths = months > 1n ? divideUp(needed, months - 1n) : null;
    const required = fromLaterMonths !== null && fromLaterMonths <= fresh
      ? fromLaterMonths : divideUp(needed + fresh, months);
    if (required > target) target = required;
  }
  return { amount: Number(divideUp(target, TARGET_STEP) * TARGET_STEP), gap };
}
