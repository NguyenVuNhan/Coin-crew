import { Hono } from 'hono';
import { and, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanLines,
  personalContractLoanFees,
  personalContractLoanFigures,
  personalContractLoanRates,
  personalContractLoans,
  personalLoanFundSettings,
  personalLoanPlanner,
  personalRecurringRules,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  allocTargetKey,
  buildLoanPlans,
  coverTarget,
  rateOn,
  spareEstimate,
  vnDate,
  type AllocPlanView,
  type ContractLoanFundView,
  type ContractLoanPlannerResponse,
  type ContractLoanPlannerSettings,
  type LoanFundingMode,
  type LoanPlanKey,
  type LoanWithState,
  type RecurringDraft,
  type SpareMonth,
} from '@cc/core';
import { loadLoanPayments, toLoanBase } from './contractLoans';
import { loadPlanViews } from './allocationRun';
import { loadCachedWalletsSummary } from './wallets';
import { parseJson } from './validate';

const DEFAULT_COVER_MONTHS = 12;
const DEFAULT_STRESS_MICRO = 20_000;
const DEFAULT_COMFORTABLE_PCT = 50;

const PLAN_KEYS = new Set<LoanPlanKey>(['contract', 'comfortable', 'fastest', 'custom']);
const PAY_EXTRA_VALUES = new Set<'interest_dates' | 'monthly'>(['interest_dates', 'monthly']);
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

type LoanRow = typeof personalContractLoans.$inferSelect;
type PlannerRow = typeof personalLoanPlanner.$inferSelect;

interface ActiveOwnerLoan {
  row: LoanRow;
  withState: LoanWithState;
  latestPrincipal: { date: string; createdAt: string } | null;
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

function sixCompleteMonthsWindow(today: string): { startDate: string; endDate: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const endDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const total = year * 12 + (month - 1) - 6;
  const sy = Math.floor(total / 12);
  const sm = (total % 12) + 1;
  const startDate = `${String(sy).padStart(4, '0')}-${String(sm).padStart(2, '0')}-01`;
  return { startDate, endDate };
}

async function loadSpareMonths(db: Db, userId: string, today: string): Promise<SpareMonth[]> {
  const { startDate, endDate } = sixCompleteMonthsWindow(today);
  const rows = await db.all<{ month: string; type: string; total: number }>(sql`
    SELECT substr(t.date, 1, 7) AS month, t.type AS type, SUM(t.amount) AS total
    FROM personal_transactions t
    INNER JOIN personal_wallets w ON w.id = t.wallet_id
    LEFT JOIN personal_contract_loan_payments lp
      ON lp.transaction_id = t.id AND lp.user_id = t.user_id
    WHERE t.user_id = ${userId}
      AND t.type IN ('income', 'expense')
      AND t.exclude_from_reports = 0
      AND w.currency = 'VND'
      AND t.date >= ${startDate}
      AND t.date < ${endDate}
      AND lp.id IS NULL
    GROUP BY substr(t.date, 1, 7), t.type
    ORDER BY month ASC
  `);

  const byMonth = new Map<string, SpareMonth>();
  for (const r of rows) {
    let entry = byMonth.get(r.month);
    if (!entry) {
      entry = { month: r.month, income: 0, spending: 0 };
      byMonth.set(r.month, entry);
    }
    const amt = Number(r.total) || 0;
    if (r.type === 'income') entry.income += amt;
    else if (r.type === 'expense') entry.spending += amt;
  }

  return [...byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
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
    const lPayments = paymentsByLoan.get(row.id) ?? [];
    const { terms, state } = toLoanBase(
      row,
      lRates,
      feesByLoan.get(row.id) ?? [],
      lPayments,
      figuresByLoan.get(row.id) ?? [],
      today,
    );

    let latestPrincipal: { date: string; createdAt: string } | null = null;
    for (const p of lPayments) {
      if (p.part !== 'principal') continue;
      if (
        latestPrincipal === null ||
        p.date > latestPrincipal.date ||
        (p.date === latestPrincipal.date && p.createdAt > latestPrincipal.createdAt)
      ) {
        latestPrincipal = { date: p.date, createdAt: p.createdAt };
      }
    }

    out.push({
      row,
      withState: { id: row.id, terms, state },
      latestPrincipal,
    });
  }
  return out;
}

function shareKindIdsForWallet(plan: AllocPlanView | null, walletId: string): Set<string> {
  const ids = new Set<string>();
  if (!plan) return ids;
  for (const k of plan.kinds) {
    const key = allocTargetKey({ type: k.targetType, id: k.targetId });
    if (k.targetType === 'wallet' && k.targetId === walletId) {
      ids.add(key);
    } else if (k.services.some((s) => s.walletId === walletId)) {
      ids.add(key);
    }
  }
  return ids;
}

/**
 * Computes principal collected into each loan-linked fund wallet since the latest principal
 * payment of that wallet's owner loans: sums drafted part amounts from confirmed `alloc_transfer`
 * items coming from the plan's extra line (off-top: `adoptedLineId`; share: house-fund percentage
 * line). Priority-fund (cover) top-ups never count, and amounts are never capped by the line's
 * current amount. Filtered in SQL by destination wallet and latest principal payment date.
 */
async function computeCollectedByWallet(
  db: Db,
  userId: string,
  loansByWallet: Map<string, ActiveOwnerLoan[]>,
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  for (const wid of loansByWallet.keys()) result.set(wid, 0);
  if (loansByWallet.size === 0) return result;

  const planner = await db
    .select({
      adoptedPlan: personalLoanPlanner.adoptedPlan,
      adoptedLineId: personalLoanPlanner.adoptedLineId,
    })
    .from(personalLoanPlanner)
    .where(eq(personalLoanPlanner.userId, userId))
    .get();

  if (!planner?.adoptedPlan || planner.adoptedPlan === 'contract') {
    return result;
  }

  // Latest principal payment per wallet across its owner loans
  const latestByWallet = new Map<string, { date: string; createdAt: string } | null>();
  const walletPredicates: SQL[] = [];
  for (const [wid, loans] of loansByWallet) {
    let latest: { date: string; createdAt: string } | null = null;
    for (const l of loans) {
      const lp = l.latestPrincipal;
      if (!lp) continue;
      if (
        latest === null ||
        lp.date > latest.date ||
        (lp.date === latest.date && lp.createdAt > latest.createdAt)
      ) {
        latest = lp;
      }
    }
    latestByWallet.set(wid, latest);
    if (latest !== null) {
      walletPredicates.push(
        sql`(json_extract(draft, '$.toWalletId') = ${wid} AND due_on >= ${latest.date})`,
      );
    } else {
      walletPredicates.push(sql`(json_extract(draft, '$.toWalletId') = ${wid})`);
    }
  }

  const [currentPlans, confirmedTransfers] = await Promise.all([
    planner.adoptedLineId === null
      ? loadPlanViews(db, userId, { currentOnly: true })
      : Promise.resolve([]),
    db.all<{
      dueOn: string;
      resolvedAt: string | null;
      meta: string | null;
      toWalletId: string | null;
    }>(sql`
      SELECT
        due_on AS dueOn,
        resolved_at AS resolvedAt,
        meta,
        json_extract(draft, '$.toWalletId') AS toWalletId
      FROM personal_planned_items
      WHERE user_id = ${userId}
        AND kind = 'alloc_transfer'
        AND status = 'confirmed'
        AND (${sql.join(walletPredicates, sql` OR `)})
    `),
  ]);

  const currentPlan = currentPlans[0] ?? null;
  const shareKindsByWallet = new Map<string, Set<string>>();
  if (planner.adoptedLineId === null && currentPlan !== null) {
    for (const wid of loansByWallet.keys()) {
      shareKindsByWallet.set(wid, shareKindIdsForWallet(currentPlan, wid));
    }
  }

  for (const item of confirmedTransfers) {
    const toWalletId = item.toWalletId;
    if (!toWalletId || !loansByWallet.has(toWalletId)) continue;

    const latest = latestByWallet.get(toWalletId) ?? null;
    if (latest !== null) {
      if (item.dueOn < latest.date) continue;
      if (item.dueOn === latest.date) {
        if (!item.resolvedAt || item.resolvedAt <= latest.createdAt) continue;
      }
    }

    if (!item.meta) continue;
    let parsedMeta: { parts?: unknown };
    try {
      parsedMeta = JSON.parse(item.meta) as { parts?: unknown };
    } catch {
      continue;
    }
    if (!Array.isArray(parsedMeta.parts)) continue;

    const shareKindIds = shareKindsByWallet.get(toWalletId);
    let itemCollected = 0;

    for (const rawPart of parsedMeta.parts) {
      if (!isPlainObject(rawPart)) continue;
      const amt = typeof rawPart.amount === 'number' && rawPart.amount > 0 ? rawPart.amount : 0;
      if (amt <= 0) continue;
      if (rawPart.reason === 'priority_fund') continue;

      const partLineId = typeof rawPart.lineId === 'string' ? rawPart.lineId : null;
      const partKindId = typeof rawPart.kindId === 'string' ? rawPart.kindId : null;

      if (planner.adoptedLineId !== null) {
        if (partLineId === planner.adoptedLineId) {
          itemCollected += amt;
        }
      } else if (shareKindIds && partKindId !== null && shareKindIds.has(partKindId)) {
        itemCollected += amt;
      }
    }

    if (itemCollected > 0) {
      result.set(toWalletId, (result.get(toWalletId) ?? 0) + itemCollected);
    }
  }

  return result;
}

export async function loadCollectedForWallet(
  db: Db,
  userId: string,
  walletId: string,
  today: string,
): Promise<number> {
  const loans = await loadActiveOwnerLoans(db, userId, today, { walletId });
  if (loans.length === 0) return 0;
  const loansByWallet = new Map<string, ActiveOwnerLoan[]>([[walletId, loans]]);
  const collectedMap = await computeCollectedByWallet(db, userId, loansByWallet);
  return collectedMap.get(walletId) ?? 0;
}

/**
 * Computes read-time #122 priority-fund overrides for every wallet linked to at least one
 * active owner-paid contract loan (spec §7, §15 L2/L4).
 *
 * §13 cost: 1 statement when user has no loan-linked fund wallets (0 rows read);
 * otherwise 7–11 statements (loans, rates, fees, payments, figures, fund settings, planner,
 * filtered confirmed alloc_transfers, plus current plan if in share mode); 0 writes.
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
  const [settingsRows, collectedByWallet] = await Promise.all([
    db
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
      .all(),
    computeCollectedByWallet(db, userId, loansByWallet),
  ]);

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
    const collected = collectedByWallet.get(walletId) ?? 0;
    overrides.set(walletId, {
      target: cover + collected,
      priority: true,
      dueMmdd: null,
    });
  }

  return overrides;
}

function parseExcludedMonths(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is string => typeof m === 'string' && MONTH_RE.test(m));
  } catch {
    return [];
  }
}

function plannerSettingsFromRow(row: PlannerRow | undefined): ContractLoanPlannerSettings {
  return {
    spareOverride: row?.spareOverride ?? null,
    margin: row?.margin ?? 0,
    excludedMonths: parseExcludedMonths(row?.excludedMonthsJson),
    comfortablePct: row?.comfortablePct ?? DEFAULT_COMFORTABLE_PCT,
    custom: row?.customMonthly ?? null,
    payExtra: row?.payExtra ?? 'interest_dates',
  };
}

function detectFundingMode(
  currentPlan: AllocPlanView | null,
  loanFundWalletIds: Set<string>,
): { mode: LoanFundingMode; shareBps: number } {
  if (!currentPlan || loanFundWalletIds.size === 0) {
    return { mode: 'off_top', shareBps: 0 };
  }

  let shareBps = 0;
  for (const k of currentPlan.kinds) {
    if (k.targetType === 'wallet' && loanFundWalletIds.has(k.targetId)) {
      shareBps += k.targetBps;
    } else if (k.services.length > 0) {
      let svcBps = 0;
      for (const s of k.services) {
        if (loanFundWalletIds.has(s.walletId)) svcBps += s.bps;
      }
      if (svcBps > 0) {
        shareBps += Math.round((k.targetBps * svcBps) / 10000);
      }
    }
  }

  return shareBps > 0 ? { mode: 'share', shareBps } : { mode: 'off_top', shareBps: 0 };
}

async function sumFixedLines(
  db: Db,
  userId: string,
  plan: AllocPlanView | null,
  excludeLineId: string | null,
): Promise<number> {
  if (!plan || plan.fixed.length === 0) return 0;

  const ruleIds = plan.fixed
    .filter((f) => f.id !== excludeLineId && f.ruleId !== null)
    .map((f) => f.ruleId!);

  const ruleAmountById = new Map<string, number>();
  if (ruleIds.length > 0) {
    const rules = await db
      .select({ id: personalRecurringRules.id, draft: personalRecurringRules.draft })
      .from(personalRecurringRules)
      .where(
        and(
          eq(personalRecurringRules.userId, userId),
          eq(personalRecurringRules.status, 'active'),
          inArray(personalRecurringRules.id, ruleIds),
        ),
      )
      .all();
    for (const r of rules) {
      try {
        const d = JSON.parse(r.draft) as RecurringDraft;
        if (typeof d.amount === 'number' && d.amount >= 0) {
          ruleAmountById.set(r.id, d.amount);
        }
      } catch {
        // ignore malformed draft
      }
    }
  }

  let sum = 0;
  for (const f of plan.fixed) {
    if (f.id === excludeLineId) continue;
    const amt = f.ruleId !== null ? (ruleAmountById.get(f.ruleId) ?? f.amount ?? 0) : (f.amount ?? 0);
    sum += amt;
  }
  return sum;
}

function primaryHouseWalletId(loans: ActiveOwnerLoan[], today: string): string | null {
  const candidates = loans.filter(
    (l) => l.row.fundWalletId !== null && !l.withState.state.paidOff && today < l.row.endDate,
  );
  if (candidates.length === 0) {
    return loans.find((l) => l.row.fundWalletId !== null)?.row.fundWalletId ?? null;
  }
  candidates.sort((a, b) => {
    const ra = rateOn(a.withState.terms.rates, today);
    const rb = rateOn(b.withState.terms.rates, today);
    if (rb !== ra) return rb - ra;
    if (a.row.startDate !== b.row.startDate) return a.row.startDate < b.row.startDate ? -1 : 1;
    return a.row.id < b.row.id ? -1 : 1;
  });
  return candidates[0]!.row.fundWalletId;
}

interface PlannerContext {
  response: ContractLoanPlannerResponse;
  plannerRow: PlannerRow | undefined;
  currentPlan: AllocPlanView | null;
  ownerLoans: ActiveOwnerLoan[];
}

async function computePlannerContext(
  db: Db,
  userId: string,
  today: string,
): Promise<PlannerContext> {
  const [plannerRow, spareMonths, ownerLoans, currentPlans] = await Promise.all([
    db
      .select()
      .from(personalLoanPlanner)
      .where(eq(personalLoanPlanner.userId, userId))
      .get(),
    loadSpareMonths(db, userId, today),
    loadActiveOwnerLoans(db, userId, today),
    loadPlanViews(db, userId, { currentOnly: true }),
  ]);

  const currentPlan = currentPlans[0] ?? null;
  const settings = plannerSettingsFromRow(plannerRow);
  const spare = spareEstimate(spareMonths, settings.excludedMonths, settings.spareOverride);

  const loanFundWalletIds = new Set<string>();
  for (const l of ownerLoans) {
    if (l.row.fundWalletId) loanFundWalletIds.add(l.row.fundWalletId);
  }

  const { mode: fundingMode, shareBps } = detectFundingMode(currentPlan, loanFundWalletIds);

  let available = 0;
  if (spare.amount !== null) {
    if (fundingMode === 'share') {
      const allFixedSum = await sumFixedLines(db, userId, currentPlan, null);
      const afterFixed = Math.max(0, spare.amount - settings.margin - allFixedSum);
      available = Math.round((afterFixed * shareBps) / 10000);
    } else {
      const otherFixedSum = await sumFixedLines(
        db,
        userId,
        currentPlan,
        plannerRow?.adoptedLineId ?? null,
      );
      available = Math.max(0, spare.amount - settings.margin - otherFixedSum);
    }
  }

  let fundAvailable = 0;
  if (spare.amount !== null && loanFundWalletIds.size > 0) {
    const summary = await loadCachedWalletsSummary(db, userId);
    for (const wid of loanFundWalletIds) {
      fundAvailable += Math.max(
        0,
        summary.vndValues.get(wid) ?? summary.walletBalances.get(wid) ?? 0,
      );
    }
  }

  const plans =
    spare.amount === null
      ? []
      : buildLoanPlans({
          loans: ownerLoans.map((l) => l.withState),
          today,
          available,
          comfortablePct: settings.comfortablePct,
          custom: settings.custom,
          payExtra: settings.payExtra,
          fundAvailable,
        });

  const adoptedLine =
    plannerRow?.adoptedLineId && currentPlan
      ? (currentPlan.fixed.find((f) => f.id === plannerRow.adoptedLineId) ?? null)
      : null;
  const adoptedLineAmount = adoptedLine?.amount ?? null;

  return {
    response: {
      spare: {
        amount: spare.amount,
        basedOn: spare.basedOn,
        weak: spare.weak,
        months: spareMonths,
      },
      margin: settings.margin,
      available,
      fundingMode,
      plans,
      adopted: plannerRow?.adoptedPlan ?? null,
      adoptedLineAmount,
      settings,
    },
    plannerRow,
    currentPlan,
    ownerLoans,
  };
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

  let collected = 0;
  if (loans.length > 0) {
    const loansByWallet = new Map<string, ActiveOwnerLoan[]>([[walletId, loans]]);
    const collectedMap = await computeCollectedByWallet(db, userId, loansByWallet);
    collected = collectedMap.get(walletId) ?? 0;
  }

  const have = summary.vndValues.get(walletId) ?? summary.walletBalances.get(walletId) ?? 0;

  return {
    coverMonths,
    stressMicro,
    cover,
    collected,
    target: cover + collected,
    have,
  };
}

function parseNonNegInt(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v;
}

export function contractLoanPlannerRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // §13 cost: ~10 statements (planner row, 6-month spare aggregate, loans + 4 child tables,
  // current plan + lines + services, optional recurring rules); reads tens–hundreds of rows, writes 0.
  app.get('/me/personal/loans/planner', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const today = vnDate(new Date());
    const ctx = await computePlannerContext(db, user.id, today);
    return c.json(ctx.response, 200);
  });

  // §13 cost: ~12 statements (read planner row + 1 upsert + computePlannerContext);
  // reads tens–hundreds of rows, writes 1 row.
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

    const cur = plannerSettingsFromRow(existing);

    let spareOverride = cur.spareOverride;
    if (body.spareOverride !== undefined) {
      spareOverride =
        body.spareOverride === null ? null : parseNonNegInt(body.spareOverride, 'spareOverride');
    }

    let margin = cur.margin;
    if (body.margin !== undefined) {
      margin = parseNonNegInt(body.margin, 'margin');
    }

    let excludedMonths = cur.excludedMonths;
    if (body.excludedMonths !== undefined) {
      if (!Array.isArray(body.excludedMonths)) {
        throw new ApiError('VALIDATION', 422, 'Invalid excludedMonths');
      }
      const cleaned: string[] = [];
      for (const m of body.excludedMonths) {
        if (typeof m !== 'string' || !MONTH_RE.test(m)) {
          throw new ApiError('VALIDATION', 422, 'Invalid excludedMonths entry');
        }
        if (!cleaned.includes(m)) cleaned.push(m);
      }
      excludedMonths = cleaned.sort();
    }

    let comfortablePct = cur.comfortablePct;
    if (body.comfortablePct !== undefined) {
      comfortablePct = parseNonNegInt(body.comfortablePct, 'comfortablePct');
      if (comfortablePct > 100) {
        throw new ApiError('VALIDATION', 422, 'Invalid comfortablePct');
      }
    }

    let custom = cur.custom;
    if (body.custom !== undefined) {
      custom = body.custom === null ? null : parseNonNegInt(body.custom, 'custom');
    }

    let payExtra = cur.payExtra;
    if (body.payExtra !== undefined) {
      if (
        typeof body.payExtra !== 'string' ||
        !PAY_EXTRA_VALUES.has(body.payExtra as 'interest_dates' | 'monthly')
      ) {
        throw new ApiError('VALIDATION', 422, 'Invalid payExtra');
      }
      payExtra = body.payExtra as 'interest_dates' | 'monthly';
    }

    const now = nowIso();
    await db
      .insert(personalLoanPlanner)
      .values({
        userId: user.id,
        spareOverride,
        margin,
        excludedMonthsJson: JSON.stringify(excludedMonths),
        comfortablePct,
        customMonthly: custom,
        payExtra,
        adoptedPlan: existing?.adoptedPlan ?? null,
        adoptedLineId: existing?.adoptedLineId ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalLoanPlanner.userId,
        set: {
          spareOverride,
          margin,
          excludedMonthsJson: JSON.stringify(excludedMonths),
          comfortablePct,
          customMonthly: custom,
          payExtra,
          updatedAt: now,
        },
      });

    const today = vnDate(new Date());
    const ctx = await computePlannerContext(db, user.id, today);

    // Sync the adopted off-top fixed line when the adopted plan's monthlyExtra changed.
    if (
      ctx.plannerRow?.adoptedPlan &&
      ctx.response.fundingMode === 'off_top' &&
      ctx.currentPlan !== null
    ) {
      const chosen = ctx.response.plans.find((p) => p.key === ctx.plannerRow!.adoptedPlan);
      const existingLine = ctx.plannerRow.adoptedLineId
        ? ctx.currentPlan.fixed.find((f) => f.id === ctx.plannerRow!.adoptedLineId)
        : undefined;
      if (chosen && existingLine) {
        if (chosen.monthlyExtra > 0 && existingLine.amount !== chosen.monthlyExtra) {
          await db
            .update(personalAllocPlanLines)
            .set({ amount: chosen.monthlyExtra })
            .where(
              and(
                eq(personalAllocPlanLines.id, existingLine.id),
                eq(personalAllocPlanLines.planId, ctx.currentPlan.id),
                eq(personalAllocPlanLines.userId, user.id),
              ),
            );
          ctx.response.adoptedLineAmount = chosen.monthlyExtra;
        } else if (chosen.monthlyExtra === 0) {
          await db.batch([
            db
              .delete(personalAllocPlanLines)
              .where(
                and(
                  eq(personalAllocPlanLines.id, existingLine.id),
                  eq(personalAllocPlanLines.planId, ctx.currentPlan.id),
                  eq(personalAllocPlanLines.userId, user.id),
                ),
              ),
            db
              .update(personalLoanPlanner)
              .set({ adoptedLineId: null, updatedAt: now })
              .where(eq(personalLoanPlanner.userId, user.id)),
          ]);
          ctx.response.adoptedLineAmount = null;
        }
      }
    }

    return c.json(ctx.response, 200);
  });

  // §13 cost: ~12 statements (computePlannerContext + 1 atomic db.batch of 1–2 writes + recompute
  // response without extra reads); reads tens–hundreds of rows, writes 1–2 rows (planner + fixed line).
  app.post('/me/personal/loans/planner/adopt', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<unknown>(c);
    if (!isPlainObject(body) || typeof body.plan !== 'string' || !PLAN_KEYS.has(body.plan as LoanPlanKey)) {
      throw new ApiError('VALIDATION', 422, 'Invalid plan');
    }
    const planKey = body.plan as LoanPlanKey;

    const db = getDb(c.env);
    const today = vnDate(new Date());
    const ctx = await computePlannerContext(db, user.id, today);

    const chosen = ctx.response.plans.find((p) => p.key === planKey);
    if (!chosen) {
      throw new ApiError('VALIDATION', 422, 'Plan is not available');
    }

    const prevAdoptedLineId = ctx.plannerRow?.adoptedLineId ?? null;
    let nextAdoptedLineId: string | null = prevAdoptedLineId;
    const now = nowIso();
    const stmts: BatchItem<'sqlite'>[] = [];

    if (ctx.response.fundingMode === 'off_top' && ctx.currentPlan !== null) {
      const houseWalletId = primaryHouseWalletId(ctx.ownerLoans, today);
      const existingLine =
        prevAdoptedLineId !== null
          ? ctx.currentPlan.fixed.find((f) => f.id === prevAdoptedLineId)
          : undefined;

      if (chosen.monthlyExtra > 0 && houseWalletId !== null) {
        if (existingLine) {
          stmts.push(
            db
              .update(personalAllocPlanLines)
              .set({
                amount: chosen.monthlyExtra,
                walletId: houseWalletId,
              })
              .where(
                and(
                  eq(personalAllocPlanLines.id, existingLine.id),
                  eq(personalAllocPlanLines.planId, ctx.currentPlan.id),
                  eq(personalAllocPlanLines.userId, user.id),
                ),
              ) as unknown as BatchItem<'sqlite'>,
          );
          nextAdoptedLineId = existingLine.id;
        } else {
          const lineId = newId();
          const sortOrder = ctx.currentPlan.fixed.length;
          stmts.push(
            db.insert(personalAllocPlanLines).values({
              id: lineId,
              planId: ctx.currentPlan.id,
              userId: user.id,
              lineType: 'fixed',
              sortOrder,
              targetType: null,
              targetId: null,
              walletId: houseWalletId,
              ruleId: null,
              amount: chosen.monthlyExtra,
              bps: null,
            }) as unknown as BatchItem<'sqlite'>,
          );
          nextAdoptedLineId = lineId;
        }
      } else if (existingLine) {
        stmts.push(
          db
            .delete(personalAllocPlanLines)
            .where(
              and(
                eq(personalAllocPlanLines.id, existingLine.id),
                eq(personalAllocPlanLines.planId, ctx.currentPlan.id),
                eq(personalAllocPlanLines.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );
        nextAdoptedLineId = null;
      } else {
        nextAdoptedLineId = null;
      }
    } else if (ctx.response.fundingMode === 'share') {
      if (prevAdoptedLineId !== null) {
        stmts.push(
          db
            .delete(personalAllocPlanLines)
            .where(
              and(
                eq(personalAllocPlanLines.id, prevAdoptedLineId),
                eq(personalAllocPlanLines.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );
      }
      nextAdoptedLineId = null;
    }

    const cur = plannerSettingsFromRow(ctx.plannerRow);
    stmts.push(
      db
        .insert(personalLoanPlanner)
        .values({
          userId: user.id,
          spareOverride: cur.spareOverride,
          margin: cur.margin,
          excludedMonthsJson: JSON.stringify(cur.excludedMonths),
          comfortablePct: cur.comfortablePct,
          customMonthly: cur.custom,
          payExtra: cur.payExtra,
          adoptedPlan: planKey,
          adoptedLineId: nextAdoptedLineId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: personalLoanPlanner.userId,
          set: {
            adoptedPlan: planKey,
            adoptedLineId: nextAdoptedLineId,
            updatedAt: now,
          },
        }) as unknown as BatchItem<'sqlite'>,
    );

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const updated = await computePlannerContext(db, user.id, today);
    return c.json(updated.response, 200);
  });

  // §13 cost: ~10 statements (wallet, fund settings, linked owner loans + 4 child tables,
  // wallet balance summary, planner + filtered confirmed alloc_transfers); reads small, writes 0.
  app.get('/me/personal/loans/funds/:walletId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('walletId');
    const db = getDb(c.env);
    const today = vnDate(new Date());
    const view = await buildFundView(db, user.id, walletId, today);
    return c.json(view, 200);
  });

  // §13 cost: ~14 statements (wallet + fund settings + linked-loan check + 1 upsert + buildFundView);
  // reads small, writes 1 row.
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
