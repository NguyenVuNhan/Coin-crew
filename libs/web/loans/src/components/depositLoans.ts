import type { TermDepositInput, TermDepositView } from '@cc/core';
import { depositLinks, splitByShares, type SavingLink } from '@cc/core-loans';
import type { Lang } from '@cc/web-i18n';
import { evaluateAmountExpression } from '@cc/web-util/amountInput';

export interface DepositLoans {
  mode: 'auto' | 'typed';
  loans: { loanId: string; amountText: string }[];
}

export const NO_LOANS: DepositLoans = { mode: 'auto', loans: [] };

export const SHARE_BAR_COLORS = [
  'bg-primary',
  'bg-warning',
  'bg-avatar-2',
  'bg-avatar-3',
  'bg-avatar-4',
] as const;

export function shareColorClass(index: number): string {
  return SHARE_BAR_COLORS[index] ?? 'bg-chart-other';
}

export function parseLoanAmount(amountText: string): number | null {
  return evaluateAmountExpression(amountText.trim(), 'VND');
}

export function typedLoansSum(value: DepositLoans): number {
  let sum = 0n;
  for (const loan of value.loans) {
    const parsed = parseLoanAmount(loan.amountText);
    if (parsed !== null) sum += BigInt(parsed);
  }
  return Number(sum);
}

export function toSavingLinks(value: DepositLoans): SavingLink[] {
  if (value.loans.length === 0) return [];
  if (value.loans.length === 1 || value.mode === 'auto') {
    return value.loans.map((loan) => ({ loanId: loan.loanId, typedAmount: null }));
  }
  return value.loans.map((loan) => ({
    loanId: loan.loanId,
    typedAmount: parseLoanAmount(loan.amountText) ?? 0,
  }));
}

export function loansFromDeposit(d: TermDepositView): DepositLoans {
  const links = depositLinks(d);
  if (links.length === 0) return NO_LOANS;
  if (links.length === 1) {
    return { mode: 'auto', loans: [{ loanId: links[0]!.loanId, amountText: '' }] };
  }
  const typed = links.some((link) => link.typedAmount !== null);
  return {
    mode: typed ? 'typed' : 'auto',
    loans: links.map((link) => ({
      loanId: link.loanId,
      amountText: typed && link.typedAmount !== null ? String(link.typedAmount) : '',
    })),
  };
}

export function loansForSaveAgain(
  d: TermDepositView,
  activeLoanIds: ReadonlySet<string>,
  amount: number,
): DepositLoans {
  const allLinks = depositLinks(d);
  const active = allLinks.filter((link) => activeLoanIds.has(link.loanId));
  if (active.length === 0) return NO_LOANS;
  if (active.length === 1) {
    return { mode: 'auto', loans: [{ loanId: active[0]!.loanId, amountText: '' }] };
  }
  const wasTyped = allLinks.some((link) => link.typedAmount !== null);
  if (!wasTyped) {
    return {
      mode: 'auto',
      loans: active.map((link) => ({ loanId: link.loanId, amountText: '' })),
    };
  }
  const weights = active.map((link) => {
    const share = link.finalAmount ?? link.typedAmount ?? 0;
    return Number.isSafeInteger(share) && share > 0 ? share : 0;
  });
  let totalWeight = 0n;
  for (const w of weights) totalWeight += BigInt(w);
  const whole = Number(totalWeight);
  const cleanAmount = Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
  if (cleanAmount > 0 && totalWeight > 0n && Number.isSafeInteger(whole)) {
    const parts = splitByShares(cleanAmount, weights, whole);
    return {
      mode: 'typed',
      loans: active.map((link, index) => ({
        loanId: link.loanId,
        amountText: parts[index]! > 0 ? String(parts[index]) : '',
      })),
    };
  }
  return {
    mode: 'typed',
    loans: active.map((link) => ({ loanId: link.loanId, amountText: '' })),
  };
}

export function loansAddUp(value: DepositLoans, amount: number): boolean {
  if (value.mode === 'auto' || value.loans.length < 2) return true;
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  let sum = 0n;
  for (const loan of value.loans) {
    const parsed = parseLoanAmount(loan.amountText);
    if (parsed === null || parsed < 1) return false;
    sum += BigInt(parsed);
  }
  return sum === BigInt(amount);
}

export function loansInput(value: DepositLoans): Pick<TermDepositInput, 'loanId' | 'loans'> {
  if (value.loans.length === 0) return { loanId: null, loans: [] };
  if (value.loans.length === 1) {
    const loanId = value.loans[0]!.loanId;
    return { loanId, loans: [{ loanId }] };
  }
  const firstId = value.loans[0]!.loanId;
  if (value.mode === 'typed') {
    return {
      loanId: firstId,
      loans: value.loans.map((loan) => ({
        loanId: loan.loanId,
        amount: parseLoanAmount(loan.amountText),
      })),
    };
  }
  return {
    loanId: firstId,
    loans: value.loans.map((loan) => ({ loanId: loan.loanId })),
  };
}

export function sameLoans(a: DepositLoans, b: DepositLoans): boolean {
  if (a.loans.length !== b.loans.length) return false;
  if (a.loans.length === 0) return true;
  if (a.loans.length === 1) return a.loans[0]!.loanId === b.loans[0]!.loanId;
  if (a.mode !== b.mode) return false;
  for (let i = 0; i < a.loans.length; i++) {
    const la = a.loans[i]!;
    const lb = b.loans[i]!;
    if (la.loanId !== lb.loanId) return false;
    if (a.mode === 'typed') {
      const pa = parseLoanAmount(la.amountText);
      const pb = parseLoanAmount(lb.amountText);
      if (pa !== null || pb !== null) {
        if (pa !== pb) return false;
      } else if (la.amountText.trim() !== lb.amountText.trim()) {
        return false;
      }
    }
  }
  return true;
}

export function joinNames(names: readonly string[], lang: Lang): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0]!;
  const conjunction = lang === 'vi' ? 'và' : 'and';
  return `${names.slice(0, -1).join(', ')} ${conjunction} ${names[names.length - 1]!}`;
}
