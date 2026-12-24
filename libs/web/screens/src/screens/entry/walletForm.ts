import type { WalletKind } from '@cc/core';
import type { MessageKey } from '@cc/web-i18n/en';

export type FormKind = 'standard' | 'deposit' | 'trade';

/** What a new entry starts as in this wallet and tab. */
export function startingFormKind(
  kind: WalletKind | undefined,
  tab: 'expense' | 'income' | 'transfer',
): FormKind {
  if (tab === 'transfer') return 'standard';
  if (kind === 'investment') return 'trade';
  if (kind === 'saving' && tab === 'expense') return 'deposit';
  return 'standard';
}

export function tabLabelKey(
  kind: WalletKind | undefined,
  tab: 'expense' | 'income',
): MessageKey {
  if (kind === 'investment') {
    return tab === 'expense' ? 'personalEntry.buyTab' : 'personalEntry.sellTab';
  }
  if (kind === 'saving' && tab === 'expense') {
    return 'personalEntry.depositTab';
  }
  return tab === 'expense' ? 'personalEntry.expense' : 'personalEntry.income';
}

/** Whether saving in this wallet should be remembered as the default for the next +. */
export function remembersAsLast(kind: WalletKind | undefined): boolean {
  return kind !== 'saving' && kind !== 'investment';
}
