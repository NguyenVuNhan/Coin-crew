import type { ContractLoanRateView } from '@cc/core';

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

export function microToInput(micro: number): string {
  const pct = micro / 10_000;
  return Math.round(pct * 100) % 10 !== 0 ? pct.toFixed(2) : pct.toFixed(1);
}

export function latestLoanRate(rates: ContractLoanRateView[]): ContractLoanRateView | null {
  if (rates.length === 0) return null;
  return rates.reduce((best, r) => (r.fromDate >= best.fromDate ? r : best), rates[0]!);
}
