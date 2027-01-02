/**
 * A term deposit's rows in a list: the first payment, the returned principal and the interest. The first two are
 * the user's own money moving; the interest is income. Principal and interest read as one row.
 */
import type { DepositRef, EntryView, ListRow } from './api-types';
import { TERM_DEPOSIT_CATEGORY_KEY } from './fixedCategories';
import type { PersonalEntryType } from './wallets';

/** The note a returned principal is recorded with; lists and details say what it is in their own words. */
export const DEPOSIT_PRINCIPAL_NOTE = 'Tiết kiệm đáo hạn · tiền gốc';

const RETURN_REF = /^deposit:(.+):(principal|interest)$/;

export function depositRefOf(row: {
  type: PersonalEntryType;
  categoryId: string | null;
  excludeFromReports: boolean;
  externalRef: string | null;
}): DepositRef | undefined {
  const match = row.externalRef ? RETURN_REF.exec(row.externalRef) : null;
  if (match) return { id: match[1]!, part: match[2] as 'principal' | 'interest' };
  // The first payment has no reference; only a deposit can use its category.
  return row.type === 'expense' && row.excludeFromReports && row.categoryId?.endsWith(`:${TERM_DEPOSIT_CATEGORY_KEY}`)
    ? { part: 'opening' }
    : undefined;
}

/** True for the first payment and the returned principal: left out of day totals and of income and spending. */
export function isOwnSavings(entry: Pick<EntryView, 'deposit'>): boolean {
  return entry.deposit?.part === 'opening' || entry.deposit?.part === 'principal';
}

/** Whether the two returned parts still sit together. One moved by hand shows on its own. */
export function samePlace(principal: EntryView, interest: EntryView): boolean {
  return principal.date === interest.date && principal.walletId === interest.walletId;
}

interface Row {
  kind: string;
  entry?: EntryView;
  interest?: EntryView;
}

/** Puts each interest on its principal's row. Run it after filtering and before paging. */
export function foldDepositReturns<T extends Row>(rows: readonly T[]): T[] {
  const principals = new Map<string, EntryView>();
  for (const row of rows) {
    if (row.entry?.deposit?.part === 'principal') principals.set(row.entry.deposit.id!, row.entry);
  }
  const interests = new Map<string, EntryView>();
  const folded = new Set<T>();
  for (const row of rows) {
    const ref = row.entry?.deposit;
    if (ref?.part !== 'interest') continue;
    const principal = principals.get(ref.id!);
    if (principal && samePlace(principal, row.entry!)) {
      interests.set(principal.id, row.entry!);
      folded.add(row);
    }
  }
  if (folded.size === 0) return [...rows];
  return rows.filter((row) => !folded.has(row)).map((row) => {
    const interest = row.entry && interests.get(row.entry.id);
    return interest ? { ...row, interest } : row;
  });
}

/** The two parts as rows of their own again, for a list grouped by category. */
export function unfoldDepositReturns<T extends Row>(rows: readonly T[]): T[] {
  return rows.flatMap((row) => {
    if (!row.interest) return [row];
    const { interest, ...principal } = row;
    return [principal as T, { kind: 'entry', entry: interest } as T];
  });
}

/** The first `count` rows of a newest-first list, where a saving's two parts count once and stay together. */
export function newestListRows(rows: readonly ListRow[], count: number): ListRow[] {
  // Interest can be posted long after the principal. Keep the first position of either part.
  const pairs = new Map<string, ListRow>();
  for (const row of foldDepositReturns(rows)) {
    if (row.kind === 'entry' && row.interest) {
      pairs.set(row.entry.id, row);
      pairs.set(row.interest.id, row);
    }
  }
  const newest = new Set<ListRow>();
  for (const row of rows) {
    if (newest.size >= count) break;
    newest.add(row.kind === 'entry' ? pairs.get(row.entry.id) ?? row : row);
  }
  return unfoldDepositReturns([...newest]);
}
