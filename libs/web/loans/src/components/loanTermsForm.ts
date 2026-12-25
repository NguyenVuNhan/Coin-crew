import { addMonthsClamped, type ContractLoanView, type LoanObligationView, type LoanRepaymentTerms } from '@cc/core';
import { MAX_LOAN_MONTHS, type ReadinessInput } from '@cc/core-loans';
import type { LoanReadinessResponse } from '@cc/web-data-access/contractLoans';
import { parsePctToMicro } from './loanRates';
import { parseLoanAmount } from './ManualLoanFields';

/** The loan details as typed. */
export interface LoanTermsText {
  endDate: string;
  rate: string;
  dueDay: string;
  /** Months between interest payments, "1" to "12". */
  every: string;
  minPrincipal: string;
}

export const emptyLoanTerms: LoanTermsText = { endDate: '', rate: '', dueDay: '', every: '1', minPrincipal: '' };

export function savedLoanTerms(loan: ContractLoanView, endDate: string | null, today: string, lang: string): LoanTermsText {
  const rate = loan.rates.filter((row) => row.fromDate <= today)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate)).at(-1);
  const percent = rate ? String((rate.partAMicro + rate.partBMicro) / 10_000) : '';
  const monthly = loan.interest.kind === 'monthly' ? loan.interest : null;
  return {
    endDate: endDate ?? '',
    rate: lang === 'vi' ? percent.replace('.', ',') : percent,
    dueDay: monthly ? String(monthly.day) : '',
    every: String(monthly?.every ?? 1),
    minPrincipal: loan.minPrincipalPerYear ? String(loan.minPrincipalPerYear) : '',
  };
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The terms once every needed detail is filled in, otherwise null. */
export function parseLoanTerms(text: LoanTermsText, startDate: string, today: string): LoanRepaymentTerms | null {
  const rateMicro = text.rate.trim() ? parsePctToMicro(text.rate) : null;
  const dueDay = /^\d{1,2}$/.test(text.dueDay.trim()) ? Number(text.dueDay) : 0;
  const minPrincipalPerYear = text.minPrincipal.trim() ? parseLoanAmount(text.minPrincipal) : 0;
  if (rateMicro === null || minPrincipalPerYear === null || dueDay < 1 || dueDay > 31 ||
      !isDate(startDate) || !isDate(text.endDate) || text.endDate <= startDate || text.endDate <= today ||
      text.endDate > addMonthsClamped(startDate, MAX_LOAN_MONTHS)) return null;
  const interestEveryMonths = Number(text.every);
  return { rateMicro, dueDay, minPrincipalPerYear, ...(interestEveryMonths > 1 ? { interestEveryMonths } : {}) };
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
