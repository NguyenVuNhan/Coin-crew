import type {
  CurrencyCode,
  ExchangeRateResponse,
  ForeignCurrencyCode,
  PairRateResponse,
} from '@cc/core';
import { apiFetch } from './client';

/** The group's latest online rate for one currency (1 unit in VND); `rate: null` when no feed answered. */
export function fetchExchangeRate(tripId: string, currency: ForeignCurrencyCode): Promise<ExchangeRateResponse> {
  return apiFetch<ExchangeRateResponse>(
    `/api/trips/${tripId}/exchange-rate?currency=${encodeURIComponent(currency)}`,
    { tripId },
  );
}

/** Latest online rate for one currency pair (1 `from` in `to`); `rate: null` when unavailable. */
export function fetchPairRate(from: CurrencyCode, to: CurrencyCode): Promise<PairRateResponse> {
  return apiFetch<PairRateResponse>(
    `/api/me/personal/exchange-rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
}
