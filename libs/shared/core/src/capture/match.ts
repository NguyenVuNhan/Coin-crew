import { foldVi } from './tokens';

export type TimeBucket = 'morning' | 'midday' | 'evening' | 'night';

export interface MemoryRow {
  bucket: TimeBucket;
  categoryId: string | null;
  walletId: string | null;
  count: number;
}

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

export const DUP_DAY_WINDOW_MS = 86_400_000;
export const DUP_TIME_WINDOW_MS = 600_000;

const TRAILING_LOCATION_WORDS = [
  'TP HO CHI MINH',
  'HO CHI MINH',
  'CHI NHANH',
  'HAI PHONG',
  'CAN THO',
  'DA NANG',
  'THU DUC',
  'VIET NAM',
  'HA NOI',
  'TP HCM',
  'TP HN',
  'DANANG',
  'SAIGON',
  'HANOI',
  'BRANCH',
  'HCMC',
  'HCM',
  'SGP',
  'HN',
  'VN',
  'DN',
  'HP',
  'CT',
  'SG',
  'CN',
];

/**
 * Normalise a merchant string into a stable lookup key:
 * upper-cased, ASCII-folded, with digit runs, '*', trailing branch suffixes
 * (' - ...'), and trailing city/branch words removed.
 */
export function merchantKey(s: string): string {
  let key = foldVi(s).toUpperCase();
  key = key.replace(/\s+-\s+.*$/, '');
  key = key.replace(/\*+/g, ' ').replace(/\d+/g, ' ');
  key = key.replace(/\s+/g, ' ').trim();

  let changed = true;
  while (changed) {
    changed = false;
    for (const word of TRAILING_LOCATION_WORDS) {
      if (key.length > word.length && key.endsWith(` ${word}`)) {
        key = key.slice(0, key.length - word.length).trim();
        changed = true;
        break;
      }
    }
  }

  return key;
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

function pickTopId(
  rows: MemoryRow[],
  field: 'categoryId' | 'walletId',
): { id: string; count: number } | null {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const id = row[field];
    if (id === null || row.count <= 0) continue;
    totals.set(id, (totals.get(id) ?? 0) + row.count);
  }

  let bestId: string | null = null;
  let bestCount = 0;
  for (const [id, count] of totals) {
    if (count > bestCount) {
      bestId = id;
      bestCount = count;
    }
  }

  return bestId !== null ? { id: bestId, count: bestCount } : null;
}

/**
 * Guess the most likely category and wallet from merchant memory rows,
 * preferring the item's time-of-day bucket and falling back to overall counts.
 */
export function guessFromMemory(
  rows: MemoryRow[],
  bucket: TimeBucket | null,
): {
  categoryId: string | null;
  walletId: string | null;
  clue: { total: number; categoryId: string; byBucket: boolean } | null;
} {
  const bucketRows =
    bucket !== null ? rows.filter((r) => r.bucket === bucket) : [];

  const bucketCat = pickTopId(bucketRows, 'categoryId');
  const overallCat = bucketCat === null ? pickTopId(rows, 'categoryId') : null;
  const chosenCat = bucketCat ?? overallCat;

  const bucketWallet = pickTopId(bucketRows, 'walletId');
  const overallWallet =
    bucketWallet === null ? pickTopId(rows, 'walletId') : null;
  const chosenWallet = bucketWallet ?? overallWallet;

  return {
    categoryId: chosenCat?.id ?? null,
    walletId: chosenWallet?.id ?? null,
    clue:
      chosenCat !== null
        ? {
            total: chosenCat.count,
            categoryId: chosenCat.id,
            byBucket: bucketCat !== null,
          }
        : null,
  };
}

/**
 * Check whether an incoming capture item is a likely duplicate of an existing candidate.
 */
export function isLikelyDuplicate(
  item: Omit<DupCandidate, 'kind' | 'id'>,
  c: DupCandidate,
): boolean {
  if (c.kind === 'group_payment') {
    // Payments received are built with direction 'in', payments made with 'out'.
    if (item.direction !== c.direction) return false;
  } else if (c.kind === 'group_expense') {
    if (item.direction !== 'out') return false;
  } else if (item.direction !== c.direction) {
    return false;
  }

  if (item.currency !== c.currency) return false;
  if (item.amount !== c.amount) return false;

  if (
    item.walletId !== null &&
    c.walletId !== null &&
    item.walletId !== c.walletId
  ) {
    return false;
  }

  const itemAt = Date.parse(item.at);
  const cAt = Date.parse(c.at);
  if (Number.isNaN(itemAt) || Number.isNaN(cAt)) return false;

  const windowMs =
    c.kind === 'item' && item.hasTime && c.hasTime
      ? DUP_TIME_WINDOW_MS
      : DUP_DAY_WINDOW_MS;

  return Math.abs(itemAt - cAt) <= windowMs;
}

/**
 * Determine whether a capture item qualifies as "looks fine" for one-tap batch confirm.
 * Sheet imports (`source: 'sheet'`) count as explicit-field trusted; transfers need
 * `toWalletId`, buy/sell need `assetId` and `quantity`, and only expense/income need
 * `categoryId`. Never fine when flagged or when `warnings` is non-empty.
 */
export function looksFine(i: {
  trusted: boolean;
  explicitFields: boolean;
  walletId: string | null;
  categoryId: string | null;
  flagged: boolean;
  currency: string;
  walletCurrency: string | null;
  amount: number | null;
  source?: string;
  type?: 'expense' | 'income' | 'transfer' | 'buy' | 'sell' | null;
  toWalletId?: string | null;
  assetId?: string | null;
  quantity?: number | null;
  warnings?: readonly string[];
}): boolean {
  const sheet = i.source === 'sheet';
  if (!i.trusted && !i.explicitFields && !sheet) return false;
  if (i.walletId === null || i.walletId.length === 0) return false;
  if (i.type === 'transfer') {
    if (!i.toWalletId) return false;
  } else if (i.type === 'buy' || i.type === 'sell') {
    if (!i.assetId) return false;
    if (i.quantity === null || i.quantity === undefined || i.quantity <= 0) {
      return false;
    }
  } else if (i.categoryId === null || i.categoryId.length === 0) {
    return false;
  }
  if (i.flagged) return false;
  if (i.warnings !== undefined && i.warnings.length > 0) return false;
  if (i.walletCurrency === null || i.currency !== i.walletCurrency) return false;
  if (i.amount === null || i.amount <= 0) return false;
  return true;
}
