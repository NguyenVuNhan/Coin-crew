import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import { personalContractLoans, personalDepositLoans } from '@cc/api-db/schema';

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
    .where(and(
      eq(personalDepositLoans.userId, userId),
      depositId !== undefined ? eq(personalDepositLoans.depositId, depositId) : undefined,
    ))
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
