import { CURRENCIES, type CurrencyCode } from '@cc/core';

export interface AddCarry {
  amountText: string;
  currency: CurrencyCode | null;
  note: string;
  date: string | null;
}

function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CURRENCIES, value);
}

/** Reads `location.state.addCarry` safely; null when absent or malformed. */
export function readAddCarry(state: unknown): AddCarry | null {
  if (typeof state !== 'object' || state === null || !('addCarry' in state)) {
    return null;
  }
  const raw = (state as { addCarry?: unknown }).addCarry;
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.amountText !== 'string' || typeof candidate.note !== 'string') {
    return null;
  }
  if (candidate.currency !== null && !isCurrencyCode(candidate.currency)) {
    return null;
  }
  if (candidate.date !== null && typeof candidate.date !== 'string') {
    return null;
  }
  return {
    amountText: candidate.amountText,
    currency: candidate.currency,
    note: candidate.note,
    date: candidate.date,
  };
}

/** The navigation state object to pass: `{ addCarry: carry }`. */
export function addCarryState(carry: AddCarry): { addCarry: AddCarry } {
  return { addCarry: carry };
}
