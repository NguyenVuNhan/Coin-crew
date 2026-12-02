import { formatMoney, type ContractLoanRateView } from '@cc/core';

export function formatLoanRatePct(micro: number, lang: string): string {
  const pct = micro / 10_000;
  const fixed = Math.round(pct * 100) % 10 !== 0 ? pct.toFixed(2) : pct.toFixed(1);
  return lang === 'vi' ? fixed.replace('.', ',') : fixed;
}

export function parsePctToMicro(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 10_000);
}

export function microToInput(micro: number, lang?: string): string {
  const pct = micro / 10_000;
  const fixed = Math.round(pct * 100) % 10 !== 0 ? pct.toFixed(2) : pct.toFixed(1);
  return lang === 'vi' ? fixed.replace('.', ',') : fixed;
}

/** Formats VND integer with dot thousands separators for amount inputs (e.g. `2.600.000.000`). */
export function formatVndDots(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Compact rounded VND display (`≈ 4,12 tỷ`, `≈ 247 tr`) for large plan totals; pair with full `aria-label`. */
export function formatCompactVnd(amount: number, lang: string): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  if (abs >= 1_000_000_000) {
    const val = (abs / 1_000_000_000).toFixed(2);
    return lang === 'vi' ? `≈ ${sign}${val.replace('.', ',')} tỷ` : `≈ ${sign}${val}B₫`;
  }
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return lang === 'vi' ? `≈ ${sign}${val.replace('.', ',')} tr` : `≈ ${sign}${val}M₫`;
  }
  return formatMoney(amount, 'VND');
}

export function latestLoanRate(rates: ContractLoanRateView[]): ContractLoanRateView | null {
  if (rates.length === 0) return null;
  return rates.reduce((best, r) => (r.fromDate >= best.fromDate ? r : best), rates[0]!);
}
