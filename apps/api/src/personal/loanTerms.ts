import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { personalContractLoanRates, personalContractLoans } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import type { LoanRepaymentTerms, ObligationInput } from '@cc/core';
import { planLoanDues, type LoanDuePlanInput } from '@cc/core-loans';

const MAX_RATE_MICRO = 1_000_000;

export function parseLoanTerms(value: unknown): LoanRepaymentTerms | undefined {
  if (value === undefined) return undefined;
  const { rateMicro, dueDay, minPrincipalPerYear, interestEveryMonths = 1 } = (value ?? {}) as Partial<Record<keyof LoanRepaymentTerms, unknown>>;
  const whole = (amount: unknown): amount is number => Number.isSafeInteger(amount) && (amount as number) >= 0;
  if (!whole(rateMicro) || rateMicro > MAX_RATE_MICRO || !whole(dueDay) || dueDay < 1 || dueDay > 31 ||
      !whole(interestEveryMonths) || interestEveryMonths < 1 || interestEveryMonths > 12 || !whole(minPrincipalPerYear)) {
    throw new ApiError('VALIDATION', 422, 'Invalid loan terms');
  }
  return { rateMicro, dueDay, minPrincipalPerYear, interestEveryMonths };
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

/** Saves the terms on the loan. A changed rate applies from today and earlier rates stay on record. */
export async function prepareLoanTerms(
  db: Db, userId: string, loanId: string, terms: LoanRepaymentTerms, { startDate, today }: { startDate: string; today: string },
): Promise<BatchItem<'sqlite'>[]> {
  const rates = await db.select().from(personalContractLoanRates).where(and(
    eq(personalContractLoanRates.userId, userId), eq(personalContractLoanRates.loanId, loanId)));
  const current = rates.filter((rate) => rate.fromDate <= today)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate)).at(-1);
  const items: BatchItem<'sqlite'>[] = [
    db.update(personalContractLoans).set({
      interestJson: JSON.stringify({
        kind: 'monthly', day: terms.dueDay, ...((terms.interestEveryMonths ?? 1) > 1 ? { every: terms.interestEveryMonths } : {}),
      }),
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
