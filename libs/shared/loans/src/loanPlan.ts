import {
  addMonthsClamped, clampedDate, daysInMonth, parts, shiftYearMonth, toDayNum,
  type LoanObligationView, type LoanRepaymentInterest, type LoanRepaymentTerms, type ObligationInput,
} from '@cc/core';
import type { ReadinessInput } from './loanReadiness';

/** 50 years, longer than any bank loan. */
export const MAX_LOAN_MONTHS = 600;
const MAX_RATE_MICRO = 1_000_000;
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

export function isValidYmd(date: string): boolean {
  if (!DATE.test(date)) return false;
  const [year, month, day] = parts(date);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Latest interest due date that is through today or already has a payment. */
export function lastProtectedInterestDate(saved: readonly LoanObligationView[], today: string): string | null {
  let latest: string | null = null;
  for (const row of saved) {
    if (row.type !== 'monthly') continue;
    if (row.date <= today || row.paidPrincipal > 0 || row.paidInterest > 0) {
      if (latest === null || row.date > latest) latest = row.date;
    }
  }
  return latest;
}

/** Date from which new interest starts accruing for an anchored or end-only schedule. */
export function interestAccrualStart(input: {
  startDate: string;
  interest: LoanRepaymentInterest;
  saved: readonly LoanObligationView[];
  today: string;
}): string {
  const { startDate, interest, saved, today } = input;
  const lastProtected = lastProtectedInterestDate(saved, today);
  if (lastProtected !== null) return lastProtected > startDate ? lastProtected : startDate;
  if (interest.kind === 'atEnd') return startDate;
  const [ay, am, ad] = parts(interest.anchorDate);
  const day = interest.day ?? ad;
  const [py, pm] = shiftYearMonth(ay, am, -interest.every);
  const prev = clampedDate(py, pm, day);
  return prev > startDate ? prev : startDate;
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

function planLegacyDues(input: LoanDuePlanInput): ObligationInput[] {
  const { startDate, endDate, rateMicro, dueDay, minPrincipalPerYear, principal, today, saved,
    interestEveryMonths = 1 } = input;
  if (dueDay === undefined || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31 ||
      !Number.isInteger(interestEveryMonths) || interestEveryMonths < 1 || interestEveryMonths > 12) {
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

function planAnchoredDues(input: LoanDuePlanInput & { interest: LoanRepaymentInterest }): ObligationInput[] {
  const { startDate, endDate, rateMicro, minPrincipalPerYear, principal, today, saved, interest } = input;
  const lastProtected = lastProtectedInterestDate(saved, today);

  const interestDates: string[] = [];
  if (interest.kind === 'monthly') {
    const { every, anchorDate } = interest;
    if (!Number.isInteger(every) || every < 1 || every > 12 || !isValidYmd(anchorDate)) {
      throw new RangeError('Invalid loan terms');
    }
    const [ay, am, ad] = parts(anchorDate);
    const day = interest.day ?? ad;
    if (!Number.isInteger(day) || day < 1 || day > 31 || clampedDate(ay, am, day) !== anchorDate) {
      throw new RangeError('Invalid loan terms');
    }
    if (anchorDate <= startDate || anchorDate <= today || anchorDate > endDate) {
      throw new RangeError('Invalid loan terms');
    }
    if (lastProtected !== null && anchorDate <= lastProtected) {
      throw new RangeError('Invalid loan terms');
    }
    for (let k = 0; ; k++) {
      const [y, m] = shiftYearMonth(ay, am, k * every);
      const d = clampedDate(y, m, day);
      if (d > endDate) break;
      interestDates.push(d);
      if (d === endDate) break;
    }
    if (interestDates.at(-1)! < endDate) interestDates.push(endDate);
  } else if (interest.kind === 'atEnd') {
    if (lastProtected !== null && lastProtected > endDate) {
      throw new RangeError('Invalid loan terms');
    }
    if (lastProtected === null || lastProtected < endDate) {
      interestDates.push(endDate);
    }
  } else {
    throw new RangeError('Invalid loan terms');
  }

  const kept = saved.filter((row) =>
    row.date <= today || row.paidPrincipal > 0 || row.paidInterest > 0 ||
    (row.type === 'monthly' && lastProtected !== null && row.date <= lastProtected),
  );
  const keptAnnual = kept.filter((row) => row.type === 'annual').sort(dueOrder);
  const rows: ObligationInput[] = kept.map(({ type, date, principal, interest }) => ({ type, date, principal, interest }));

  // Build annual (principal) schedule independently of interest dates.
  const keptAnnualUnpaid = keptAnnual.reduce((sum, row) => sum + Math.max(0, row.principal - row.paidPrincipal), 0);
  let unallocated = Math.max(0, principal - keptAnnualUnpaid);
  const newAnnualRows: ObligationInput[] = [];

  if (minPrincipalPerYear > 0 && unallocated > 0) {
    const existingFutureAnnual = saved
      .filter((row) => row.type === 'annual' && row.date > today && row.date < endDate &&
        row.paidPrincipal === 0 && row.paidInterest === 0)
      .map((row) => row.date)
      .sort();

    if (existingFutureAnnual.length > 0) {
      const candidateDates = [...existingFutureAnnual];
      const [ly, lm, ld] = parts(candidateDates.at(-1)!);
      for (let k = 1; ; k++) {
        const nextDate = clampedDate(ly + k, lm, ld);
        if (nextDate >= endDate) break;
        candidateDates.push(nextDate);
      }
      for (const date of candidateDates) {
        if (keptAnnual.some((row) => row.date === date)) continue;
        const due = Math.min(minPrincipalPerYear, unallocated);
        if (due > 0) {
          newAnnualRows.push({ type: 'annual', date, principal: due, interest: 0 });
          unallocated -= due;
        }
      }
    } else {
      const [sy, sm, sd] = parts(startDate);
      let prevAnniv = startDate;
      for (let k = 1; ; k++) {
        const date = clampedDate(sy + k, sm, sd);
        if (date >= endDate) break;
        if (date > today) {
          const coveredByKept = keptAnnual.some((row) => row.date > prevAnniv && row.date <= date);
          if (!coveredByKept && !keptAnnual.some((row) => row.date === date)) {
            const due = Math.min(minPrincipalPerYear, unallocated);
            if (due > 0) {
              newAnnualRows.push({ type: 'annual', date, principal: due, interest: 0 });
              unallocated -= due;
            }
          }
        }
        prevAnniv = date;
      }
    }
  }

  if (unallocated > 0 && !keptAnnual.some((row) => row.date === endDate)) {
    newAnnualRows.push({ type: 'annual', date: endDate, principal: unallocated, interest: 0 });
  }
  rows.push(...newAnnualRows);

  // Build future principal drop timeline so interest accrual splits cleanly at principal changes.
  const overdueKeptUnpaid = keptAnnual
    .filter((row) => row.date <= today)
    .reduce((sum, row) => sum + Math.max(0, row.principal - row.paidPrincipal), 0);
  let currentBalance = Math.max(0, principal - overdueKeptUnpaid);

  const principalChanges: { date: string; delta: number }[] = [];
  for (const row of keptAnnual) {
    if (row.date <= today) continue;
    const unpaid = Math.max(0, row.principal - row.paidPrincipal);
    if (unpaid > 0) principalChanges.push({ date: row.date, delta: unpaid });
  }
  for (const row of newAnnualRows) {
    if (row.principal > 0) principalChanges.push({ date: row.date, delta: row.principal });
  }
  principalChanges.sort((a, b) => a.date.localeCompare(b.date));

  let cursor = interestAccrualStart({ startDate, interest, saved, today });
  let changeIdx = 0;
  while (changeIdx < principalChanges.length && principalChanges[changeIdx]!.date <= cursor) {
    currentBalance = Math.max(0, currentBalance - principalChanges[changeIdx]!.delta);
    changeIdx++;
  }

  const yearly = 365_000_000n;
  const rate = BigInt(rateMicro);
  for (const date of interestDates) {
    let segStart = cursor;
    let segBalance = currentBalance;
    let numerator = 0n;
    while (changeIdx < principalChanges.length && principalChanges[changeIdx]!.date < date) {
      const change = principalChanges[changeIdx]!;
      if (change.date > segStart && segBalance > 0) {
        numerator += BigInt(segBalance) * rate * BigInt(toDayNum(change.date) - toDayNum(segStart));
        segStart = change.date;
      }
      segBalance = Math.max(0, segBalance - change.delta);
      changeIdx++;
    }
    if (date > segStart && segBalance > 0) {
      numerator += BigInt(segBalance) * rate * BigInt(toDayNum(date) - toDayNum(segStart));
    }
    const interestAmount = rateMicro > 0 ? Number((numerator + yearly / 2n) / yearly) : 0;
    if (interestAmount > 0) {
      rows.push({ type: 'monthly', date, principal: 0, interest: interestAmount });
    }
    while (changeIdx < principalChanges.length && principalChanges[changeIdx]!.date <= date) {
      segBalance = Math.max(0, segBalance - principalChanges[changeIdx]!.delta);
      changeIdx++;
    }
    currentBalance = segBalance;
    cursor = date;
  }

  return rows.sort(dueOrder);
}

/**
 * The full schedule for a loan: interest every month, every few months, yearly or at maturity,
 * the yearly minimum principal, and whatever is left on the end date. Interest is `monthly`
 * and principal `annual`, because interest is paid from salary and principal from savings.
 */
export function planLoanDues(input: LoanDuePlanInput): ObligationInput[] {
  const { startDate, endDate, rateMicro, minPrincipalPerYear, principal, today } = input;
  if (!isValidYmd(startDate) || !isValidYmd(endDate) || !isValidYmd(today) ||
      endDate <= startDate || endDate <= today || endDate > addMonthsClamped(startDate, MAX_LOAN_MONTHS) ||
      ![rateMicro, minPrincipalPerYear, principal].every((value) => Number.isSafeInteger(value) && value >= 0) ||
      rateMicro > MAX_RATE_MICRO) {
    throw new RangeError('Invalid loan terms');
  }
  if (input.interest) {
    return planAnchoredDues({ ...input, interest: input.interest });
  }
  return planLegacyDues(input);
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
