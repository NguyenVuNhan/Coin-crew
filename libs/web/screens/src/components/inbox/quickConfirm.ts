import type { InboxItemView, WalletDetailView } from '@cc/core';
import { needsPlannedReview } from './plannedReview';

export function canQuickConfirm(
  item: InboxItemView,
  walletsById: Map<string, WalletDetailView>,
): boolean {
  if (needsPlannedReview(item)) return false;
  if (item.capture != null) {
    const { draft, meta, flags } = item.capture;
    if (draft.type === null) return false;
    if (draft.amount === null || draft.amount <= 0) return false;
    if (!draft.walletId) return false;
    const wallet = walletsById.get(draft.walletId);
    if (!wallet || wallet.archived) return false;
    const currency = draft.currency ?? wallet.currency;
    if (currency !== wallet.currency) return false;
    if (draft.type === 'transfer') {
      if (!draft.toWalletId || draft.toWalletId === draft.walletId) return false;
      const toWallet = walletsById.get(draft.toWalletId);
      if (!toWallet || toWallet.archived || toWallet.currency !== wallet.currency) {
        return false;
      }
    } else if (draft.type === 'buy' || draft.type === 'sell') {
      if (wallet.kind !== 'investment') return false;
      if (!draft.assetId) return false;
      if (draft.quantity === null || draft.quantity === undefined || draft.quantity <= 0) {
        return false;
      }
    } else if (!draft.categoryId) {
      return false;
    }
    if (flags.length > 0) return false;
    if (meta.notPayment) return false;
    // Test arrivals (#121) are dismiss-only.
    if (meta.test) return false;
    return true;
  }

  const amount = item.draft?.amount ?? null;
  return amount !== null && amount > 0;
}
