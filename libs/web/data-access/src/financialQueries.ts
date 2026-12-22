import type { QueryClient } from '@tanstack/react-query';
import { LOANS_KEY } from './contractLoans';
import { WALLETS_KEY } from './personal';
import {
  PERSONAL_BUDGETS_KEY,
  PERSONAL_ENTRY_KEY,
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from './personalMoney';
import { RESERVATIONS_KEY } from './reservations';
import { DEPOSITS_KEY } from './termDeposits';

/** Invalidate every filtered view because one write can change multiple wallets and purposes. */
export async function invalidateFinancialQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    WALLETS_KEY,
    DEPOSITS_KEY,
    RESERVATIONS_KEY,
    LOANS_KEY,
    PERSONAL_SUMMARY_KEY,
    PERSONAL_LIST_KEY,
    PERSONAL_ENTRY_KEY,
    PERSONAL_REPORT_KEY,
    PERSONAL_BUDGETS_KEY,
    PERSONAL_HOLDINGS_KEY,
    ['me', 'personal', 'allocation'],
  ].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
