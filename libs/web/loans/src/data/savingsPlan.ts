import type { UseQueryResult } from '@tanstack/react-query';
import type { LoanSavingsPlan } from '@cc/core-loans';
import type { ApiClientError } from '@cc/web-data-access/client';
import { LOANS_KEY } from '@cc/web-data-access/contractLoans';
import { useFinancialQuery } from '@cc/web-data-access/financialCommands';

export const SAVINGS_PLAN_KEY = [...LOANS_KEY, 'savings-plan'] as const;

const SAVINGS_PLAN_PATH = '/api/me/personal/loan-savings';

export function useSavingsPlan(opts?: {
  enabled?: boolean;
}): UseQueryResult<LoanSavingsPlan, ApiClientError> {
  return useFinancialQuery<LoanSavingsPlan>(SAVINGS_PLAN_KEY, SAVINGS_PLAN_PATH, opts?.enabled);
}
