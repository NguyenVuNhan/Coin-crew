import type { InboxItemView, WalletDetailView } from '@cc/core';

export function canQuickConfirm(
  item: InboxItemView,
  walletsById: Map<string, WalletDetailView>,
): boolean {
  if (item.capture != null) {
    const { draft, meta, flags } = item.capture;
    if (draft.amount === null || draft.amount <= 0) return false;
    if (!draft.walletId || !draft.categoryId) return false;
    const wallet = walletsById.get(draft.walletId);
    if (!wallet) return false;
    const currency = draft.currency ?? wallet.currency;
    if (currency !== wallet.currency) return false;
    if (flags.length > 0) return false;
    if (meta.notPayment) return false;
    // Test arrivals (#121) are dismiss-only.
    if (meta.test) return false;
    return true;
  }

  const amount = item.draft?.amount ?? null;
  return amount !== null && amount > 0;
}
