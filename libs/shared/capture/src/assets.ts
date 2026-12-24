import { MAX_ASSET_DECIMALS } from '@cc/core';

export const MAX_QUANTITY = 10 ** 15;

export function isValidQuantity(q: number): boolean {
  return typeof q === 'number' && Number.isSafeInteger(q) && q > 0 && q <= MAX_QUANTITY;
}

export function parseQuantity(text: string, decimals: number): number | null {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_ASSET_DECIMALS) {
    return null;
  }

  const s = text.trim();
  if (!s) return null;

  const match =
    /^(\d+)(?:,(\d+))?$/.exec(s) ??
    /^(\d{1,3}(?:\.\d{3})+)(?:,(\d+))?$/.exec(s);
  if (!match) return null;

  const whole = (match[1] ?? '').replace(/\./g, '');
  const frac = match[2] ?? '';
  if (frac.length > decimals) return null;

  const value = Number(whole + frac.padEnd(decimals, '0'));
  if (!isValidQuantity(value)) return null;
  return value;
}

/** True when the asset's unit is a numeric lot step (e.g. 0.0001 BTC) rather than a word. */
export function isLotAsset(asset: { unit: string }): boolean {
  return asset.unit === '';
}

/** Number of decimal places accepted when typing a quantity for this asset. */
export function quantityInputDecimals(asset: { unit: string; decimals: number }): number {
  return isLotAsset(asset) ? 0 : asset.decimals;
}
