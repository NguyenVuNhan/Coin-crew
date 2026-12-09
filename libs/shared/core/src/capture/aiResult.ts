/** One item read by an AI provider (#121 §5 R3). Fields of the wrong type are null. */
export interface AiCaptureResult {
  i: number;
  amount: string | null;
  currency: string | null;
  direction: 'out' | 'in' | null;
  merchant: string | null;
  occurred_at: string | null;
  account_last4: string | null;
  not_payment: boolean;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

/**
 * Check a provider's JSON answer by hand (zod is not a dependency here).
 * Accepts `{"items":[...]}` or a bare array. Entries with a missing, out-of-range or
 * duplicate `i` are dropped. Anything that is not JSON gives an empty map.
 */
export function parseAiCaptureResults(text: string, count: number): Map<number, AiCaptureResult> {
  const out = new Map<number, AiCaptureResult>();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return out;
  }
  const list: unknown =
    Array.isArray(data) ? data : data && typeof data === 'object' ? (data as { items?: unknown }).items : null;
  if (!Array.isArray(list)) return out;

  const dupes = new Set<number>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const i = e.i;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= count) continue;
    if (out.has(i) || dupes.has(i)) {
      out.delete(i);
      dupes.add(i);
      continue;
    }
    const last4 = str(e.account_last4);
    out.set(i, {
      i,
      amount: str(e.amount),
      currency: str(e.currency),
      direction: e.direction === 'out' || e.direction === 'in' ? e.direction : null,
      merchant: str(e.merchant),
      occurred_at: str(e.occurred_at),
      account_last4: last4 !== null && /^\d{4}$/.test(last4) ? last4 : null,
      not_payment: e.not_payment === true,
    });
  }
  return out;
}
