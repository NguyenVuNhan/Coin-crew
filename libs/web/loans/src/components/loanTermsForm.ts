import {
  addMonthsClamped, clampedDate, parts, shiftYearMonth,
  type ContractLoanView, type LoanHistoryPayment, type LoanInterestSchedule, type LoanObligationView, type LoanRepaymentTerms,
} from '@cc/core';
import { isValidYmd, lastProtectedInterestDate, MAX_LOAN_MONTHS, type ReadinessInput } from '@cc/core-loans';
import type { LoanReadinessResponse } from '@cc/web-data-access/contractLoans';
import { parsePctToMicro } from './loanRates';
import { parseLoanAmount } from './ManualLoanFields';

export type LoanInterestPeriod = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11' | '12' | 'end';

/** The loan details as typed. */
export interface LoanTermsText {
  endDate: string;
  rate: string;
  /** Months between interest payments ("1" to "12") or "end" for at maturity. */
  every: LoanInterestPeriod;
  /** Full YYYY-MM-DD date draft (used on Add for repeating periods, and on Edit for 2–12). */
  anchorDate: string;
  /** Numeric day string "1"–"31" (used on Edit for Monthly). */
  dueDay: string;
  /** Original day preserved when a saved anchor date was clamped to a short month end. */
  preservedDay?: number;
  minPrincipal: string;
}

export type LoanTermsError =
  | { kind: 'incomplete' }
  | { kind: 'dateRange' }
  | { kind: 'afterSettled'; date: string };

export const emptyLoanTerms: LoanTermsText = {
  endDate: '', rate: '', every: '1', anchorDate: '', dueDay: '', minPrincipal: '',
};

/** Combines readiness obligations with all history payments, including future-dated ones. */
export function mergeHistoryPayments(
  obligations: readonly LoanObligationView[],
  payments: readonly LoanHistoryPayment[],
): LoanObligationView[] {
  if (!payments.length) return [...obligations];
  const paidByDue = new Map<string, { principal: number; interest: number }>();
  for (const payment of payments) {
    if (!payment.obligationId) continue;
    const total = paidByDue.get(payment.obligationId) ?? { principal: 0, interest: 0 };
    total.principal += payment.principal;
    total.interest += payment.interest;
    paidByDue.set(payment.obligationId, total);
  }
  return obligations.map((due) => {
    const hist = paidByDue.get(due.id);
    if (!hist) return due;
    return {
      ...due,
      paidPrincipal: Math.max(due.paidPrincipal ?? 0, hist.principal),
      paidInterest: Math.max(due.paidInterest ?? 0, hist.interest),
    };
  });
}

export function isLegacyMonthlySchedule(interest: LoanInterestSchedule): boolean {
  return interest.kind === 'monthly' && interest.anchorDate === undefined;
}

export function isUnsupportedLegacySchedule(interest: LoanInterestSchedule): boolean {
  if (interest.kind === 'weekly') return true;
  if (interest.kind === 'dates' && interest.dates.length > 0 && !interest.atEnd) return true;
  if (interest.kind === 'yearly' && (interest.every ?? 1) > 1) return true;
  return false;
}

/** First date strictly after `afterDate` falling on `day` (clamped to short months). */
export function nextDateForDay(day: number, afterDate: string): string {
  const [cy, cm] = parts(afterDate);
  const sameMonth = clampedDate(cy, cm, day);
  if (sameMonth > afterDate) return sameMonth;
  const [ny, nm] = shiftYearMonth(cy, cm, 1);
  return clampedDate(ny, nm, day);
}

/** Suggests the existing planner's next monthly date using the start date's day. */
export function suggestedNextInterestDate(
  startDate: string,
  today: string,
  endDate?: string,
  lastProtected?: string | null,
): string {
  if (!isValidYmd(startDate)) return '';
  const cutoff = [startDate, today, lastProtected ?? ''].filter(isValidYmd).sort().at(-1) ?? startDate;
  const startDay = parts(startDate)[2];
  const next = nextDateForDay(startDay, cutoff);
  if (endDate && isValidYmd(endDate) && endDate > cutoff && next > endDate) return endDate;
  return next;
}

function advanceMonthlyAnchor(anchorDate: string, day: number, every: number, cutoff: string): string {
  const [ay, am] = parts(anchorDate);
  for (let k = 0; ; k++) {
    const [y, m] = shiftYearMonth(ay, am, k * every);
    const date = clampedDate(y, m, day);
    if (date > cutoff) return date;
  }
}

function nextLegacyIntervalDate(startDate: string, day: number, every: number, cutoff: string): string {
  const [sy, sm] = parts(startDate);
  for (let offset = every; ; offset += every) {
    const [y, m] = shiftYearMonth(sy, sm, offset);
    const date = clampedDate(y, m, day);
    if (date > cutoff) return date;
  }
}

export function savedLoanTerms(
  loan: ContractLoanView,
  endDate: string | null,
  today: string,
  lang: string,
  savedDues: readonly LoanObligationView[] = [],
): LoanTermsText {
  const rate = loan.rates.filter((row) => row.fromDate <= today)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate)).at(-1);
  const percent = rate ? String((rate.partAMicro + rate.partBMicro) / 10_000) : '';
  const rateText = lang === 'vi' ? percent.replace('.', ',') : percent;
  const minPrincipal = loan.minPrincipalPerYear ? String(loan.minPrincipalPerYear) : '';
  const lastProtected = lastProtectedInterestDate(savedDues, today);
  const cutoff = [loan.startDate, today, lastProtected ?? ''].filter(isValidYmd).sort().at(-1) ?? today;

  if (loan.interest.kind === 'monthly') {
    const everyNum = loan.interest.every ?? 1;
    const every = String(everyNum) as LoanInterestPeriod;
    const day = loan.interest.day;
    let anchorDate = '';
    if (loan.interest.anchorDate && isValidYmd(loan.interest.anchorDate)) {
      anchorDate = advanceMonthlyAnchor(loan.interest.anchorDate, day, everyNum, cutoff);
    } else {
      const nextSaved = [...savedDues]
        .filter((due) => due.type === 'monthly' && due.date > cutoff)
        .sort((a, b) => a.date.localeCompare(b.date))[0];
      if (nextSaved && (!endDate || nextSaved.date < endDate || everyNum === 1)) {
        anchorDate = nextSaved.date;
      } else if (everyNum === 1) {
        anchorDate = nextDateForDay(day, cutoff);
      } else if (isValidYmd(loan.startDate)) {
        anchorDate = nextLegacyIntervalDate(loan.startDate, day, everyNum, cutoff);
      }
    }
    return {
      endDate: endDate ?? '',
      rate: rateText,
      every,
      anchorDate,
      dueDay: String(day),
      preservedDay: day,
      minPrincipal,
    };
  }

  if (loan.interest.kind === 'yearly' && (loan.interest.every ?? 1) === 1) {
    const [mm = 1, dd = 1] = loan.interest.mmdd.split('-').map(Number);
    const [cy] = parts(cutoff);
    let anchorDate = clampedDate(cy, mm, dd);
    if (anchorDate <= cutoff) anchorDate = clampedDate(cy + 1, mm, dd);
    return {
      endDate: endDate ?? '',
      rate: rateText,
      every: '12',
      anchorDate,
      dueDay: String(dd),
      preservedDay: dd,
      minPrincipal,
    };
  }

  if (loan.interest.kind === 'dates' && loan.interest.atEnd === true) {
    return {
      endDate: endDate ?? '',
      rate: rateText,
      every: 'end',
      anchorDate: '',
      dueDay: '',
      minPrincipal,
    };
  }

  return {
    endDate: endDate ?? '',
    rate: rateText,
    every: '1',
    anchorDate: '',
    dueDay: '',
    minPrincipal,
  };
}

/** Handles switching between interest periods while keeping/restoring the date draft per spec. */
export function switchInterestPeriod(
  current: LoanTermsText,
  nextEvery: LoanInterestPeriod,
  ctx: { isEdit: boolean; startDate: string; today: string; lastProtected: string | null },
): LoanTermsText {
  if (nextEvery === current.every) return current;
  if (nextEvery === 'end') return { ...current, every: 'end' };

  const cutoff = [ctx.startDate, ctx.today, ctx.lastProtected ?? ''].filter(isValidYmd).sort().at(-1) ?? ctx.today;

  if (ctx.isEdit && nextEvery === '1') {
    if (isValidYmd(current.anchorDate)) {
      const [ay, am, ad] = parts(current.anchorDate);
      const day = current.preservedDay && clampedDate(ay, am, current.preservedDay) === current.anchorDate
        ? current.preservedDay
        : ad;
      return { ...current, every: '1', dueDay: String(day), preservedDay: day };
    }
    return { ...current, every: '1' };
  }

  if (ctx.isEdit && current.every === '1') {
    if (isValidYmd(current.anchorDate)) {
      // Day was not modified while in monthly edit: restore the saved draft date.
      return { ...current, every: nextEvery };
    }
    const parsedDay = /^\d{1,2}$/.test(current.dueDay.trim()) ? Number(current.dueDay) : 0;
    if (parsedDay >= 1 && parsedDay <= 31) {
      return {
        ...current,
        every: nextEvery,
        anchorDate: nextDateForDay(parsedDay, cutoff),
        preservedDay: parsedDay,
      };
    }
    return { ...current, every: nextEvery };
  }

  if (!current.anchorDate && !ctx.isEdit) {
    const suggested = suggestedNextInterestDate(ctx.startDate, ctx.today, current.endDate, ctx.lastProtected);
    return { ...current, every: nextEvery, anchorDate: suggested };
  }

  return { ...current, every: nextEvery };
}

export function validateAndParseLoanTerms(
  text: LoanTermsText,
  ctx: {
    startDate: string;
    today: string;
    isEdit: boolean;
    lastProtected?: string | null;
    preserveLegacyMonthly?: boolean;
  },
): { terms: LoanRepaymentTerms | null; error: LoanTermsError | null } {
  const rateMicro = text.rate.trim() ? parsePctToMicro(text.rate) : null;
  const minPrincipalPerYear = text.minPrincipal.trim() ? parseLoanAmount(text.minPrincipal) : 0;
  if (rateMicro === null || minPrincipalPerYear === null ||
      !isValidYmd(ctx.startDate) || !isValidYmd(text.endDate) ||
      text.endDate <= ctx.startDate || text.endDate <= ctx.today ||
      text.endDate > addMonthsClamped(ctx.startDate, MAX_LOAN_MONTHS)) {
    return { terms: null, error: { kind: 'incomplete' } };
  }

  const lastProtected = ctx.lastProtected ?? null;
  if (text.every === 'end') {
    if (lastProtected && lastProtected > text.endDate) {
      return { terms: null, error: { kind: 'afterSettled', date: lastProtected } };
    }
    return {
      terms: { rateMicro, minPrincipalPerYear, interest: { kind: 'atEnd' } },
      error: null,
    };
  }

  const everyNum = Number(text.every);
  if (!Number.isInteger(everyNum) || everyNum < 1 || everyNum > 12) {
    return { terms: null, error: { kind: 'incomplete' } };
  }

  if (ctx.preserveLegacyMonthly) {
    const dueDay = /^\d{1,2}$/.test(text.dueDay.trim()) ? Number(text.dueDay) : 0;
    if (dueDay < 1 || dueDay > 31) return { terms: null, error: { kind: 'incomplete' } };
    return {
      terms: { rateMicro, dueDay, minPrincipalPerYear, ...(everyNum > 1 ? { interestEveryMonths: everyNum } : {}) },
      error: null,
    };
  }

  if (ctx.isEdit && everyNum === 1) {
    const dueDay = /^\d{1,2}$/.test(text.dueDay.trim()) ? Number(text.dueDay) : 0;
    if (dueDay < 1 || dueDay > 31) return { terms: null, error: { kind: 'incomplete' } };
    const cutoff = [ctx.startDate, ctx.today, lastProtected ?? ''].filter(isValidYmd).sort().at(-1)!;
    const anchorDate = nextDateForDay(dueDay, cutoff);
    if (anchorDate > text.endDate) return { terms: null, error: { kind: 'dateRange' } };
    return {
      terms: { rateMicro, minPrincipalPerYear, interest: { kind: 'monthly', day: dueDay, every: 1, anchorDate } },
      error: null,
    };
  }

  if (!text.anchorDate.trim()) return { terms: null, error: { kind: 'incomplete' } };
  if (!isValidYmd(text.anchorDate)) return { terms: null, error: { kind: 'dateRange' } };
  if (lastProtected && text.anchorDate <= lastProtected) {
    return { terms: null, error: { kind: 'afterSettled', date: lastProtected } };
  }
  if (text.anchorDate <= ctx.startDate || text.anchorDate <= ctx.today || text.anchorDate > text.endDate) {
    return { terms: null, error: { kind: 'dateRange' } };
  }
  const [ay, am, ad] = parts(text.anchorDate);
  const day = text.preservedDay && clampedDate(ay, am, text.preservedDay) === text.anchorDate
    ? text.preservedDay
    : ad;
  return {
    terms: { rateMicro, minPrincipalPerYear, interest: { kind: 'monthly', day, every: everyNum, anchorDate: text.anchorDate } },
    error: null,
  };
}

/** The terms once every needed detail is filled in, otherwise null. */
export function parseLoanTerms(
  text: LoanTermsText,
  startDate: string,
  today: string,
  opts: { isEdit?: boolean; lastProtected?: string | null; preserveLegacyMonthly?: boolean } = {},
): LoanRepaymentTerms | null {
  return validateAndParseLoanTerms(text, {
    startDate,
    today,
    isEdit: opts.isEdit ?? false,
    lastProtected: opts.lastProtected ?? null,
    preserveLegacyMonthly: opts.preserveLegacyMonthly ?? false,
  }).terms;
}

const unpaidPrincipal = (due: LoanObligationView) => Math.max(0, due.principal - due.paidPrincipal);

/**
 * True when the saved schedule no longer matches the loan: nothing is upcoming, it asks for more
 * than is owed, or it runs to the end date (as calculated schedules do) with a different total,
 * for example after an extra payment or a new draw.
 */
export function scheduleOutdated(overview: LoanReadinessResponse, today: string): boolean {
  if (overview.outstandingPrincipal === 0) return false;
  if (overview.futurePrincipalExceedsOutstanding || !overview.obligations.some((due) => due.date > today)) return true;
  const annual = overview.obligations.filter((due) => due.type === 'annual');
  return annual.some((due) => due.date === overview.scheduledEndDate) &&
    annual.reduce((sum, due) => sum + unpaidPrincipal(due), 0) !== overview.outstandingPrincipal;
}

export function readinessHoldings(overview: LoanReadinessResponse): ReadinessInput['holdings'] {
  return overview.holdingsByWallet.flatMap((wallet) => wallet.holdings)
    .filter((holding) => holding.availableNow || holding.availableOn !== null)
    .map(({ amount, availableOn }) => ({ amount, availableOn }));
}

export function readinessObligations(dues: readonly Omit<LoanObligationView, 'id'>[]): ReadinessInput['obligations'] {
  return dues.map((due) => ({
    id: `${due.date}:${due.type}`, kind: due.type, date: due.date,
    principalRemaining: unpaidPrincipal({ ...due, id: '' }), interestRemaining: Math.max(0, due.interest - due.paidInterest),
  }));
}
