import { Hono } from 'hono';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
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
  personalTermDeposits,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import {
  addDays,
  addMonthsClamped,
  coverTarget,
  loanLineAmount,
  pairDepositsWithBills,
  planLoanMonthly,
  rateOn,
  vnDate,
  type AllocPlanLoanMode,
  type AlreadySaved,
  type ContractLoanFundView,
  type ContractLoanPlannerLoanView,
  type ContractLoanPlannerResponse,
  type DepositReturnView,
  type LoanWithState,
  type PlannerLoan,
  type PlannerResult,
} from '@cc/core';
import { loadLoanPayments, toLoanBase } from './contractLoans';
import { loadCachedWalletsSummary, type CachedWalletsSummary } from './wallets';
import { toDepositView } from './termDeposits';
import { parseJson } from './validate';

const DEFAULT_COVER_MONTHS = 12;
const DEFAULT_STRESS_MICRO = 20_000;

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
  savedByLoanId: Map<string, number>;
  paydayDay: number;
  hasDayTrigger: boolean;
  incomeEstimate: { amount: number; months: string[] };
  fundByLoanId: Map<string, string>;
  /** Earliest active deposit of the loan's fund wallet that ends after its next interest bill. */
  lockedByLoanId: Map<string, { amount: number; endDate: string }>;
  /** All active deposits of the user, by end date. */
  upcomingReturns: DepositReturnView[];
}

/** Whole months from `startDate` to `endDate` when the term is exact, else null. */
function wholeTermMonths(startDate: string, endDate: string): number | null {
  const months =
    (Number(endDate.slice(0, 4)) - Number(startDate.slice(0, 4))) * 12 +
    (Number(endDate.slice(5, 7)) - Number(startDate.slice(5, 7)));
  return months > 0 && addMonthsClamped(startDate, months) === endDate ? months : null;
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

/**
 * Loads the run/current plan's loan lines, active unpaid own loans (with alreadySaved
 * from linked saving wallet VND balances, earliest bill first), payday day-of-month,
 * 3-month income average, and fund-wallet map.
 * Used by both planner routes and distribution suggestion (#123 §18.2).
 *
 * §13 cost: ~10 statements (wallet summary, 3-month income aggregate, plan + day trigger,
 * plan loan lines, loans + 4 child tables); writes 0.
 */
export async function loadPlannerContext(
  db: Db,
  userId: string,
  today: string,
  planId?: string,
  summary?: CachedWalletsSummary,
): Promise<LoadedPlannerContext> {
  const planWhere =
    planId !== undefined
      ? and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.id, planId))
      : and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.isCurrent, 1));

  const [walletSummary, incomeEstimate, planRow, rawLoanLines, ownerLoans, depositRows] = await Promise.all([
    summary !== undefined ? Promise.resolve(summary) : loadCachedWalletsSummary(db, userId),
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
    db
      .select()
      .from(personalTermDeposits)
      .where(and(eq(personalTermDeposits.userId, userId), eq(personalTermDeposits.status, 'active')))
      .orderBy(asc(personalTermDeposits.endDate), asc(personalTermDeposits.id))
      .all(),
  ]);

  const activeDeposits = depositRows.map(toDepositView);
  const upcomingReturns: DepositReturnView[] = activeDeposits.map((d) => ({
    depositId: d.id,
    walletId: d.walletId,
    endDate: d.endDate,
    returnAmount: d.returnAmount,
    termMonths: wholeTermMonths(d.startDate, d.endDate),
  }));
  const depositsByWallet = groupBy(activeDeposits, (d) => d.walletId);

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

  const unpaidLoans = ownerLoans.filter((l) => !l.withState.state.paidOff);
  const loansByWallet = new Map<string, ActiveOwnerLoan[]>();
  for (const l of unpaidLoans) {
    if (l.row.fundWalletId !== null) {
      const list = loansByWallet.get(l.row.fundWalletId) ?? [];
      list.push(l);
      loansByWallet.set(l.row.fundWalletId, list);
    }
  }

  // Assign each saving wallet's VND balance earliest next interest bill first (§18.2).
  // An active term deposit's return tops up a bill only when it ends on or before the bill date,
  // consumed by the earliest bill it can reach.
  const savedByLoanId = new Map<string, number>();
  const lockedByLoanId = new Map<string, { amount: number; endDate: string }>();
  for (const [walletId, group] of loansByWallet) {
    const sorted = [...group].sort((a, b) => {
      const da = a.withState.state.nextInterestDate ?? '9999-12-31';
      const dbDate = b.withState.state.nextInterestDate ?? '9999-12-31';
      if (da !== dbDate) return da < dbDate ? -1 : 1;
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
    });
    const rawBal = walletSummary.vndValues.get(walletId) ?? 0;
    let remaining = Math.max(0, rawBal);
    const walletDeposits = depositsByWallet.get(walletId) ?? [];
    const pots = walletDeposits.map((d) => ({ endDate: d.endDate, left: d.returnAmount }));
    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i]!;
      const billDate = item.withState.state.nextInterestDate;
      const need = Math.max(0, item.withState.state.nextInterestEstimate);
      let take: number;
      if (i === sorted.length - 1) {
        take = remaining;
        remaining = 0;
      } else {
        take = Math.min(remaining, need);
        remaining -= take;
      }
      if (billDate !== null) {
        let gap = need - take;
        for (const pot of pots) {
          if (gap <= 0 || pot.endDate > billDate) break;
          const fromPot = Math.min(pot.left, gap);
          pot.left -= fromPot;
          gap -= fromPot;
          take += fromPot;
        }
        const locked = walletDeposits.find((d) => d.endDate > billDate);
        if (locked !== undefined) {
          lockedByLoanId.set(item.row.id, { amount: locked.returnAmount, endDate: locked.endDate });
        }
      }
      savedByLoanId.set(item.row.id, take);
    }
  }

  const plannerLoans: PlannerLoan[] = [];
  const fundByLoanId = new Map<string, string>();

  for (const l of unpaidLoans) {
    const nextInterestDate = l.withState.state.nextInterestDate;
    const saved = savedByLoanId.get(l.row.id) ?? 0;
    const alreadySaved: AlreadySaved | null =
      nextInterestDate !== null && saved > 0
        ? { forDate: nextInterestDate, amount: saved }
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
    savedByLoanId,
    paydayDay: planRow?.day ?? 1,
    hasDayTrigger: planRow?.day !== null && planRow?.day !== undefined,
    incomeEstimate,
    fundByLoanId,
    lockedByLoanId,
    upcomingReturns,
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

    return {
      id: l.id,
      name: l.name,
      nextInterestBill: l.state.nextInterestDate
        ? { date: l.state.nextInterestDate, estimate: l.state.nextInterestEstimate }
        : null,
      rateMicro: rateOn(l.terms.rates, today),
      principalLeft: l.state.principalLeft,
      minPrincipalPerYear: l.terms.minPrincipalPerYear ?? 0,
      fundWalletId: ctx.fundByLoanId.get(l.id) ?? null,
      saved: ctx.savedByLoanId.get(l.id) ?? 0,
      lockedAfterNextBill: ctx.lockedByLoanId.get(l.id) ?? null,
      planLine,
      result,
    };
  });

  const estimateOverrides = new Map<string, number>();
  for (const lv of loans) {
    if (!lv.result) continue;
    for (const bill of lv.result.bills) {
      estimateOverrides.set(`${bill.loanId}|${bill.date}`, bill.estimate);
    }
  }

  const { pairings: depositPairings, bills: depositBills } = pairDepositsWithBills({
    today,
    deposits: ctx.upcomingReturns.map((r) => ({
      depositId: r.depositId,
      walletId: r.walletId,
      endDate: r.endDate,
      returnAmount: r.returnAmount,
    })),
    loans: ctx.plannerLoans.flatMap((l) => {
      const walletId = ctx.fundByLoanId.get(l.id);
      if (walletId === undefined) return [];
      return [
        {
          loanId: l.id,
          loanName: l.name,
          walletId,
          terms: l.terms,
          principalLeft: l.state.principalLeft,
          nextInterestDate: l.state.nextInterestDate,
          nextInterestEstimate: l.state.nextInterestEstimate,
        },
      ];
    }),
    estimateOverrides,
  });

  return {
    incomeEstimate: ctx.incomeEstimate,
    paydayDay: ctx.paydayDay,
    loans,
    upcomingReturns: ctx.upcomingReturns,
    depositPairings,
    depositBills,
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

  const have = summary.vndValues.get(walletId) ?? 0;

  let earliestDate: string | null = null;
  let earliestAmount = 0;
  for (const l of loans) {
    if (l.withState.state.paidOff) continue;
    const d = l.withState.state.nextInterestDate;
    if (d === null) continue;
    if (earliestDate === null || d < earliestDate) {
      earliestDate = d;
      earliestAmount = l.withState.state.nextInterestEstimate;
    } else if (d === earliestDate) {
      earliestAmount += l.withState.state.nextInterestEstimate;
    }
  }
  const nextBill =
    earliestDate !== null
      ? { date: earliestDate, amount: earliestAmount, depositBefore: addDays(earliestDate, -5) }
      : null;

  return {
    coverMonths,
    stressMicro,
    cover,
    target: cover,
    have,
    nextBill,
  };
}

export function contractLoanPlannerRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // §13 cost: ~11 statements (wallet summary, 3-month income aggregate, plan + day trigger, plan loan lines, loans + 4 child tables, active term deposits); writes 0.
  app.get('/me/personal/loans/planner', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const today = vnDate(new Date());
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
