export interface StartCashWalletInput {
  amount: number;
  own: { id: string; cash: number };
  /** Active everyday wallets in the same currency, in display order. */
  everyday: { id: string; isDefault: boolean }[];
  lastUsedId: string | null;
}

/**
 * Starting payer for a buy or deposit: `null` means this wallet's own cash.
 * Uses own cash when it covers the amount (or is positive at 0); otherwise falls
 * back to the last-used active everyday wallet, the default one, or the first one.
 */
export function startCashWallet(input: StartCashWalletInput): string | null {
  const { amount, own, everyday, lastUsedId } = input;
  const candidates = everyday.filter((w) => w.id !== own.id);
  if (candidates.length === 0) return null;

  const ownCovers = amount > 0 ? own.cash >= amount : own.cash > 0;
  if (ownCovers) return null;

  if (lastUsedId && candidates.some((w) => w.id === lastUsedId)) {
    return lastUsedId;
  }
  const def = candidates.find((w) => w.isDefault);
  return def ? def.id : candidates[0]!.id;
}
