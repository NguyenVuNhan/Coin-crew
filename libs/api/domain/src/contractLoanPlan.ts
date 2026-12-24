/**
 * Contract (bank) loans — shared loan-with-state shape and stressed interest cover target.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §7.
 */

import { type ContractLoanTerms, interestDates, periodInterest } from './contractLoan';
import { clampedDate, type LoanState, parts } from '@cc/core';

export interface LoanWithState {
  id: string;
  terms: ContractLoanTerms;
  state: LoanState;
}

function addMonths(ymdStr: string, months: number): string {
  const [y, m, d] = parts(ymdStr);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return clampedDate(ny, nm, d);
}

/**
 * Total interest due across `loans` over the next `months` months from `today`,
 * computed on today's principal with each loan's rate raised by `stressMicro`.
 */
export function coverTarget(
  loans: LoanWithState[],
  today: string,
  months: number,
  stressMicro: number,
): number {
  if (months <= 0) return 0;
  const toDate = addMonths(today, months);
  let total = 0;

  for (const { terms: t, state } of loans) {
    if (state.paidOff || state.principalLeft <= 0 || today >= t.endDate) continue;
    const horizon = toDate < t.endDate ? toDate : t.endDate;
    const dates = interestDates(t, today, horizon);
    if (t.endDate <= toDate && t.endDate > today && dates.at(-1) !== t.endDate) {
      dates.push(t.endDate);
    }
    if (dates.length === 0) continue;

    const tEff: ContractLoanTerms =
      stressMicro !== 0
        ? { ...t, rates: t.rates.map((r) => ({ ...r, partBMicro: r.partBMicro + stressMicro })) }
        : t;

    let prevDate = state.lastInterestDate ?? t.startDate;
    for (const d of dates) {
      total += periodInterest(
        tEff,
        [{ date: prevDate, principalLeft: state.principalLeft }],
        prevDate,
        d,
      );
      prevDate = d;
    }
  }

  return total;
}
