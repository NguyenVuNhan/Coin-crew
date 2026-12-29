import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { personalContractLoanRates, personalContractLoans } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import { clampedDate, parts, type LoanInterestSchedule, type LoanRepaymentInterest, type LoanRepaymentTerms, type ObligationInput } from '@cc/core';
import { isValidYmd, planLoanDues, type LoanDuePlanInput } from '@cc/core-loans';

const MAX_RATE_MICRO = 1_000_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseInterestRule(value: unknown): LoanRepaymentInterest {
  if (!isPlainObject(value) || typeof value.kind !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
  }
  if (value.kind === 'atEnd') return { kind: 'atEnd' };
  if (value.kind === 'monthly') {
    const { every, anchorDate, day: rawDay } = value;
    if (typeof every !== 'number' || !Number.isInteger(every) || every < 1 || every > 12 ||
        typeof anchorDate !== 'string' || !isValidYmd(anchorDate)) {
      throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
    }
    const [ay, am, ad] = parts(anchorDate);
    const day = rawDay === undefined ? ad : rawDay;
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31 ||
        clampedDate(ay, am, day) !== anchorDate) {
      throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
    }
    return { kind: 'monthly', day, every, anchorDate };
  }
  throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
}

export function parseLoanTerms(value: unknown): LoanRepaymentTerms | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
  const { rateMicro, dueDay, minPrincipalPerYear, interestEveryMonths, interest } = value;
  const whole = (amount: unknown): amount is number => typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0;
  if (!whole(rateMicro) || rateMicro > MAX_RATE_MICRO || !whole(minPrincipalPerYear)) {
    throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
  }
  if (interest !== undefined) {
    if (dueDay !== undefined || interestEveryMonths !== undefined) {
      throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
    }
    return { rateMicro, minPrincipalPerYear, interest: parseInterestRule(interest) };
  }
  const every = interestEveryMonths === undefined ? 1 : interestEveryMonths;
  if (!whole(dueDay) || dueDay < 1 || dueDay > 31 || !whole(every) || every < 1 || every > 12) {
    throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
  }
  return { rateMicro, dueDay, minPrincipalPerYear, interestEveryMonths: every };
}

/** Rejects legacy dueDay edits against loans already using anchored, end-only, weekly, yearly or custom schedules. */
export function assertCompatibleLegacyTermsEdit(interestJson: string, terms: LoanRepaymentTerms): void {
  if (terms.interest !== undefined) return;
  let stored: unknown;
  try {
    stored = JSON.parse(interestJson);
  } catch {
    throw new ApiError('CONFLICT', 409, 'Loan schedule requires reload to edit');
  }
  if (!isPlainObject(stored)) {
    throw new ApiError('CONFLICT', 409, 'Loan schedule requires reload to edit');
  }
  if (stored.kind === 'monthly' && stored.anchorDate === undefined) return;
  if (stored.kind === 'dates' && Array.isArray(stored.dates) && stored.dates.length === 0 && !stored.atEnd) return;
  throw new ApiError('CONFLICT', 409, 'Loan schedule requires reload to edit');
}

export function duesFromTerms(
  terms: LoanRepaymentTerms, loan: Omit<LoanDuePlanInput, keyof LoanRepaymentTerms | 'endDate'> & { endDate: string | null },
): ObligationInput[] {
  const { endDate } = loan;
  if (!endDate) throw new ApiError('VALIDATION', 422, 'Loan terms need a scheduled end date');
  try {
    return planLoanDues({ ...terms, ...loan, endDate });
  } catch (error) {
    if (error instanceof RangeError) throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
    throw error;
  }
}

function interestScheduleFromTerms(terms: LoanRepaymentTerms, endDate: string): LoanInterestSchedule {
  if (terms.interest) {
    if (terms.interest.kind === 'atEnd') {
      return { kind: 'dates', dates: [endDate], atEnd: true };
    }
    const day = terms.interest.day ?? parts(terms.interest.anchorDate)[2];
    return { kind: 'monthly', day, every: terms.interest.every, anchorDate: terms.interest.anchorDate };
  }
  return {
    kind: 'monthly',
    day: terms.dueDay!,
    ...((terms.interestEveryMonths ?? 1) > 1 ? { every: terms.interestEveryMonths } : {}),
  };
}

/** Saves the terms on the loan. A changed rate applies from today and earlier rates stay on record. */
export async function prepareLoanTerms(
  db: Db, userId: string, loanId: string, terms: LoanRepaymentTerms,
  { startDate, endDate, today }: { startDate: string; endDate: string; today: string },
): Promise<BatchItem<'sqlite'>[]> {
  const rates = await db.select().from(personalContractLoanRates).where(and(
    eq(personalContractLoanRates.userId, userId), eq(personalContractLoanRates.loanId, loanId)));
  const current = rates.filter((rate) => rate.fromDate <= today)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate)).at(-1);
  const items: BatchItem<'sqlite'>[] = [
    db.update(personalContractLoans).set({
      interestJson: JSON.stringify(interestScheduleFromTerms(terms, endDate)),
      minPrincipalPerYear: terms.minPrincipalPerYear,
    }).where(and(eq(personalContractLoans.userId, userId), eq(personalContractLoans.id, loanId))),
  ];
  if (!current || current.partAMicro + current.partBMicro !== terms.rateMicro) {
    items.push(db.insert(personalContractLoanRates).values({
      id: newId(), loanId, userId, fromDate: current || startDate > today ? today : startDate,
      partAMicro: terms.rateMicro, partBMicro: 0,
    }).onConflictDoUpdate({
      target: [personalContractLoanRates.loanId, personalContractLoanRates.fromDate],
      set: { partAMicro: sql`excluded.part_a_micro`, partBMicro: 0 },
    }));
  }
  return items;
}
