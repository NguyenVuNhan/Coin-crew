import { type ExpenseFxShare, isValidVndAmount, type SplitMode } from '@cc/core';
import { computeShares, distributeWeighted, type SplitEntry, type SplitError } from './split';

export type FxSplitResult =
  | {
      ok: true;
      vndShares: { participantId: string; amount: number }[];
      fxShares: ExpenseFxShare[];
    }
  | { ok: false; error: SplitError };

/**
 * Compute synchronized VND and foreign-currency shares for any supported split mode.
 */
export function computeFxShares(
  totalVnd: number,
  fxAmount: number,
  mode: SplitMode,
  entries: SplitEntry[],
): FxSplitResult {
  if (!isValidVndAmount(totalVnd) || !isValidVndAmount(fxAmount)) {
    return { ok: false, error: 'INVALID_AMOUNT' };
  }

  if (mode === 'equal' || mode === 'percent' || mode === 'shares') {
    const vndRes = computeShares(totalVnd, mode, entries);
    if (!vndRes.ok) return vndRes;
    const fxRes = computeShares(fxAmount, mode, entries);
    if (!fxRes.ok) return fxRes;
    return {
      ok: true,
      vndShares: vndRes.shares,
      fxShares: fxRes.shares.map((s) => ({ participantId: s.participantId, amount: s.amount })),
    };
  }

  const fxRes = computeShares(fxAmount, mode, entries);
  if (!fxRes.ok) return fxRes;

  const weights = fxRes.shares.map((s) => s.amount);
  const vndAmounts = distributeWeighted(totalVnd, weights);
  return {
    ok: true,
    vndShares: fxRes.shares.map((s, i) => ({ participantId: s.participantId, amount: vndAmounts[i]! })),
    fxShares: fxRes.shares.map((s, i) => ({
      participantId: s.participantId,
      amount: s.amount,
      inputValue: entries[i]!.value,
    })),
  };
}
