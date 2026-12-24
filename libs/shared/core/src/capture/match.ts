
export type TimeBucket = 'morning' | 'midday' | 'evening' | 'night';

export interface DupCandidate {
  kind: 'transaction' | 'item' | 'group_expense' | 'group_payment';
  id: string;
  amount: number;
  currency: string;
  walletId: string | null;
  at: string;
  hasTime: boolean;
  direction: 'out' | 'in';
}

const TIME_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

/**
 * Map an HH:MM (or HH:MM:SS) time string to a Vietnam time-of-day bucket:
 * 05–10:59 morning, 11–13:59 midday, 14–20:59 evening, else night.
 */
export function timeBucket(time: string | null): TimeBucket | null {
  if (time === null) return null;
  const trimmed = time.trim();
  const match = TIME_RE.exec(trimmed);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  if (hour >= 5 && hour <= 10) return 'morning';
  if (hour >= 11 && hour <= 13) return 'midday';
  if (hour >= 14 && hour <= 20) return 'evening';
  return 'night';
}
