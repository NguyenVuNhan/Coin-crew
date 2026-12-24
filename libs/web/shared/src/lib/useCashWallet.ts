import { useCallback, useState } from 'react';
import { startCashWallet, type WalletDetailView } from '@cc/core';

export interface UseCashWalletOptions {
  /** 'from' (buy, deposit) follows the amount until picked; 'to' (sell) starts on own cash. */
  direction: 'from' | 'to';
  /** Main wallet holding the asset or deposit. */
  ownWallet: WalletDetailView | undefined;
  /** Cash available in the main wallet. */
  ownCash: number;
  /** Active everyday wallets in the same currency, in display order. */
  everyday: { id: string; isDefault: boolean }[];
  /** Remembered everyday wallet id (from readLastWallet()). */
  lastUsedId: string | null;
  /** Current entry amount in minor units (0 when empty). */
  amount: number;
  /** Changing this resets any manual pick (e.g. when main wallet or tab changes). */
  resetKey: string;
  /** When true (editing an entry, or reservation-locked), start on initialValue and never auto-switch. */
  fixed?: boolean;
  /** Starting value when fixed is true (e.g. entry.cashWalletId ?? null). */
  initialValue?: string | null;
}

export interface UseCashWalletResult {
  /** null = own wallet cash, string = other wallet id. */
  value: string | null;
  /** True once the person picked a wallet since the last reset. */
  picked: boolean;
  /** True when auto-selection moved off own cash (so the reason line should show). */
  movedOffOwn: boolean;
  pick(next: string | null): void;
  reset(): void;
}

export function useCashWallet({
  direction,
  ownWallet,
  ownCash,
  everyday,
  lastUsedId,
  amount,
  resetKey,
  fixed = false,
  initialValue = null,
}: UseCashWalletOptions): UseCashWalletResult {
  const [manual, setManual] = useState<{
    key: string;
    picked: boolean;
    value: string | null;
  }>({ key: resetKey, picked: false, value: null });

  const isPicked = manual.key === resetKey && manual.picked;

  let value: string | null;
  let movedOffOwn = false;

  if (isPicked) {
    value = manual.value;
  } else if (fixed) {
    value = initialValue;
  } else if (direction === 'to') {
    value = null;
  } else {
    value = ownWallet
      ? startCashWallet({
          amount,
          own: { id: ownWallet.id, cash: ownCash },
          everyday,
          lastUsedId,
        })
      : null;
    movedOffOwn = value !== null;
  }

  const pick = useCallback(
    (next: string | null) => {
      setManual({ key: resetKey, picked: true, value: next });
    },
    [resetKey],
  );

  const reset = useCallback(() => {
    setManual({ key: resetKey, picked: false, value: null });
  }, [resetKey]);

  return { value, picked: isPicked, movedOffOwn, pick, reset };
}
