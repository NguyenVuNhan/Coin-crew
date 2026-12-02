import type { ExchangeRateResponse, ForeignCurrencyCode } from '@cc/core';
import { apiFetch } from './client';

/** The group's latest online rate for one currency (1 unit in VND); `rate: null` when no feed answered. */
export function fetchExchangeRate(tripId: string, currency: ForeignCurrencyCode): Promise<ExchangeRateResponse> {
  return apiFetch<ExchangeRateResponse>(
    `/api/trips/${tripId}/exchange-rate?currency=${encodeURIComponent(currency)}`,
    { tripId },
  );
}
