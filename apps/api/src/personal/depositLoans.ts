import { and, asc, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalContractLoans,
  personalDepositLoans,
  personalLoanSettings,
  personalTermDeposits,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { MAX_SAVING_LOANS, type SavingShare } from '@cc/core-loans';

export interface DepositLink {
  loanId: string;
  typedAmount: number | null;
  finalAmount: number | null;
}

/** The reading rule. Rows come in sort order; archived loans are left out for an active saving. */
export function savingLinks(
  loanId: string | null,
  rows: readonly DepositLink[],
  archived: ReadonlySet<string>,
  active: boolean,
): DepositLink[] {
  const out: DepositLink[] = [];
  const seen = new Set<string>();
  const add = (link: DepositLink) => {
    if (seen.has(link.loanId)) return;
    if (active && archived.has(link.loanId)) return;
    seen.add(link.loanId);
    out.push({
      loanId: link.loanId,
      typedAmount: link.typedAmount,
      finalAmount: link.finalAmount,
    });
  };
  if (loanId !== null) {
    const match = rows.find((row) => row.loanId === loanId);
    add(match ?? { loanId, typedAmount: null, finalAmount: null });
  }
  for (const row of rows) add(row);
  return out;
}

/** Link rows with each loan's archive status and name, ordered by sort_order. */
export function depositLinksMetaQuery(db: Db, userId: string, depositId?: string) {
  return linkRowsQuery(db, and(
    eq(personalDepositLoans.userId, userId),
    depositId !== undefined ? eq(personalDepositLoans.depositId, depositId) : undefined,
  ));
}

/** The same rows for the job: several savings of several people in one query. */
export function dueDepositLinksQuery(
  db: Db,
  userIds: readonly string[],
  depositIds: readonly string[],
) {
  return linkRowsQuery(db, and(
    sql`${personalDepositLoans.userId} IN (SELECT value FROM json_each(${JSON.stringify([...new Set(userIds)])}))`,
    sql`${personalDepositLoans.depositId} IN (SELECT value FROM json_each(${JSON.stringify(depositIds)}))`,
  ));
}

function linkRowsQuery(db: Db, where: ReturnType<typeof and>) {
  return db
    .select({
      depositId: personalDepositLoans.depositId,
      loanId: personalDepositLoans.loanId,
      typedAmount: personalDepositLoans.typedAmount,
      finalAmount: personalDepositLoans.finalAmount,
      archivedAt: personalContractLoans.archivedAt,
      loanName: personalContractLoans.name,
    })
    .from(personalDepositLoans)
    .innerJoin(
      personalContractLoans,
      and(
        eq(personalContractLoans.userId, personalDepositLoans.userId),
        eq(personalContractLoans.id, personalDepositLoans.loanId),
      ),
    )
    .where(where)
    .orderBy(asc(personalDepositLoans.sortOrder), asc(personalDepositLoans.loanId));
}

export function indexDepositLinks(
  rows: readonly (DepositLink & { depositId: string; archivedAt: string | null; loanName: string })[],
) {
  const archived = new Set<string>();
  const loanNames = new Map<string, string>();
  const linksByDeposit = new Map<string, DepositLink[]>();
  for (const { depositId, loanId, typedAmount, finalAmount, archivedAt, loanName } of rows) {
    if (archivedAt !== null) archived.add(loanId);
    loanNames.set(loanId, loanName);
    const link = { loanId, typedAmount, finalAmount };
    const list = linksByDeposit.get(depositId);
    if (list) list.push(link);
    else linksByDeposit.set(depositId, [link]);
  }
  return { linksByDeposit, archived, loanNames };
}

export async function loadDepositLinks(
  db: Db,
  userId: string,
  depositId?: string,
): Promise<Map<string, DepositLink[]>> {
  const rows = await depositLinksMetaQuery(db, userId, depositId).all();
  return indexDepositLinks(rows).linksByDeposit;
}

export function parseDepositLoans(value: unknown): { loanId: string; amount: number | null }[] | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new ApiError('VALIDATION', 422, 'Invalid loans');
  if (!Array.isArray(value) || value.length > MAX_SAVING_LOANS) throw invalid();
  const seen = new Set<string>();
  const loans = value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw invalid();
    const { loanId, amount } = item as Record<string, unknown>;
    if (typeof loanId !== 'string' || !loanId.trim() || loanId.length > 128 || seen.has(loanId)) throw invalid();
    seen.add(loanId);
    return { loanId, amount: amount ?? null };
  });
  // One loan always gets everything, so its amount is ignored.
  if (loans.length < 2) return loans.map(({ loanId }) => ({ loanId, amount: null }));
  const typed = loans[0]!.amount !== null;
  return loans.map(({ loanId, amount }) => {
    if ((amount !== null) !== typed) throw invalid();
    if (amount !== null && (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1)) throw invalid();
    return { loanId, amount: amount as number | null };
  });
}

/** Old apps: what `loanId` alone may change. See the table in section 1. */
export function applyOldLoanId(links: readonly DepositLink[], loanId: string | null): DepositLink[] {
  const [first, ...rest] = links;
  if (first?.loanId === loanId) return [...links];
  if (links.length < 2) return loanId === null ? [] : [{ loanId, typedAmount: null, finalAmount: null }];
  if (loanId === null) return rest;
  const linked = rest.find((link) => link.loanId === loanId);
  if (linked) return [linked, ...rest.filter((link) => link !== linked)];
  return [{ loanId, typedAmount: first!.typedAmount, finalAmount: null }, ...rest];
}

export async function requireOwnActiveLoans(db: Db, userId: string, loanIds: readonly string[]): Promise<void> {
  if (loanIds.length === 0) return;
  const rows = await db
    .select({ archivedAt: personalContractLoans.archivedAt })
    .from(personalContractLoans)
    .innerJoin(personalLoanSettings, and(
      eq(personalLoanSettings.userId, userId),
      eq(personalLoanSettings.loanId, personalContractLoans.id),
    ))
    .where(and(
      eq(personalContractLoans.userId, userId),
      sql`${personalContractLoans.id} IN (SELECT value FROM json_each(${JSON.stringify(loanIds)}))`,
    ))
    .all();
  if (rows.length !== new Set(loanIds).size) throw new ApiError('NOT_FOUND', 404, 'Loan history not found');
  if (rows.some((row) => row.archivedAt !== null)) throw new ApiError('VALIDATION', 422, 'Loan is archived');
}

export function linkStmts(
  db: Db,
  userId: string,
  depositId: string,
  links: readonly DepositLink[],
  now: string,
): BatchItem<'sqlite'>[] {
  const stmts: BatchItem<'sqlite'>[] = [
    db.delete(personalDepositLoans).where(and(
      eq(personalDepositLoans.userId, userId),
      eq(personalDepositLoans.depositId, depositId),
    )),
  ];
  // A single link lives in loan_id only.
  if (links.length >= 2) {
    stmts.push(db.insert(personalDepositLoans).values(links.map((link, sortOrder) => ({
      userId, depositId, loanId: link.loanId, sortOrder,
      typedAmount: link.typedAmount, finalAmount: null, createdAt: now,
    }))));
  }
  return stmts;
}

/** One statement, amounts in one json_each parameter. */
export function finalShareStmt(
  db: Db,
  userId: string,
  depositId: string,
  shares: readonly SavingShare[],
): BatchItem<'sqlite'> {
  const json = JSON.stringify(shares.map(({ loanId, amount }) => ({ loanId, amount })));
  // An upsert: an old Worker may have put a loan in loan_id that has no row yet.
  return db
    .insert(personalDepositLoans)
    .select(sql`SELECT ${userId}, ${depositId}, json_extract(value, '$.loanId'), min(key, ${MAX_SAVING_LOANS - 1}),
      NULL, json_extract(value, '$.amount'), ${nowIso()} FROM json_each(${json}) WHERE true`)
    .onConflictDoUpdate({
      target: [personalDepositLoans.depositId, personalDepositLoans.loanId],
      set: { finalAmount: sql`excluded.final_amount` },
    }) as unknown as BatchItem<'sqlite'>;
}

export function unlinkSettledStmts(db: Db, userId: string, loanId: string): BatchItem<'sqlite'>[] {
  const hasRow = sql`EXISTS (SELECT 1 FROM personal_deposit_loans dl
    WHERE dl.user_id = personal_term_deposits.user_id AND dl.deposit_id = personal_term_deposits.id
      AND dl.loan_id = ${loanId})`;
  const activeIds = sql`SELECT id FROM personal_term_deposits WHERE user_id = ${userId} AND status = 'active'`;
  return [
    db.update(personalTermDeposits)
      .set({
        loanId: sql`(SELECT dl.loan_id FROM personal_deposit_loans dl
          JOIN personal_contract_loans l ON l.user_id = dl.user_id AND l.id = dl.loan_id
          WHERE dl.user_id = personal_term_deposits.user_id AND dl.deposit_id = personal_term_deposits.id
            AND dl.loan_id <> ${loanId} AND l.archived_at IS NULL
          ORDER BY dl.sort_order, dl.loan_id LIMIT 1)`,
      })
      .where(and(
        eq(personalTermDeposits.userId, userId),
        eq(personalTermDeposits.status, 'active'),
        sql`(${personalTermDeposits.loanId} = ${loanId} OR (${personalTermDeposits.loanId} IS NULL AND ${hasRow}))`,
      )),
    db.delete(personalDepositLoans).where(and(
      eq(personalDepositLoans.userId, userId),
      eq(personalDepositLoans.loanId, loanId),
      sql`${personalDepositLoans.depositId} IN (${activeIds})`,
    )),
    // A lone row that repeats loan_id says nothing more than loan_id does.
    db.delete(personalDepositLoans).where(and(
      eq(personalDepositLoans.userId, userId),
      sql`${personalDepositLoans.depositId} IN (
        SELECT dl.deposit_id FROM personal_deposit_loans dl
        JOIN personal_term_deposits d ON d.user_id = dl.user_id AND d.id = dl.deposit_id
        WHERE dl.user_id = ${userId} AND d.status = 'active'
        GROUP BY dl.deposit_id HAVING count(*) = 1 AND max(dl.loan_id) = max(d.loan_id))`,
    )),
  ];
}
