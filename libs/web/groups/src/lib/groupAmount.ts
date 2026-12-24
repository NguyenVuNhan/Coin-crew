import type { CurrencyCode } from '@cc/core';
import { CURRENCIES, parseMoney, parseVnd } from '@cc/core';
import { evaluateAmountExpression } from '@cc/web-shared/components/AmountField';

/** Group amounts keep the "180k" / "1,5tr" shorthand on top of the keypad's sums ("120000+35000"). */
export function parseGroupAmount(text: string): number | null {
  return parseVnd(text) ?? evaluateAmountExpression(text, 'VND');
}

export function sanitizeGroupAmount(raw: string): string {
  return raw.replace(/[^0-9.,+\-− kKtTrR]/g, '');
}

/** A foreign amount: "185", "61,67" or a keypad sum ("120+35"), in the currency's minor units. */
export function parseForeignAmount(text: string, currency: CurrencyCode): number | null {
  return parseMoney(text, currency) ?? evaluateAmountExpression(text, currency);
}

export function sanitizeForeignAmount(raw: string, currency: CurrencyCode): string {
  return raw.replace(CURRENCIES[currency].decimals > 0 ? /[^0-9.,+\-−]/g : /[^0-9.+\-−]/g, '');
}
