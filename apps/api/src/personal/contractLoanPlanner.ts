import { Hono } from 'hono';
import { and, asc, eq, gt, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanDayTriggers,
  personalAllocPlanLoans,
  personalAllocPlans,
  personalContractLoanFees,
  personalContractLoanFigures,
  personalContractLoanRates,
  personalContractLoans,
  personalLoanFundSettings,
  personalLoanPlanner,
  personalPlannedItems,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import {
  coverTarget,
  loanLineAmount,
  planLoanMonthly,
  rateOn,
  vnDate,
  type AllocPlanLoanMode,
  type AlreadySaved,
  type ContractLoanFundView,
  type ContractLoanPlannerLoanView,
  type ContractLoanPlannerResponse,
  type CountedSavingTransfer,
  type LoanWithState,
  type PlannerLoan,
  type PlannerResult,
} from '@cc/core';
import { loadLoanPayments, toLoanBase } from './contractLoans';
import { loadCachedWalletsSummary } from './wallets';
import { parseJson, requireDate } from './validate';

const DEFAULT_COVER_MONTHS = 12;
const DEFAULT_STRESS_MICRO = 20_000;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

type LoanRow = typeof personalContractLoans.$inferSelect;

interface ActiveOwnerLoan {
  row: LoanRow;
  withState: LoanWithState;
}

export interface LoadedPlannerLoanPlanLine {
  planId: string;
  planName: string;
  loanId: string;
  mode: AllocPlanLoanMode;
  amount: number | null;
  bps: number | null;
}

export interface LoadedPlannerContext {
  plan: { id: string; name: string } | null;
  planLines: LoadedPlannerLoanPlanLine[];
  planLineByLoanId: Map<string, LoadedPlannerLoanPlanLine>;
  plannerLoans: PlannerLoan[];
  countedByLoanId: Map<
    string,
    { forDate: string | null; total: number; transfers: CountedSavingTransfer[] }
  >;
  typedByLoanId: Map<string, AlreadySaved | null>;
  paydayDay: number;
  hasDayTrigger: boolean;
  incomeEstimate: { amount: number; months: string[] };
  fundByLoanId: Map<string, string>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

function parseNonNegInt(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v;
}

function threeCompleteMonthsWindow(today: string): { startDate: string; endDate: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const endDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const total = year * 12 + (month - 1) - 3;
  const sy = Math.floor(total / 12);
  const sm = (total % 12) + 1;
  const startDate = `${String(sy).padStart(4, '0')}-${String(sm).padStart(2, '0')}-01`;
  return { startDate, endDate };
}

async function loadIncomeEstimate(
  db: Db,
  userId: string,
  today: string,
): Promise<{ amount: number; months: string[] }> {
  const { startDate, endDate } = threeCompleteMonthsWindow(today);
  const rows = await db.all<{ month: string; total: number }>(sql`
    SELECT substr(t.date, 1, 7) AS month, SUM(t.amount) AS total
    FROM personal_transactions t
    INNER JOIN personal_wallets w ON w.id = t.wallet_id
    WHERE t.user_id = ${userId}
      AND t.type = 'income'
      AND t.exclude_from_reports = 0
      AND w.currency = 'VND'
      AND t.date >= ${startDate}
      AND t.date < ${endDate}
    GROUP BY substr(t.date, 1, 7)
    ORDER BY month ASC
  `);

  const months: string[] = [];
  let sum = 0;
  for (const r of rows) {
    const amt = Number(r.total) || 0;
    if (amt <= 0) continue;
    months.push(r.month);
    sum += amt;
  }

  return {
    amount: months.length > 0 ? Math.round(sum / months.length) : 0,
    months,
  };
}

function parseSavedJson(raw: string | undefined): Record<string, AlreadySaved> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return {};
    const out: Record<string, AlreadySaved> = {};
    for (const [loanId, val] of Object.entries(parsed)) {
      if (
        isPlainObject(val) &&
        typeof val.amount === 'number' &&
        Number.isInteger(val.amount) &&
        val.amount >= 0 &&
        typeof val.forDate === 'string' &&
        YMD_RE.test(val.forDate)
      ) {
        out[loanId] = { amount: val.amount, forDate: val.forDate };
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function loadActiveOwnerLoans(
  db: Db,
  userId: string,
  today: string,
  opts: { walletId?: string; onlyLinkedToFund?: boolean } = {},
): Promise<ActiveOwnerLoan[]> {
  const conditions = [
    eq(personalContractLoans.userId, userId),
    eq(personalContractLoans.paidBy, 'owner'),
    isNull(personalContractLoans.archivedAt),
  ];
  if (opts.walletId !== undefined) {
    conditions.push(eq(personalContractLoans.fundWalletId, opts.walletId));
  } else if (opts.onlyLinkedToFund) {
    conditions.push(isNotNull(personalContractLoans.fundWalletId));
  }

  const loanRows = await db
    .select()
    .from(personalContractLoans)
    .where(and(...conditions))
    .all();

  if (loanRows.length === 0) return [];

  const loanIds = loanRows.map((l) => l.id);
  const [rates, fees, payments, figures] = await Promise.all([
    db
      .select()
      .from(personalContractLoanRates)
      .where(
        and(
          eq(personalContractLoanRates.userId, userId),
          inArray(personalContractLoanRates.loanId, loanIds),
        ),
      )
      .all(),
    db
      .select()
      .from(personalContractLoanFees)
      .where(
        and(
          eq(personalContractLoanFees.userId, userId),
          inArray(personalContractLoanFees.loanId, loanIds),
        ),
      )
      .all(),
    loadLoanPayments(db, userId, loanIds),
    db
      .select()
      .from(personalContractLoanFigures)
      .where(
        and(
          eq(personalContractLoanFigures.userId, userId),
          inArray(personalContractLoanFigures.loanId, loanIds),
        ),
      )
      .all(),
  ]);

  const ratesByLoan = groupBy(rates, (r) => r.loanId);
  const feesByLoan = groupBy(fees, (f) => f.loanId);
  const paymentsByLoan = groupBy(payments, (p) => p.loanId);
  const figuresByLoan = groupBy(figures, (f) => f.loanId);

  const out: ActiveOwnerLoan[] = [];
  for (const row of loanRows) {
    const lRates = ratesByLoan.get(row.id) ?? [];
    if (lRates.length === 0) continue;
    const { terms, state } = toLoanBase(
      row,
      lRates,
      feesByLoan.get(row.id) ?? [],
      paymentsByLoan.get(row.id) ?? [],
      figuresByLoan.get(row.id) ?? [],
      today,
    );
    out.push({
      row,
      withState: { id: row.id, terms, state },
    });
  }
  return out;
}

function parseLoanIntParts(
  meta: string | null,
): { totalParts: number; byLoanId: Map<string, number> } | null {
  if (!meta) return null;
  try {
    const parsed = JSON.parse(meta) as { parts?: unknown };
    if (!Array.isArray(parsed.parts)) return null;
    const byLoanId = new Map<string, number>();
    let totalParts = 0;
    for (const raw of parsed.parts) {
      if (!isPlainObject(raw)) continue;
      totalParts += 1;
      const lineId = typeof raw.lineId === 'string' ? raw.lineId : null;
      const amt =
        typeof raw.amount === 'number' && Number.isFinite(raw.amount)
          ? Math.max(0, Math.round(raw.amount))
          : 0;
      if (lineId !== null && lineId.startsWith('loan-int:')) {
        const loanId = lineId.slice('loan-int:'.length);
        if (loanId.length > 0) {
          byLoanId.set(loanId, (byLoanId.get(loanId) ?? 0) + amt);
        }
      }
    }
    return byLoanId.size > 0 ? { totalParts, byLoanId } : null;
  } catch {
    return null;
  }
}

/**
 * Loads the run/current plan's loan lines, active unpaid own loans (with counted + typed
 * alreadySaved), payday day-of-month, 3-month income average, and fund-wallet map.
 * Used by both planner routes and distribution suggestion (#123 §17).
 *
 * §13 cost: ~10 statements (planner row, 3-month income aggregate, plan + day trigger,
 * plan loan lines, counted savings join, loans + 4 child tables); writes 0.
 */
export async function loadPlannerContext(
  db: Db,
  userId: string,
  today: string,
  planId?: string,
): Promise<LoadedPlannerContext> {
  const planWhere =
    planId !== undefined
      ? and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.id, planId))
      : and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.isCurrent, 1));

  const [plannerRow, incomeEstimate, planRow, rawLoanLines, ownerLoans] = await Promise.all([
    db
      .select()
      .from(personalLoanPlanner)
      .where(eq(personalLoanPlanner.userId, userId))
      .get(),
    loadIncomeEstimate(db, userId, today),
    db
      .select({
        id: personalAllocPlans.id,
        name: personalAllocPlans.name,
        day: personalAllocPlanDayTriggers.day,
      })
      .from(personalAllocPlans)
      .leftJoin(
        personalAllocPlanDayTriggers,
        and(
          eq(personalAllocPlanDayTriggers.planId, personalAllocPlans.id),
          eq(personalAllocPlanDayTriggers.userId, personalAllocPlans.userId),
        ),
      )
      .where(planWhere)
      .get(),
    planId !== undefined
      ? db
          .select({
            planId: personalAllocPlanLoans.planId,
            loanId: personalAllocPlanLoans.loanId,
            mode: personalAllocPlanLoans.mode,
            amount: personalAllocPlanLoans.amount,
            bps: personalAllocPlanLoans.bps,
          })
          .from(personalAllocPlanLoans)
          .where(
            and(
              eq(personalAllocPlanLoans.userId, userId),
              eq(personalAllocPlanLoans.planId, planId),
            ),
          )
          .orderBy(asc(personalAllocPlanLoans.sortOrder))
          .all()
      : db
          .select({
            planId: personalAllocPlanLoans.planId,
            loanId: personalAllocPlanLoans.loanId,
            mode: personalAllocPlanLoans.mode,
            amount: personalAllocPlanLoans.amount,
            bps: personalAllocPlanLoans.bps,
          })
          .from(personalAllocPlanLoans)
          .innerJoin(
            personalAllocPlans,
            and(
              eq(personalAllocPlans.id, personalAllocPlanLoans.planId),
              eq(personalAllocPlans.userId, personalAllocPlanLoans.userId),
            ),
          )
          .where(
            and(
              eq(personalAllocPlans.userId, userId),
              eq(personalAllocPlans.isCurrent, 1),
            ),
          )
          .orderBy(asc(personalAllocPlanLoans.sortOrder))
          .all(),
    loadActiveOwnerLoans(db, userId, today),
  ]);

  let minCutoff: string | null = null;
  for (const l of ownerLoans) {
    if (l.withState.state.paidOff) continue;
    const cutoff = l.withState.state.lastInterestDate ?? l.withState.terms.startDate;
    if (minCutoff === null || cutoff < minCutoff) {
      minCutoff = cutoff;
    }
  }

  const countedRows =
    minCutoff !== null
      ? await db
          .select({
            plannedItemId: personalPlannedItems.id,
            transactionId: personalTransactions.id,
            dueOn: personalPlannedItems.dueOn,
            txDate: personalTransactions.date,
            txAmount: personalTransactions.amount,
            meta: personalPlannedItems.meta,
          })
          .from(personalPlannedItems)
          .innerJoin(
            personalTransactions,
            and(
              eq(personalTransactions.id, personalPlannedItems.transactionId),
              eq(personalTransactions.userId, personalPlannedItems.userId),
            ),
          )
          .where(
            and(
              eq(personalPlannedItems.userId, userId),
              eq(personalPlannedItems.kind, 'alloc_transfer'),
              eq(personalPlannedItems.status, 'confirmed'),
              isNotNull(personalPlannedItems.transactionId),
              gt(personalPlannedItems.dueOn, minCutoff),
              like(personalPlannedItems.meta, '%loan-int:%'),
            ),
          )
          .orderBy(asc(personalPlannedItems.dueOn), asc(personalPlannedItems.id))
          .all()
      : [];

  const plan = planRow ? { id: planRow.id, name: planRow.name } : null;
  const planLines: LoadedPlannerLoanPlanLine[] = plan
    ? rawLoanLines
        .filter((l) => l.planId === plan.id)
        .map((l) => ({
          planId: plan.id,
          planName: plan.name,
          loanId: l.loanId,
          mode: l.mode,
          amount: l.amount,
          bps: l.bps,
        }))
    : [];
  const planLineByLoanId = new Map(planLines.map((l) => [l.loanId, l]));

  const parsedCountedRows = countedRows
    .map((row) => {
      const parsed = parseLoanIntParts(row.meta);
      return parsed ? { row, parsed } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const rawSaved = parseSavedJson(plannerRow?.savedJson);
  const plannerLoans: PlannerLoan[] = [];
  const countedByLoanId = new Map<
    string,
    { forDate: string | null; total: number; transfers: CountedSavingTransfer[] }
  >();
  const typedByLoanId = new Map<string, AlreadySaved | null>();
  const fundByLoanId = new Map<string, string>();

  for (const l of ownerLoans) {
    if (l.withState.state.paidOff) continue;

    const cutoff = l.withState.state.lastInterestDate ?? l.withState.terms.startDate;
    const transfers: CountedSavingTransfer[] = [];
    let countedTotal = 0;
    for (const { row, parsed } of parsedCountedRows) {
      const partAmount = parsed.byLoanId.get(l.row.id);
      if (partAmount === undefined) continue;
      if (row.dueOn <= cutoff) continue;
      const txAmount = Math.max(0, Math.round(row.txAmount));
      const amt = parsed.totalParts === 1 ? txAmount : Math.min(partAmount, txAmount);
      if (amt <= 0) continue;
      transfers.push({
        plannedItemId: row.plannedItemId,
        transactionId: row.transactionId,
        date: row.txDate,
        amount: amt,
      });
      countedTotal += amt;
    }

    const nextInterestDate = l.withState.state.nextInterestDate;
    countedByLoanId.set(l.row.id, {
      forDate: nextInterestDate,
      total: countedTotal,
      transfers,
    });

    const saved = rawSaved[l.row.id];
    const typed: AlreadySaved | null =
      saved !== undefined && saved.forDate > today ? saved : null;
    typedByLoanId.set(l.row.id, typed);

    const typedForNext =
      typed !== null && nextInterestDate !== null && typed.forDate === nextInterestDate
        ? typed.amount
        : 0;
    const combinedSaved = countedTotal + typedForNext;
    const alreadySaved: AlreadySaved | null =
      nextInterestDate !== null && combinedSaved > 0
        ? { forDate: nextInterestDate, amount: combinedSaved }
        : null;

    plannerLoans.push({
      id: l.row.id,
      terms: l.withState.terms,
      state: l.withState.state,
      name: l.row.name,
      alreadySaved,
    });
    if (l.row.fundWalletId !== null) {
      fundByLoanId.set(l.row.id, l.row.fundWalletId);
    }
  }

  return {
    plan,
    planLines,
    planLineByLoanId,
    plannerLoans,
    countedByLoanId,
    typedByLoanId,
    paydayDay: planRow?.day ?? 1,
    hasDayTrigger: planRow?.day !== null && planRow?.day !== undefined,
    incomeEstimate,
    fundByLoanId,
  };
}

function buildPlannerResponse(
  ctx: LoadedPlannerContext,
  today: string,
): ContractLoanPlannerResponse {
  const loans: ContractLoanPlannerLoanView[] = ctx.plannerLoans.map((l) => {
    const line = ctx.planLineByLoanId.get(l.id) ?? null;
    const perPayday = line !== null ? loanLineAmount(line, ctx.incomeEstimate.amount) : 0;
    const planLine =
      line !== null
        ? {
            planId: line.planId,
            planName: line.planName,
            mode: line.mode,
            amount: line.amount,
            bps: line.bps,
            perPayday,
          }
        : null;

    let result: PlannerResult | null = null;
    if (planLine !== null && perPayday > 0) {
      const computed = planLoanMonthly({
        loans: [l],
        today,
        paydayDay: ctx.paydayDay,
        setting: { mode: 'fixed', amount: perPayday, percent: 0 },
        income: ctx.incomeEstimate.amount,
      });
      if (computed.loans.length > 0) {
        result = computed;
      }
    }

    const counted = ctx.countedByLoanId.get(l.id) ?? {
      forDate: l.state.nextInterestDate,
      total: 0,
      transfers: [],
    };
    const typed = ctx.typedByLoanId.get(l.id) ?? null;

    return {
      id: l.id,
      name: l.name,
      rateMicro: rateOn(l.terms.rates, today),
      principalLeft: l.state.principalLeft,
      planLine,
      counted,
      typed,
      result,
    };
  });

  return {
    incomeEstimate: ctx.incomeEstimate,
    paydayDay: ctx.paydayDay,
    loans,
  };
}

/**
 * Computes read-time #122 priority-fund overrides for every wallet linked to at least one
 * active owner-paid contract loan (target = 12-month stressed cover only).
 *
 * §13 cost: 1 statement when user has no loan-linked fund wallets (0 rows read);
 * otherwise 6 statements (loans, rates, fees, payments, figures, fund settings); 0 writes.
 */
export async function loadLoanFundOverrides(
  db: Db,
  userId: string,
  today: string,
): Promise<Map<string, { target: number; priority: true; dueMmdd: null }>> {
  const overrides = new Map<string, { target: number; priority: true; dueMmdd: null }>();
  const loans = (await loadActiveOwnerLoans(db, userId, today, { onlyLinkedToFund: true })).filter(
    (l) => !l.withState.state.paidOff,
  );
  if (loans.length === 0) return overrides;

  const loansByWallet = new Map<string, ActiveOwnerLoan[]>();
  for (const l of loans) {
    if (!l.row.fundWalletId) continue;
    const list = loansByWallet.get(l.row.fundWalletId) ?? [];
    list.push(l);
    loansByWallet.set(l.row.fundWalletId, list);
  }

  const walletIds = [...loansByWallet.keys()];
  const settingsRows = await db
    .select({
      walletId: personalLoanFundSettings.walletId,
      coverMonths: personalLoanFundSettings.coverMonths,
      stressMicro: personalLoanFundSettings.stressMicro,
    })
    .from(personalLoanFundSettings)
    .where(
      and(
        eq(personalLoanFundSettings.userId, userId),
        inArray(personalLoanFundSettings.walletId, walletIds),
      ),
    )
    .all();

  const settingsByWallet = new Map(settingsRows.map((s) => [s.walletId, s]));

  for (const [walletId, wLoans] of loansByWallet) {
    const s = settingsByWallet.get(walletId);
    const coverMonths = s?.coverMonths ?? DEFAULT_COVER_MONTHS;
    const stressMicro = s?.stressMicro ?? DEFAULT_STRESS_MICRO;
    const cover = coverTarget(
      wLoans.map((l) => l.withState),
      today,
      coverMonths,
      stressMicro,
    );
    overrides.set(walletId, {
      target: cover,
      priority: true,
      dueMmdd: null,
    });
  }

  return overrides;
}

async function buildFundView(
  db: Db,
  userId: string,
  walletId: string,
  today: string,
): Promise<ContractLoanFundView> {
  const [wallet, fundSettings, loans, summary] = await Promise.all([
    db
      .select({ id: personalWallets.id })
      .from(personalWallets)
      .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, userId)))
      .get(),
    db
      .select({
        coverMonths: personalLoanFundSettings.coverMonths,
        stressMicro: personalLoanFundSettings.stressMicro,
      })
      .from(personalLoanFundSettings)
      .where(
        and(
          eq(personalLoanFundSettings.walletId, walletId),
          eq(personalLoanFundSettings.userId, userId),
        ),
      )
      .get(),
    loadActiveOwnerLoans(db, userId, today, { walletId }),
    loadCachedWalletsSummary(db, userId),
  ]);

  if (!wallet) {
    throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  }

  const coverMonths = fundSettings?.coverMonths ?? DEFAULT_COVER_MONTHS;
  const stressMicro = fundSettings?.stressMicro ?? DEFAULT_STRESS_MICRO;
  const cover = coverTarget(
    loans.map((l) => l.withState),
    today,
    coverMonths,
    stressMicro,
  );

  const have = summary.vndValues.get(walletId) ?? summary.walletBalances.get(walletId) ?? 0;

  return {
    coverMonths,
    stressMicro,
    cover,
    target: cover,
    have,
  };
}

export function contractLoanPlannerRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // §13 cost: ~10 statements (planner row, 3-month income aggregate, plan + day trigger, plan loan lines, counted savings join, loans + 4 child tables); writes 0.
  app.get('/me/personal/loans/planner', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const today = vnDate(new Date());
    const ctx = await loadPlannerContext(db, user.id, today);
    return c.json(buildPlannerResponse(ctx, today), 200);
  });

  // §13 cost: ~13 statements (read planner row + optional loan ownership check + 1 upsert + loadPlannerContext); writes 1 row.
  app.put('/me/personal/loans/planner', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<unknown>(c);
    if (!isPlainObject(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const existing = await db
      .select()
      .from(personalLoanPlanner)
      .where(eq(personalLoanPlanner.userId, user.id))
      .get();

    const saved = parseSavedJson(existing?.savedJson);
    if (body.alreadySaved !== undefined) {
      if (!isPlainObject(body.alreadySaved)) {
        throw new ApiError('VALIDATION', 422, 'Invalid alreadySaved');
      }

      const updates: [string, AlreadySaved | null][] = [];
      for (const [loanId, rawVal] of Object.entries(body.alreadySaved)) {
        if (rawVal === null) {
          updates.push([loanId, null]);
        } else if (isPlainObject(rawVal)) {
          const savedAmt = parseNonNegInt(rawVal.amount, 'alreadySaved.amount');
          const forDate = requireDate(rawVal.forDate);
          updates.push([loanId, { amount: savedAmt, forDate }]);
        } else {
          throw new ApiError('VALIDATION', 422, 'Invalid alreadySaved entry');
        }
      }

      if (updates.length > 0) {
        const loanIds = updates.map(([id]) => id);
        const owned = await db
          .select({ id: personalContractLoans.id })
          .from(personalContractLoans)
          .where(
            and(
              eq(personalContractLoans.userId, user.id),
              inArray(personalContractLoans.id, loanIds),
            ),
          )
          .all();
        if (owned.length !== loanIds.length) {
          throw new ApiError('NOT_FOUND', 404, 'Loan not found');
        }

        for (const [loanId, val] of updates) {
          if (val === null) {
            delete saved[loanId];
          } else {
            saved[loanId] = val;
          }
        }
      }
    }

    const today = vnDate(new Date());
    const now = nowIso();
    await db
      .insert(personalLoanPlanner)
      .values({
        userId: user.id,
        savedJson: JSON.stringify(saved),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalLoanPlanner.userId,
        set: {
          savedJson: JSON.stringify(saved),
          updatedAt: now,
        },
      });

    const ctx = await loadPlannerContext(db, user.id, today);
    return c.json(buildPlannerResponse(ctx, today), 200);
  });

  // §13 cost: ~8 statements (wallet, fund settings, linked owner loans + 4 child tables, wallet balance summary); writes 0.
  app.get('/me/personal/loans/funds/:walletId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('walletId');
    const db = getDb(c.env);
    const today = vnDate(new Date());
    const view = await buildFundView(db, user.id, walletId, today);
    return c.json(view, 200);
  });

  // §13 cost: ~12 statements (wallet + fund settings + linked-loan check + 1 upsert + buildFundView); writes 1 row.
  app.put('/me/personal/loans/funds/:walletId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('walletId');
    const body = await parseJson<unknown>(c);
    if (!isPlainObject(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const [wallet, existing, linkedLoan] = await Promise.all([
      db
        .select({ id: personalWallets.id })
        .from(personalWallets)
        .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, user.id)))
        .get(),
      db
        .select({
          coverMonths: personalLoanFundSettings.coverMonths,
          stressMicro: personalLoanFundSettings.stressMicro,
        })
        .from(personalLoanFundSettings)
        .where(
          and(
            eq(personalLoanFundSettings.walletId, walletId),
            eq(personalLoanFundSettings.userId, user.id),
          ),
        )
        .get(),
      db
        .select({ id: personalContractLoans.id })
        .from(personalContractLoans)
        .where(
          and(
            eq(personalContractLoans.userId, user.id),
            eq(personalContractLoans.fundWalletId, walletId),
            isNull(personalContractLoans.archivedAt),
          ),
        )
        .limit(1)
        .get(),
    ]);

    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }
    if (!linkedLoan) {
      throw new ApiError('VALIDATION', 422, 'Wallet has no linked loan');
    }

    let coverMonths = existing?.coverMonths ?? DEFAULT_COVER_MONTHS;
    if (body.coverMonths !== undefined) {
      coverMonths = parseNonNegInt(body.coverMonths, 'coverMonths');
      if (coverMonths < 1 || coverMonths > 120) {
        throw new ApiError('VALIDATION', 422, 'Invalid coverMonths');
      }
    }

    let stressMicro = existing?.stressMicro ?? DEFAULT_STRESS_MICRO;
    if (body.stressMicro !== undefined) {
      stressMicro = parseNonNegInt(body.stressMicro, 'stressMicro');
      if (stressMicro > 1_000_000) {
        throw new ApiError('VALIDATION', 422, 'Invalid stressMicro');
      }
    }

    const now = nowIso();
    await db
      .insert(personalLoanFundSettings)
      .values({
        walletId,
        userId: user.id,
        coverMonths,
        stressMicro,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalLoanFundSettings.walletId,
        set: {
          coverMonths,
          stressMicro,
          updatedAt: now,
        },
      });

    const today = vnDate(new Date());
    const view = await buildFundView(db, user.id, walletId, today);
    return c.json(view, 200);
  });

  return app;
}
