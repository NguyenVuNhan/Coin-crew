import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanDayTriggers,
  personalAllocPlanLines,
  personalAllocPlanLoans,
  personalAllocPlanServices,
  personalAllocPlans,
  personalAllocWallets,
  personalAssets,
  personalCategories,
  personalCategoryVisibility,
  personalLoanFundSettings,
  personalPlannedItems,
  personalRecurringRules,
  personalTransactions,
  personalWalletRates,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  AllocLockError,
  allocTargetKey,
  buildSuggestion,
  heldByKindAndWallet,
  isCategoryVisibleIn,
  loanLineAmount,
  nextDueDate,
  nextOccurrenceAfter,
  occurrencesBetween,
  parseAllocTargetKey,
  planLoanMonthly,
  rateOn,
  replayEntryVndAmounts,
  vnDate,
  yearlyFundNeed,
  type AcceptResponse,
  type AllocConfirmBatchInput,
  type AllocConfirmBatchResult,
  type AllocLoanSummary,
  type AllocLoanSummaryItem,
  type AllocPlanFixedLineView,
  type AllocPlanKindLineView,
  type AllocPlanLoanLineView,
  type AllocPlanServiceView,
  type AllocPlanView,
  type AllocTargetType,
  type BreakdownAssetRowView,
  type BreakdownResponse,
  type BreakdownWalletRowView,
  type CalcEntry,
  type CategoryView,
  type DistributionResponse,
  type DistributionRowView,
  type Earmark,
  type EntryView,
  type HeldTarget,
  type KindWallets,
  type PersonalEntryType,
  type PlannedItemView,
  type RecurringDraft,
  type RecurringSchedule,
  type SuggestInput,
  type SuggestLine,
  type SuggestPlan,
  type SuggestResponse,
  type Suggestion,
  type WalletKind,
} from '@cc/core';
import { loadCachedWalletsSummary, type CachedWalletsSummary } from './wallets';
import { parseJson, requireDate } from './validate';
import { loadLoanFundOverrides, loadPlannerContext } from './contractLoanPlanner';
import { chunk } from './importWrite';
import { plannedKinds, type PlannedItemRow } from './planned';

const MAX_ALLOC_BATCH_IDS = 50;
const ALLOC_SKIP_BATCH_SIZE = 50;

interface AllocWalletRow {
  walletId: string;
  fundTarget: number | null;
  fundTargetCurrency: string | null;
  fundDueMmdd: string | null;
  fundPriority: number;
}

function addOneMonthYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const year = y ?? 1970;
  const month = m ?? 1;
  const day = d ?? 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const maxDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function estimateMonthlyPaydaysLeft(today: string, dueDate: string): number {
  const [ty, tm, td] = today.split('-').map(Number);
  const [dy, dm, dd] = dueDate.split('-').map(Number);
  const months = ((dy ?? 1970) - (ty ?? 1970)) * 12 + ((dm ?? 1) - (tm ?? 1));
  return Math.max(1, months + ((dd ?? 1) >= (td ?? 1) ? 1 : 0));
}

/** The user's plans with their lines and services; `planId` or `currentOnly` narrows to one. */
export async function loadPlanViews(
  db: Db,
  userId: string,
  only: { planId?: string; currentOnly?: boolean; outOwnLoan?: { value: boolean } } = {},
): Promise<AllocPlanView[]> {
  const planWhere =
    only.planId !== undefined
      ? and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.id, only.planId))
      : only.currentOnly
        ? and(eq(personalAllocPlans.userId, userId), eq(personalAllocPlans.isCurrent, 1))
        : eq(personalAllocPlans.userId, userId);
  const [plans, lines, services, loanLines] = await Promise.all([
    db
      .select({
        id: personalAllocPlans.id,
        name: personalAllocPlans.name,
        isCurrent: personalAllocPlans.isCurrent,
        sortOrder: personalAllocPlans.sortOrder,
        leanPreset: personalAllocPlans.leanPreset,
        roundStep: personalAllocPlans.roundStep,
        priorityCapPct: personalAllocPlans.priorityCapPct,
        triggerRuleId: personalAllocPlans.triggerRuleId,
        triggerCategoryId: personalAllocPlans.triggerCategoryId,
        triggerWalletId: personalAllocPlans.triggerWalletId,
        triggerDay: personalAllocPlanDayTriggers.day,
        ...(only.outOwnLoan
          ? {
              hasOwnLoan: sql<number>`EXISTS (SELECT 1 FROM personal_contract_loans WHERE user_id = ${userId} AND paid_by = 'owner' AND archived_at IS NULL)`,
            }
          : {}),
      })
      .from(personalAllocPlans)
      .leftJoin(
        personalAllocPlanDayTriggers,
        eq(personalAllocPlanDayTriggers.planId, personalAllocPlans.id),
      )
      .where(planWhere)
      .orderBy(asc(personalAllocPlans.sortOrder), asc(personalAllocPlans.createdAt))
      .all(),
    db
      .select({
        id: personalAllocPlanLines.id,
        planId: personalAllocPlanLines.planId,
        lineType: personalAllocPlanLines.lineType,
        targetType: personalAllocPlanLines.targetType,
        targetId: personalAllocPlanLines.targetId,
        walletId: personalAllocPlanLines.walletId,
        ruleId: personalAllocPlanLines.ruleId,
        amount: personalAllocPlanLines.amount,
        bps: personalAllocPlanLines.bps,
      })
      .from(personalAllocPlanLines)
      .where(eq(personalAllocPlanLines.userId, userId))
      .orderBy(asc(personalAllocPlanLines.sortOrder))
      .all(),
    db
      .select({
        planId: personalAllocPlanServices.planId,
        targetType: personalAllocPlanServices.targetType,
        targetId: personalAllocPlanServices.targetId,
        walletId: personalAllocPlanServices.walletId,
        bps: personalAllocPlanServices.bps,
      })
      .from(personalAllocPlanServices)
      .where(eq(personalAllocPlanServices.userId, userId))
      .orderBy(asc(personalAllocPlanServices.walletId))
      .all(),
    db
      .select({
        planId: personalAllocPlanLoans.planId,
        loanId: personalAllocPlanLoans.loanId,
        mode: personalAllocPlanLoans.mode,
        amount: personalAllocPlanLoans.amount,
        bps: personalAllocPlanLoans.bps,
      })
      .from(personalAllocPlanLoans)
      .where(eq(personalAllocPlanLoans.userId, userId))
      .orderBy(asc(personalAllocPlanLoans.sortOrder))
      .all(),
  ]);

  if (only.outOwnLoan && plans.length > 0) {
    only.outOwnLoan.value = Boolean((plans[0] as { hasOwnLoan?: number }).hasOwnLoan);
  }

  const servicesByLine = new Map<string, AllocPlanServiceView[]>();
  for (const s of services) {
    const key = `${s.planId} ${s.targetType}:${s.targetId}`;
    const list = servicesByLine.get(key) ?? [];
    list.push({ walletId: s.walletId, bps: s.bps });
    servicesByLine.set(key, list);
  }

  const fixedByPlan = new Map<string, AllocPlanFixedLineView[]>();
  const kindsByPlan = new Map<string, AllocPlanKindLineView[]>();
  for (const l of lines) {
    const key =
      l.targetType !== null && l.targetId !== null
        ? allocTargetKey({ type: l.targetType, id: l.targetId })
        : null;
    if (l.lineType === 'fixed') {
      const list = fixedByPlan.get(l.planId) ?? [];
      list.push({ id: l.id, kindId: key, walletId: l.walletId, ruleId: l.ruleId, amount: l.amount });
      fixedByPlan.set(l.planId, list);
    } else if (l.targetType !== null && l.targetId !== null) {
      const list = kindsByPlan.get(l.planId) ?? [];
      list.push({
        targetType: l.targetType,
        targetId: l.targetId,
        targetBps: l.bps ?? 0,
        services: servicesByLine.get(`${l.planId} ${key}`) ?? [],
      });
      kindsByPlan.set(l.planId, list);
    }
  }

  const loansByPlan = new Map<string, AllocPlanLoanLineView[]>();
  for (const l of loanLines) {
    const list = loansByPlan.get(l.planId) ?? [];
    list.push({ loanId: l.loanId, mode: l.mode, amount: l.amount, bps: l.bps });
    loansByPlan.set(l.planId, list);
  }

  return plans.map((p) => ({
    id: p.id,
    name: p.name,
    isCurrent: Boolean(p.isCurrent),
    sortOrder: p.sortOrder,
    leanPreset: p.leanPreset,
    roundStep: p.roundStep,
    priorityCapPct: p.priorityCapPct,
    trigger: {
      ruleId: p.triggerRuleId,
      categoryId: p.triggerCategoryId,
      walletId: p.triggerWalletId,
      ...(p.triggerDay !== null ? { dayOfMonth: p.triggerDay } : {}),
    },
    fixed: fixedByPlan.get(p.id) ?? [],
    kinds: kindsByPlan.get(p.id) ?? [],
    loans: loansByPlan.get(p.id) ?? [],
  }));
}

/**
 * Every category of the user with its name and the (not archived) wallets where it is visible
 * (`isCategoryVisibleIn`, default visibility included; spec §11c, B1/B3).
 */
export async function loadCategoryWallets(
  db: Db,
  userId: string,
  knownWallets?: { id: string; kind: WalletKind; archived: boolean }[],
): Promise<Map<string, { name: string; walletIds: string[] }>> {
  const [cats, overrides, wallets] = await Promise.all([
    db
      .select({
        id: personalCategories.id,
        parentId: personalCategories.parentId,
        type: personalCategories.type,
        name: personalCategories.name,
      })
      .from(personalCategories)
      .where(eq(personalCategories.userId, userId))
      .all(),
    db
      .select({
        categoryId: personalCategoryVisibility.categoryId,
        walletId: personalCategoryVisibility.walletId,
        visible: personalCategoryVisibility.visible,
      })
      .from(personalCategoryVisibility)
      .where(eq(personalCategoryVisibility.userId, userId))
      .all(),
    knownWallets
      ? Promise.resolve(knownWallets)
      : db
          .select({
            id: personalWallets.id,
            kind: personalWalletSettings.kind,
            archivedAt: personalWalletSettings.archivedAt,
          })
          .from(personalWallets)
          .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
          .where(eq(personalWallets.userId, userId))
          .all()
          .then((rows) =>
            rows.map((w) => ({
              id: w.id,
              kind: (w.kind ?? 'everyday') as WalletKind,
              archived: w.archivedAt !== null,
            })),
          ),
  ]);

  const prefix = `${userId}:`;
  const views: CategoryView[] = cats.map((c) => ({
    id: c.id,
    parentId: c.parentId,
    type: c.type as 'expense' | 'income',
    name: c.name,
    icon: '',
    hidden: false,
    sortOrder: 0,
    starterKey: c.id.startsWith(prefix) ? c.id.slice(prefix.length) : null,
    walletOverrides: overrides
      .filter((o) => o.categoryId === c.id)
      .map((o) => ({ walletId: o.walletId, visible: Boolean(o.visible) })),
  }));
  const active = wallets.filter((w) => !w.archived);
  return new Map(
    views.map((v) => [
      v.id,
      {
        name: v.name,
        walletIds: active
          .filter((w) => isCategoryVisibleIn(v, views, w))
          .map((w) => w.id),
      },
    ]),
  );
}

/** A plan's lines as held targets; a category carries the wallets where it is visible. */
function planTargets(
  plan: AllocPlanView | null,
  categories: Map<string, { name: string; walletIds: string[] }>,
): HeldTarget[] {
  return (plan?.kinds ?? []).map((k) => ({
    type: k.targetType,
    id: k.targetId,
    ...(k.targetType === 'category'
      ? { walletIds: categories.get(k.targetId)?.walletIds ?? [] }
      : {}),
  }));
}

/** A target key's display name: the category, asset or wallet name. */
function targetNamer(
  categories: Map<string, { name: string }>,
  assets: { id: string; name: string }[],
  wallets: { id: string; name: string }[],
): (key: string) => string | null {
  const names: Record<AllocTargetType, Map<string, string>> = {
    category: new Map([...categories].map(([id, c]) => [id, c.name])),
    asset: new Map(assets.map((a) => [a.id, a.name])),
    wallet: new Map(wallets.map((w) => [w.id, w.name])),
  };
  return (key) => {
    const t = parseAllocTargetKey(key);
    return t ? (names[t.type].get(t.id) ?? null) : null;
  };
}

/**
 * A line's wallet split: the saved services, or — when none are saved — the wallets that use
 * its target (B3), split evenly (remainder bps to the first wallets).
 */
function effectiveServices(
  saved: AllocPlanServiceView[],
  kindId: string,
  kindWallets: KindWallets[],
): AllocPlanServiceView[] {
  if (saved.length > 0) return saved;
  const walletIds = kindWallets.find((k) => k.kindId === kindId)?.walletIds ?? [];
  if (walletIds.length === 0) return [];
  const base = Math.floor(10000 / walletIds.length);
  let rest = 10000 - base * walletIds.length;
  return walletIds.map((walletId) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { walletId, bps: base + extra };
  });
}

async function loadAssetNames(db: Db, userId: string): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: personalAssets.id, name: personalAssets.name })
    .from(personalAssets)
    .where(eq(personalAssets.userId, userId))
    .all();
}

function lineKey(k: AllocPlanKindLineView): string {
  return allocTargetKey({ type: k.targetType, id: k.targetId });
}

function parseEarmarks(
  rows: { transactionId: string | null; meta: string | null }[],
): Earmark[] {
  const earmarks: Earmark[] = [];
  for (const r of rows) {
    if (!r.transactionId || !r.meta) continue;
    try {
      const parsed = JSON.parse(r.meta) as { parts?: unknown };
      if (!Array.isArray(parsed.parts)) continue;
      const parts: { kindId: string; vnd: number }[] = [];
      for (const p of parsed.parts) {
        if (!p || typeof p !== 'object') continue;
        const obj = p as Record<string, unknown>;
        const kindId = typeof obj.kindId === 'string' && obj.kindId.length > 0 ? obj.kindId : null;
        const rawVnd = typeof obj.vnd === 'number' ? obj.vnd : typeof obj.amount === 'number' ? obj.amount : 0;
        if (kindId !== null && Number.isFinite(rawVnd) && rawVnd > 0) {
          parts.push({ kindId, vnd: Math.round(rawVnd) });
        }
      }
      if (parts.length > 0) {
        earmarks.push({ transactionId: r.transactionId, parts });
      }
    } catch {
      // ignore malformed meta
    }
  }
  return earmarks;
}

async function computeHeld(
  db: Db,
  userId: string,
  summary: CachedWalletsSummary,
  targets: HeldTarget[],
  earmarks: Earmark[],
) {
  // Every entry is replayed: earmarks follow transfers and buys, and money recorded in a
  // category line counts as put in (expense) or taken out (income) (B2).
  const [txRows, rateRows] = await Promise.all([
    db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
        amount: personalTransactions.amount,
        date: personalTransactions.date,
        time: personalTransactions.time,
        createdAt: personalTransactions.createdAt,
        transferId: personalTransactions.transferId,
        excludeFromReports: personalTransactions.excludeFromReports,
        assetId: personalTransactions.assetId,
        quantity: personalTransactions.quantity,
        categoryId: personalTransactions.categoryId,
      })
      .from(personalTransactions)
      .where(eq(personalTransactions.userId, userId))
      .all(),
    // Rates only matter for non-VND wallets.
    summary.wallets.some((w) => w.currency !== 'VND')
      ? db
          .select({
            walletId: personalWalletRates.walletId,
            forAmount: personalWalletRates.forAmount,
            vndAmount: personalWalletRates.vndAmount,
            setOn: personalWalletRates.setOn,
          })
          .from(personalWalletRates)
          .where(eq(personalWalletRates.userId, userId))
          .all()
      : Promise.resolve([]),
  ]);

  const entries = txRows.map((e) => ({
    id: e.id,
    walletId: e.walletId,
    type: e.type as PersonalEntryType,
    amount: e.amount,
    date: e.date,
    time: e.time ?? null,
    createdAt: e.createdAt,
    transferId: e.transferId ?? null,
    excludeFromReports: Boolean(e.excludeFromReports),
    assetId: e.assetId ?? null,
    quantity: e.quantity ?? null,
    categoryId: e.categoryId ?? null,
  }));

  const entryVnd: Map<string, number | null> =
    entries.length > 0
      ? replayEntryVndAmounts(summary.wallets, entries as CalcEntry[], { rates: rateRows }).entryVnd
      : new Map();

  const heldWallets = summary.wallets.map((w) => {
    const vndValue = summary.vndValues.get(w.id) ?? null;
    const holdings = summary.holdingsByWallet.get(w.id) ?? [];
    let holdingsCostVnd = 0;
    for (const h of holdings) {
      holdingsCostVnd += h.costVnd ?? 0;
    }
    const cashVnd = vndValue === null ? null : vndValue - holdingsCostVnd;
    return {
      id: w.id,
      kind: w.kind,
      cashVnd,
      archived: w.archived,
    };
  });

  const heldHoldings: { walletId: string; assetId: string; costVnd: number | null }[] = [];
  for (const [walletId, list] of summary.holdingsByWallet.entries()) {
    for (const h of list) {
      heldHoldings.push({
        walletId,
        assetId: h.assetId,
        costVnd: h.costVnd,
      });
    }
  }

  return heldByKindAndWallet({
    wallets: heldWallets,
    holdings: heldHoldings,
    targets,
    entries,
    entryVnd,
    earmarks,
  });
}

function roundPct(vnd: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((vnd / total) * 1000) / 10;
}

export function allocationRunRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/allocation/distribution', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const byParam = c.req.query('by') ?? 'kind';
    if (byParam !== 'kind' && byParam !== 'wallet') {
      throw new ApiError('VALIDATION', 422, 'Invalid by parameter');
    }

    const db = getDb(c.env);
    const [summary, categories, assetRows, plans, plannedRows] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      loadCategoryWallets(db, user.id),
      loadAssetNames(db, user.id),
      loadPlanViews(db, user.id, { currentOnly: true }),
      db
        .select({
          id: personalPlannedItems.id,
          kind: personalPlannedItems.kind,
          status: personalPlannedItems.status,
          transactionId: personalPlannedItems.transactionId,
          meta: personalPlannedItems.meta,
          dueOn: personalPlannedItems.dueOn,
          createdOn: personalPlannedItems.createdOn,
        })
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.userId, user.id),
            or(
              and(
                eq(personalPlannedItems.kind, 'alloc_transfer'),
                eq(personalPlannedItems.status, 'confirmed'),
              ),
              and(
                eq(personalPlannedItems.kind, 'alloc_suggestion'),
                eq(personalPlannedItems.status, 'waiting'),
              ),
            ),
          ),
        )
        .orderBy(desc(personalPlannedItems.dueOn), desc(personalPlannedItems.createdOn))
        .all(),
    ]);

    const earmarks = parseEarmarks(
      plannedRows.filter((r) => r.kind === 'alloc_transfer' && r.status === 'confirmed'),
    );
    const waitingSuggestion = plannedRows.find(
      (r) => r.kind === 'alloc_suggestion' && r.status === 'waiting',
    );

    // Without a plan each wallet is its own line (whole VND value), so the tab is never empty.
    const currentPlan = plans[0] ?? null;
    const targets: HeldTarget[] = currentPlan
      ? planTargets(currentPlan, categories)
      : summary.wallets.filter((w) => !w.archived).map((w) => ({ type: 'wallet', id: w.id }));
    const held = await computeHeld(db, user.id, summary, targets, earmarks);

    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    const nameOf = targetNamer(categories, assetRows, summary.wallets);

    let waitingToInvest = 0;
    for (const r of held.rows) {
      if (r.kindId === null) waitingToInvest += r.vnd;
    }

    const unrated = held.unratedWalletIds
      .map((walletId) => {
        const w = walletById.get(walletId);
        if (!w) return null;
        return { walletId: w.id, name: w.name, currency: w.currency };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Rows are keyed by line (target key) or by wallet; targets in bps of the total.
    const agg = new Map<string, { vnd: number; pending: number }>();
    const targetBps = new Map<string, number>();
    const touch = (id: string) => {
      if (!agg.has(id)) agg.set(id, { vnd: 0, pending: 0 });
      return agg.get(id)!;
    };
    for (const r of held.rows) {
      if (r.kindId === null) continue;
      const cur = touch(byParam === 'kind' ? r.kindId : r.walletId);
      cur.vnd += r.vnd;
      cur.pending += r.pending;
    }
    const totalKindBps = (currentPlan?.kinds ?? []).reduce((sum, k) => sum + k.targetBps, 0);
    for (const k of currentPlan?.kinds ?? []) {
      const key = lineKey(k);
      const normBps = totalKindBps > 0 ? (k.targetBps * 10000) / totalKindBps : 0;
      if (byParam === 'kind') {
        targetBps.set(key, normBps);
        touch(key);
        continue;
      }
      const activeSvcs = effectiveServices(k.services, key, held.kindWallets).filter((s) => {
        const w = walletById.get(s.walletId);
        return w !== undefined && !w.archived;
      });
      const activeSum = activeSvcs.reduce((sum, x) => sum + x.bps, 0);
      if (activeSum <= 0) continue;
      for (const s of activeSvcs) {
        targetBps.set(s.walletId, (targetBps.get(s.walletId) ?? 0) + (normBps * s.bps) / activeSum);
        touch(s.walletId);
      }
    }

    let totalVnd = 0;
    for (const v of agg.values()) totalVnd += v.vnd;

    const rows: DistributionRowView[] = [...agg.entries()].map(([id, val]) => {
      const bps = targetBps.get(id);
      const targetVnd = bps !== undefined ? Math.round((totalVnd * bps) / 10000) : null;
      return {
        id,
        name: (byParam === 'kind' ? nameOf(id) : walletById.get(id)?.name) ?? id,
        vnd: val.vnd,
        pending: val.pending,
        pct: roundPct(val.vnd, totalVnd),
        targetPct: bps !== undefined ? Math.round(bps) / 100 : null,
        gap: targetVnd !== null ? val.vnd - targetVnd : null,
      };
    });
    rows.sort((a, b) => {
      if (b.vnd !== a.vnd) return b.vnd - a.vnd;
      const ta = a.targetPct ?? -1;
      const tb = b.targetPct ?? -1;
      if (tb !== ta) return tb - ta;
      return a.name.localeCompare(b.name);
    });

    const resBody: DistributionResponse = {
      rows,
      waitingToInvest,
      unrated,
      plan: currentPlan ? { id: currentPlan.id, name: currentPlan.name } : null,
      waitingSuggestionId: waitingSuggestion?.id ?? null,
    };
    return c.json(resBody, 200);
  });

  app.get('/me/personal/allocation/breakdown', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const kindIdParam = c.req.query('kindId') ?? null;
    const walletIdParam = c.req.query('walletId') ?? null;

    if ((kindIdParam === null && walletIdParam === null) || (kindIdParam !== null && walletIdParam !== null)) {
      throw new ApiError('VALIDATION', 422, 'Provide exactly one of kindId or walletId');
    }
    const target = kindIdParam !== null ? parseAllocTargetKey(kindIdParam) : null;
    if (kindIdParam !== null && target === null) {
      throw new ApiError('VALIDATION', 422, 'Invalid kindId');
    }

    const db = getDb(c.env);
    const [summary, categories, assetRows, plans, earmarkRows] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      loadCategoryWallets(db, user.id),
      loadAssetNames(db, user.id),
      loadPlanViews(db, user.id, { currentOnly: true }),
      db
        .select({
          transactionId: personalPlannedItems.transactionId,
          meta: personalPlannedItems.meta,
        })
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.kind, 'alloc_transfer'),
            eq(personalPlannedItems.status, 'confirmed'),
          ),
        )
        .all(),
    ]);

    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    const assetById = new Map(assetRows.map((a) => [a.id, a]));
    const nameOf = targetNamer(categories, assetRows, summary.wallets);

    if (kindIdParam !== null && nameOf(kindIdParam) === null) {
      throw new ApiError('NOT_FOUND', 404, 'Line target not found');
    }
    if (walletIdParam !== null && !walletById.has(walletIdParam)) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    // A line's breakdown counts that one target; a wallet's counts the current plan's lines.
    const targets: HeldTarget[] =
      target !== null
        ? [
            target.type === 'category'
              ? { ...target, walletIds: categories.get(target.id)?.walletIds ?? [] }
              : target,
          ]
        : planTargets(plans[0] ?? null, categories);
    const held = await computeHeld(db, user.id, summary, targets, parseEarmarks(earmarkRows));
    const targetKeys = new Set(targets.map(allocTargetKey));

    const unratedSet = new Set(held.unratedWalletIds);
    const byWallet: BreakdownWalletRowView[] = [];
    const byAsset: BreakdownAssetRowView[] = [];
    const rows = held.rows.filter((r) =>
      kindIdParam !== null ? r.kindId === kindIdParam : r.walletId === walletIdParam,
    );

    // The line a holding counts toward: its asset line, else its wallet's line, else none.
    const holdingKind = (walletId: string, assetId: string): string | null => {
      const asAsset = allocTargetKey({ type: 'asset', id: assetId });
      if (targetKeys.has(asAsset)) return asAsset;
      const asWallet = allocTargetKey({ type: 'wallet', id: walletId });
      return targetKeys.has(asWallet) ? asWallet : null;
    };

    for (const r of rows) {
      const kName = r.kindId ? nameOf(r.kindId) : null;
      byWallet.push({
        walletId: r.walletId,
        name:
          kindIdParam !== null
            ? (walletById.get(r.walletId)?.name ?? r.walletId)
            : (kName ?? 'Tiền chờ đầu tư'),
        vnd: r.vnd,
        pending: r.pending,
        kindId: r.kindId,
        kindName: kName,
      });
    }

    const holdingsSum = new Map<string, number>();
    for (const w of summary.wallets) {
      if (w.archived || unratedSet.has(w.id)) continue;
      if (walletIdParam !== null && w.id !== walletIdParam) continue;
      for (const h of summary.holdingsByWallet.get(w.id) ?? []) {
        if ((h.costVnd ?? 0) <= 0) continue;
        const kId = holdingKind(w.id, h.assetId);
        if (kindIdParam !== null && kId !== kindIdParam) continue;
        const sumKey = `${w.id} ${kId ?? ''}`;
        holdingsSum.set(sumKey, (holdingsSum.get(sumKey) ?? 0) + h.costVnd!);
        byAsset.push({
          assetId: h.assetId,
          name: assetById.get(h.assetId)?.name ?? h.assetId,
          walletId: w.id,
          walletName: w.name,
          kindId: kId,
          kindName: kId ? nameOf(kId) : null,
          vnd: h.costVnd!,
          pending: 0,
        });
      }
    }

    for (const r of rows) {
      const cashPart = Math.max(0, r.vnd - (holdingsSum.get(`${r.walletId} ${r.kindId ?? ''}`) ?? 0));
      if (cashPart <= 0) continue;
      const wName = walletById.get(r.walletId)?.name ?? r.walletId;
      const kName = r.kindId ? nameOf(r.kindId) : null;
      byAsset.push({
        assetId: null,
        name: kindIdParam !== null ? wName : (kName ?? 'Tiền chờ đầu tư'),
        walletId: r.walletId,
        walletName: wName,
        kindId: r.kindId,
        kindName: kName,
        vnd: cashPart,
        pending: r.pending,
      });
    }

    byWallet.sort((a, b) => (b.vnd !== a.vnd ? b.vnd - a.vnd : a.name.localeCompare(b.name)));
    byAsset.sort((a, b) => (b.vnd !== a.vnd ? b.vnd - a.vnd : a.name.localeCompare(b.name)));

    const resBody: BreakdownResponse = { byWallet, byAsset };
    return c.json(resBody, 200);
  });

  app.post('/me/personal/allocation/suggest', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (
      typeof body.amount !== 'number' ||
      !Number.isInteger(body.amount) ||
      body.amount < 0
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }
    const amount = body.amount;

    let planIdParam: string | null = null;
    if (body.planId !== undefined && body.planId !== null) {
      if (typeof body.planId !== 'string' || body.planId.trim().length === 0) {
        throw new ApiError('VALIDATION', 422, 'Invalid planId');
      }
      planIdParam = body.planId.trim();
    }

    let sourceWalletIdParam: string | null = null;
    if (body.sourceWalletId !== undefined && body.sourceWalletId !== null) {
      if (typeof body.sourceWalletId !== 'string' || body.sourceWalletId.trim().length === 0) {
        throw new ApiError('VALIDATION', 422, 'Invalid sourceWalletId');
      }
      sourceWalletIdParam = body.sourceWalletId.trim();
    }

    let lockMap: Map<string, number> | undefined;
    if (body.locks !== undefined && body.locks !== null) {
      if (typeof body.locks !== 'object' || Array.isArray(body.locks)) {
        throw new ApiError('VALIDATION', 422, 'Invalid locks');
      }
      lockMap = new Map<string, number>();
      for (const [k, v] of Object.entries(body.locks as Record<string, unknown>)) {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
          throw new ApiError('VALIDATION', 422, 'Invalid lock amount');
        }
        lockMap.set(k, v);
      }
    }

    let basis: 'payday' | 'estimate' = 'estimate';
    if (body.basis !== undefined && body.basis !== null) {
      if (body.basis !== 'payday' && body.basis !== 'estimate') {
        throw new ApiError('VALIDATION', 422, 'Invalid basis');
      }
      basis = body.basis;
    }

    let paydayDate: string | null = null;
    if (body.paydayDate !== undefined && body.paydayDate !== null) {
      paydayDate = requireDate(body.paydayDate);
    }

    const db = getDb(c.env);
    const today = vnDate(new Date());
    const planToday = basis === 'payday' && paydayDate !== null ? paydayDate : today;
    const ownLoanFlag = { value: false };
    const [
      summary,
      assetRows,
      allocWallets,
      plans,
      earmarkRows,
      activeRules,
    ] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      loadAssetNames(db, user.id),
      db
        .select({
          walletId: personalAllocWallets.walletId,
          fundTarget: personalAllocWallets.fundTarget,
          fundTargetCurrency: personalAllocWallets.fundTargetCurrency,
          fundDueMmdd: personalAllocWallets.fundDueMmdd,
          fundPriority: personalAllocWallets.fundPriority,
        })
        .from(personalAllocWallets)
        .where(eq(personalAllocWallets.userId, user.id))
        .all(),
      loadPlanViews(
        db,
        user.id,
        planIdParam !== null
          ? { planId: planIdParam, outOwnLoan: ownLoanFlag }
          : { currentOnly: true, outOwnLoan: ownLoanFlag },
      ),
      db
        .select({
          transactionId: personalPlannedItems.transactionId,
          meta: personalPlannedItems.meta,
        })
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.kind, 'alloc_transfer'),
            eq(personalPlannedItems.status, 'confirmed'),
          ),
        )
        .all(),
      db
        .select({
          id: personalRecurringRules.id,
          type: personalRecurringRules.type,
          draft: personalRecurringRules.draft,
          schedule: personalRecurringRules.schedule,
        })
        .from(personalRecurringRules)
        .where(
          and(
            eq(personalRecurringRules.userId, user.id),
            eq(personalRecurringRules.status, 'active'),
          ),
        )
        .all(),
    ]);

    const selectedPlan = plans[0] ?? null;
    if (!selectedPlan) {
      throw new ApiError('NOT_FOUND', 404, 'Plan not found');
    }

    const anyOwnLoan = ownLoanFlag.value;
    const [categories, loanFundOverrides, plannerCtx] = await Promise.all([
      loadCategoryWallets(db, user.id, summary.wallets),
      anyOwnLoan
        ? loadLoanFundOverrides(db, user.id, planToday)
        : Promise.resolve(new Map<string, { target: number; priority: true; dueMmdd: null }>()),
      anyOwnLoan
        ? loadPlannerContext(db, user.id, planToday, selectedPlan.id, summary)
        : Promise.resolve(null),
    ]);

    const fundSettingsRows =
      loanFundOverrides.size > 0
        ? await db
            .select({
              walletId: personalLoanFundSettings.walletId,
              coverMonths: personalLoanFundSettings.coverMonths,
              stressMicro: personalLoanFundSettings.stressMicro,
            })
            .from(personalLoanFundSettings)
            .where(
              and(
                eq(personalLoanFundSettings.userId, user.id),
                inArray(personalLoanFundSettings.walletId, [...loanFundOverrides.keys()]),
              ),
            )
            .all()
        : [];
    const fundSettingsByWallet = new Map(fundSettingsRows.map((s) => [s.walletId, s]));

    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    if (sourceWalletIdParam !== null && !walletById.has(sourceWalletIdParam)) {
      throw new ApiError('NOT_FOUND', 404, 'Source wallet not found');
    }

    const assetById = new Map(assetRows.map((a) => [a.id, a]));
    const effectiveAllocWallets: AllocWalletRow[] = allocWallets.map((aw) => {
      const ov = loanFundOverrides.get(aw.walletId);
      return ov
        ? { ...aw, fundTarget: ov.target, fundPriority: 1, fundDueMmdd: null }
        : aw;
    });
    const seenAllocWalletIds = new Set(effectiveAllocWallets.map((aw) => aw.walletId));
    for (const [walletId, ov] of loanFundOverrides) {
      if (!seenAllocWalletIds.has(walletId)) {
        effectiveAllocWallets.push({
          walletId,
          fundTarget: ov.target,
          fundTargetCurrency: 'VND',
          fundDueMmdd: null,
          fundPriority: 1,
        });
      }
    }
    const allocWalletById = new Map(effectiveAllocWallets.map((w) => [w.walletId, w]));
    const nameOf = targetNamer(categories, assetRows, summary.wallets);
    const earmarks = parseEarmarks(earmarkRows);

    const heldResult = await computeHeld(
      db,
      user.id,
      summary,
      planTargets(selectedPlan, categories),
      earmarks,
    );

    const parsedRules = activeRules.map((r) => ({
      id: r.id,
      type: r.type,
      draft: JSON.parse(r.draft) as RecurringDraft,
      schedule: JSON.parse(r.schedule) as RecurringSchedule,
    }));
    const ruleById = new Map(parsedRules.map((r) => [r.id, r]));

    // Determine billsWindowEnd from trigger rule's next occurrence, else +1 month
    let triggerRule = selectedPlan.trigger.ruleId
      ? (ruleById.get(selectedPlan.trigger.ruleId) ?? null)
      : null;
    const nextTriggerDate = triggerRule ? nextOccurrenceAfter(triggerRule.schedule, today) : null;
    const billsWindowEnd = nextTriggerDate ?? addOneMonthYmd(today);

    const isActiveWallet = (walletId: string | null): walletId is string => {
      if (!walletId) return false;
      const w = walletById.get(walletId);
      return w !== undefined && !w.archived;
    };

    const skippedNoticeLines: SuggestLine[] = [];
    const activeFixed: SuggestPlan['fixed'] = [];
    const yearlyFunds: SuggestInput['yearlyFunds'] = [];
    const yearlyNeedByFixedId = new Map<string, number>();
    const linkedRuleIds = new Set<string>();

    for (const f of selectedPlan.fixed) {
      if (f.ruleId !== null) {
        linkedRuleIds.add(f.ruleId);
      }
      if (!isActiveWallet(f.walletId)) {
        skippedNoticeLines.push({
          key: `fixed:${f.id}`,
          section: 'fixed',
          kindId: f.kindId,
          walletId: f.walletId,
          amount: 0,
          reason: 'not_in_plan',
          locked: false,
        });
        continue;
      }

      const w = walletById.get(f.walletId)!;
      const linkedRule = f.ruleId ? ruleById.get(f.ruleId) : undefined;
      const resolvedAmount = linkedRule ? linkedRule.draft.amount : (f.amount ?? 0);

      const allocW = allocWalletById.get(f.walletId);
      if (allocW && allocW.fundTarget !== null && allocW.fundDueMmdd !== null) {
        const dueDate = nextDueDate(allocW.fundDueMmdd, today);
        const paydaysLeft = triggerRule
          ? Math.max(1, occurrencesBetween(triggerRule.schedule, today, dueDate).length)
          : estimateMonthlyPaydaysLeft(today, dueDate);
        const saved = summary.vndValues.get(f.walletId) ?? 0;
        const need = yearlyFundNeed({
          target: allocW.fundTarget,
          saved,
          dueMmdd: allocW.fundDueMmdd,
          today,
          paydaysLeft,
          step: selectedPlan.roundStep,
        });
        yearlyFunds.push({ fixedId: f.id, need });
        yearlyNeedByFixedId.set(f.id, need);
      }

      activeFixed.push({
        id: f.id,
        walletId: f.walletId,
        amount: resolvedAmount,
        ruleId: f.ruleId,
        label: w.name,
      });
    }

    const suggestKinds: SuggestPlan['kinds'] = selectedPlan.kinds.map((line) => {
      const k = { ...line, kindId: lineKey(line) };
      const activeServices: { walletId: string; bps: number }[] = [];
      for (const s of effectiveServices(k.services, k.kindId, heldResult.kindWallets)) {
        if (!isActiveWallet(s.walletId)) {
          skippedNoticeLines.push({
            key: `split:${k.kindId}:${s.walletId}`,
            section: 'split',
            kindId: k.kindId,
            walletId: s.walletId,
            amount: 0,
            reason: 'not_in_plan',
            locked: false,
          });
          continue;
        }
        activeServices.push({ walletId: s.walletId, bps: s.bps });
      }
      return {
        kindId: k.kindId,
        name: nameOf(k.kindId) ?? k.kindId,
        targetBps: k.targetBps,
        services: activeServices,
      };
    });

    const planKindIds = new Set(suggestKinds.map((k) => k.kindId));

    // The line money into a wallet counts toward: the wallet's own line, else the only line
    // whose split includes it.
    const soleKindOfWallet = (walletId: string): string | null => {
      const own = allocTargetKey({ type: 'wallet', id: walletId });
      if (planKindIds.has(own)) return own;
      const ids = heldResult.kindWallets
        .filter((kw) => planKindIds.has(kw.kindId) && kw.walletIds.includes(walletId))
        .map((kw) => kw.kindId);
      return ids.length === 1 ? ids[0]! : null;
    };

    // Held values for buildSuggestion (+ fixed lines into a wallet whose kind is in the plan)
    const suggestHeld: SuggestInput['held'] = heldResult.rows
      .filter((r): r is typeof r & { kindId: string } => r.kindId !== null)
      .map((r) => ({ kindId: r.kindId, walletId: r.walletId, vnd: r.vnd }));

    for (const f of activeFixed) {
      const planFixed = selectedPlan.fixed.find((pf) => pf.id === f.id);
      const fixedKindId = planFixed?.kindId ?? soleKindOfWallet(f.walletId);
      const effectiveAmount = yearlyNeedByFixedId.get(f.id) ?? f.amount;
      if (fixedKindId !== null && planKindIds.has(fixedKindId) && effectiveAmount > 0) {
        suggestHeld.push({ kindId: fixedKindId, walletId: f.walletId, vnd: effectiveAmount });
      }
    }

    // Priority funds (no dueMmdd, priority = 1, missing > 0); loan-linked wallets are handled as ordered loan fixed lines
    const priorityFunds: SuggestInput['priorityFunds'] = [];
    for (const aw of effectiveAllocWallets) {
      if (loanFundOverrides.has(aw.walletId)) continue;
      if (!aw.fundPriority || aw.fundTarget === null || aw.fundDueMmdd !== null) continue;
      if (!isActiveWallet(aw.walletId)) continue;
      const vndValue = summary.vndValues.get(aw.walletId) ?? null;
      if (vndValue === null) continue;
      const missing = aw.fundTarget - Math.max(0, vndValue);
      if (missing > 0) {
        priorityFunds.push({
          walletId: aw.walletId,
          kindId: soleKindOfWallet(aw.walletId),
          missing,
        });
      }
    }

    // Recurring bills & recurringToKinds in [today, billsWindowEnd]
    const effectiveSourceWalletId =
      sourceWalletIdParam ??
      selectedPlan.trigger.walletId ??
      summary.wallets.find((w) => w.isDefault && !w.archived)?.id ??
      null;

    const bills: SuggestInput['bills'] = [];
    const recurringToKinds: SuggestInput['recurringToKinds'] = [];

    for (const r of parsedRules) {
      if (r.type === 'income') continue;
      if (r.draft.amount <= 0) continue;
      const occs = occurrencesBetween(r.schedule, today, billsWindowEnd);
      if (occs.length === 0) continue;
      const totalAmount = r.draft.amount * occs.length;
      const dueOn = occs[0]!;

      if (r.type === 'expense') {
        if (effectiveSourceWalletId !== null && r.draft.walletId === effectiveSourceWalletId) {
          bills.push({
            ruleId: r.id,
            label: r.draft.note ?? 'Hóa đơn định kỳ',
            amount: totalAmount,
          });
        }
      } else if (r.type === 'transfer') {
        if (linkedRuleIds.has(r.id)) continue;
        const destWalletId = r.draft.toWalletId ?? null;
        const destKindId = isActiveWallet(destWalletId)
          ? soleKindOfWallet(destWalletId)
          : null;
        if (destKindId !== null && planKindIds.has(destKindId) && destWalletId !== null) {
          recurringToKinds.push({
            ruleId: r.id,
            label: r.draft.note ?? walletById.get(destWalletId)?.name ?? '',
            kindId: destKindId,
            walletId: destWalletId,
            amount: totalAmount,
            dueOn,
          });
        } else if (
          effectiveSourceWalletId !== null &&
          r.draft.walletId === effectiveSourceWalletId
        ) {
          bills.push({
            ruleId: r.id,
            label: r.draft.note ?? walletById.get(destWalletId ?? '')?.name ?? 'Chuyển khoản định kỳ',
            amount: totalAmount,
          });
        }
      } else if (r.type === 'buy') {
        if (!isActiveWallet(r.draft.walletId)) continue;
        const assetId = r.draft.assetId ?? null;
        const assetKey = assetId ? allocTargetKey({ type: 'asset', id: assetId }) : null;
        const kindId = assetKey !== null && planKindIds.has(assetKey) ? assetKey : null;
        if (kindId !== null) {
          recurringToKinds.push({
            ruleId: r.id,
            label: r.draft.note ?? (assetId ? assetById.get(assetId)?.name : undefined) ?? '',
            kindId,
            walletId: r.draft.walletId,
            amount: totalAmount,
            dueOn,
          });
        }
      }
    }

    // Loan lines (interest -> cover -> principal) prepended ahead of the plan's fixed lines (#123 §17)
    const plannerLoans = plannerCtx?.plannerLoans ?? [];
    const planLoanLines = plannerCtx?.planLines ?? [];
    const fundByLoanId = plannerCtx?.fundByLoanId ?? new Map<string, string>();
    const incomeEstimateAmount = plannerCtx?.incomeEstimate.amount ?? 0;
    const hasLoanFund = loanFundOverrides.size > 0;

    const useAverageIncome =
      amount === 0 ||
      (basis === 'estimate' && incomeEstimateAmount > 0 && amount === incomeEstimateAmount);
    const summaryIncome = amount > 0 ? amount : incomeEstimateAmount;
    const incomeSource: 'actual' | 'average' = useAverageIncome ? 'average' : 'actual';

    const effectivePaydayDay =
      basis === 'payday' && paydayDate !== null && !(plannerCtx?.hasDayTrigger ?? false)
        ? Math.max(1, Math.min(28, Number(paydayDate.slice(8, 10))))
        : (plannerCtx?.paydayDay ?? 1);

    const loanById = new Map(plannerLoans.map((l) => [l.id, l]));
    const interestFixed: SuggestPlan['fixed'] = [];
    const coverFixed: SuggestPlan['fixed'] = [];
    const principalFixed: SuggestPlan['fixed'] = [];
    const interestSavingByWallet = new Map<string, number>();

    const plannedInterestMeta: {
      loanId: string;
      loanName: string;
      requested: number;
      depositBefore: string;
      key: string;
      noFund: boolean;
    }[] = [];
    const plannedPrincipalMeta: {
      loanId: string;
      loanName: string;
      requested: number;
      key: string;
      noFund: boolean;
    }[] = [];

    for (const line of planLoanLines) {
      const loan = loanById.get(line.loanId);
      if (!loan) continue;
      const budget = loanLineAmount(line, summaryIncome);
      const res = planLoanMonthly({
        loans: [loan],
        today: planToday,
        paydayDay: effectivePaydayDay,
        setting: { mode: 'fixed', amount: budget, percent: 0 },
        income: summaryIncome,
      });
      const lm = res.loans[0];
      if (!lm) continue;

      const loanName = loan.name;
      const fundWalletId = fundByLoanId.get(lm.loanId) ?? null;
      const fundActive = isActiveWallet(fundWalletId);

      const intReq = Math.max(0, Math.round(lm.interestSaving));
      const intId = `loan-int:${lm.loanId}`;
      plannedInterestMeta.push({
        loanId: lm.loanId,
        loanName,
        requested: intReq,
        depositBefore: lm.depositBefore,
        key: `fixed:${intId}`,
        noFund: !fundActive,
      });
      if (fundActive && intReq > 0) {
        interestFixed.push({
          id: intId,
          walletId: fundWalletId,
          amount: intReq,
          ruleId: null,
          label: loanName,
        });
        interestSavingByWallet.set(
          fundWalletId,
          (interestSavingByWallet.get(fundWalletId) ?? 0) + intReq,
        );
      }

      const prinReq = Math.max(0, Math.round(lm.principal));
      const prinId = `loan-prin:${lm.loanId}`;
      plannedPrincipalMeta.push({
        loanId: lm.loanId,
        loanName,
        requested: prinReq,
        key: `fixed:${prinId}`,
        noFund: !fundActive,
      });
      if (fundActive && prinReq > 0) {
        principalFixed.push({
          id: prinId,
          walletId: fundWalletId,
          amount: prinReq,
          ruleId: null,
          label: loanName,
        });
      }
    }

    const includeLoanSummary = plannedInterestMeta.length > 0 || hasLoanFund;

    const plannedCoverMeta: {
      walletId: string;
      walletName: string;
      need: number;
      requested: number;
      coverMonths: number;
      stressMicro: number;
      rateMicro: number;
      key: string;
    }[] = [];

    if (hasLoanFund) {
      const capPct = Math.max(0, Math.min(100, selectedPlan.priorityCapPct));
      const coverCap = Math.floor((amount * capPct) / 100);
      for (const [walletId, ov] of loanFundOverrides) {
        if (!isActiveWallet(walletId)) continue;
        const vndValue = summary.vndValues.get(walletId) ?? null;
        if (vndValue === null) continue;
        const fundBalance = Math.max(0, vndValue);
        const walletInterestSaving = interestSavingByWallet.get(walletId) ?? 0;
        const rawNeed = Math.max(0, ov.target - fundBalance - walletInterestSaving);
        const requested = Math.min(rawNeed, coverCap);

        const fs = fundSettingsByWallet.get(walletId);
        const coverMonths = fs?.coverMonths ?? 12;
        const stressMicro = fs?.stressMicro ?? 20_000;
        let rateMicro = 0;
        for (const l of plannerLoans) {
          if (fundByLoanId.get(l.id) === walletId) {
            const r = rateOn(l.terms.rates, planToday);
            if (r > rateMicro) rateMicro = r;
          }
        }
        const walletName = walletById.get(walletId)?.name ?? walletId;
        const covId = `loan-cover:${walletId}`;
        plannedCoverMeta.push({
          walletId,
          walletName,
          need: rawNeed,
          requested,
          coverMonths,
          stressMicro,
          rateMicro,
          key: `fixed:${covId}`,
        });
        if (requested > 0) {
          coverFixed.push({
            id: covId,
            walletId,
            amount: requested,
            ruleId: null,
            label: walletName,
          });
        }
      }
    }

    const suggestPlan: SuggestPlan = {
      leanPreset: selectedPlan.leanPreset,
      roundStep: selectedPlan.roundStep,
      priorityCapPct: selectedPlan.priorityCapPct,
      fixed: [...interestFixed, ...coverFixed, ...principalFixed, ...activeFixed],
      kinds: suggestKinds,
    };

    const suggestInput: SuggestInput = {
      amount,
      plan: suggestPlan,
      held: suggestHeld,
      priorityFunds,
      yearlyFunds,
      bills,
      recurringToKinds,
    };

    let suggestion: Suggestion;
    try {
      suggestion = buildSuggestion(suggestInput, lockMap);
    } catch (err) {
      if (err instanceof AllocLockError) {
        return c.json(
          {
            error: { code: 'CONFLICT', message: err.message },
            diff: err.diff,
          },
          409,
        );
      }
      throw err;
    }

    if (skippedNoticeLines.length > 0) {
      suggestion = {
        ...suggestion,
        lines: [...suggestion.lines, ...skippedNoticeLines],
      };
    }

    let loanSummary: AllocLoanSummary | null = null;
    if (includeLoanSummary) {
      const lineByKey = new Map(suggestion.lines.map((l) => [l.key, l]));
      const items: AllocLoanSummaryItem[] = [];
      for (const m of plannedInterestMeta) {
        const funded = lineByKey.get(m.key)?.amount ?? 0;
        items.push({
          kind: 'interest',
          loanId: m.loanId,
          loanName: m.loanName,
          amount: m.noFund ? 0 : funded,
          short: m.noFund ? 0 : Math.max(0, m.requested - funded),
          depositBefore: m.depositBefore,
          ...(m.noFund ? { noFund: true } : {}),
        });
      }
      for (const m of plannedCoverMeta) {
        const funded = lineByKey.get(m.key)?.amount ?? 0;
        items.push({
          kind: 'cover',
          walletId: m.walletId,
          walletName: m.walletName,
          amount: funded,
          short: Math.max(0, m.need - funded),
          coverMonths: m.coverMonths,
          stressMicro: m.stressMicro,
          rateMicro: m.rateMicro,
        });
      }
      for (const m of plannedPrincipalMeta) {
        const funded = lineByKey.get(m.key)?.amount ?? 0;
        items.push({
          kind: 'principal',
          loanId: m.loanId,
          loanName: m.loanName,
          amount: m.noFund ? 0 : funded,
          short: m.noFund ? 0 : Math.max(0, m.requested - funded),
          ...(m.noFund ? { noFund: true } : {}),
        });
      }
      const assetsAmount = suggestion.lines
        .filter((l) => l.section === 'split')
        .reduce((sum, l) => sum + l.amount, 0);
      items.push({ kind: 'assets', amount: assetsAmount });

      loanSummary = {
        basis,
        income: summaryIncome,
        incomeSource,
        items,
      };
    }

    const resBody: SuggestResponse = {
      ...suggestion,
      plan: selectedPlan,
      billsWindowEnd,
      loanSummary,
    };
    return c.json(resBody, 200);
  });

  app.post('/me/personal/allocation/accept', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (
      typeof body.amount !== 'number' ||
      !Number.isSafeInteger(body.amount) ||
      body.amount < 0
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }

    if (typeof body.planId !== 'string' || body.planId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid planId');
    }
    const planId = body.planId.trim();

    if (typeof body.sourceWalletId !== 'string' || body.sourceWalletId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid sourceWalletId');
    }
    const sourceWalletId = body.sourceWalletId.trim();

    let suggestionItemId: string | null = null;
    if (body.suggestionItemId !== undefined && body.suggestionItemId !== null) {
      if (typeof body.suggestionItemId !== 'string' || body.suggestionItemId.trim().length === 0) {
        throw new ApiError('VALIDATION', 422, 'Invalid suggestionItemId');
      }
      suggestionItemId = body.suggestionItemId.trim();
    }

    if (!Array.isArray(body.lines)) {
      throw new ApiError('VALIDATION', 422, 'Invalid lines');
    }

    interface ParsedAcceptPart {
      kindId: string | null;
      amount: number;
      lineId?: string;
      reason?: string;
    }
    interface ParsedAcceptLine {
      walletId: string;
      amount: number;
      parts: ParsedAcceptPart[];
    }
    const parsedLines: ParsedAcceptLine[] = [];
    for (const rawLine of body.lines) {
      if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine)) {
        throw new ApiError('VALIDATION', 422, 'Invalid line');
      }
      const lineObj = rawLine as Record<string, unknown>;
      if (typeof lineObj.walletId !== 'string' || lineObj.walletId.trim().length === 0) {
        throw new ApiError('VALIDATION', 422, 'Invalid line.walletId');
      }
      if (
        typeof lineObj.amount !== 'number' ||
        !Number.isSafeInteger(lineObj.amount) ||
        lineObj.amount < 0
      ) {
        throw new ApiError('VALIDATION', 422, 'Invalid line.amount');
      }
      const parts: ParsedAcceptPart[] = [];
      if (lineObj.parts !== undefined) {
        if (!Array.isArray(lineObj.parts)) {
          throw new ApiError('VALIDATION', 422, 'Invalid line.parts');
        }
        for (const rawPart of lineObj.parts) {
          if (!rawPart || typeof rawPart !== 'object' || Array.isArray(rawPart)) {
            throw new ApiError('VALIDATION', 422, 'Invalid part');
          }
          const partObj = rawPart as Record<string, unknown>;
          let kindId: string | null = null;
          if (partObj.kindId !== undefined && partObj.kindId !== null) {
            if (typeof partObj.kindId !== 'string' || partObj.kindId.trim().length === 0) {
              throw new ApiError('VALIDATION', 422, 'Invalid part.kindId');
            }
            kindId = partObj.kindId.trim();
          }
          if (
            typeof partObj.amount !== 'number' ||
            !Number.isSafeInteger(partObj.amount) ||
            partObj.amount < 0
          ) {
            throw new ApiError('VALIDATION', 422, 'Invalid part.amount');
          }
          let lineId: string | undefined;
          if (partObj.lineId !== undefined && partObj.lineId !== null) {
            if (typeof partObj.lineId !== 'string' || partObj.lineId.trim().length === 0) {
              throw new ApiError('VALIDATION', 422, 'Invalid part.lineId');
            }
            lineId = partObj.lineId.trim();
          }
          let reason: string | undefined;
          if (partObj.reason !== undefined && partObj.reason !== null) {
            if (typeof partObj.reason !== 'string' || partObj.reason.trim().length === 0) {
              throw new ApiError('VALIDATION', 422, 'Invalid part.reason');
            }
            reason = partObj.reason.trim();
          }
          if (lineId !== undefined) {
            if (lineId.startsWith('loan-int:')) reason = 'loan_interest';
            else if (lineId.startsWith('loan-cover:')) reason = 'loan_cover';
            else if (lineId.startsWith('loan-prin:')) reason = 'loan_principal';
          }
          parts.push({
            kindId,
            amount: partObj.amount,
            ...(lineId !== undefined ? { lineId } : {}),
            ...(reason !== undefined ? { reason } : {}),
          });
        }
      }
      parsedLines.push({
        walletId: lineObj.walletId.trim(),
        amount: lineObj.amount,
        parts,
      });
    }

    const allWalletIds = [...new Set([sourceWalletId, ...parsedLines.map((l) => l.walletId)])];
    const db = getDb(c.env);

    const [planRow, walletRows, suggestionItem] = await Promise.all([
      db
        .select({ id: personalAllocPlans.id })
        .from(personalAllocPlans)
        .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id)))
        .get(),
      db
        .select({ id: personalWallets.id, currency: personalWallets.currency })
        .from(personalWallets)
        .where(and(eq(personalWallets.userId, user.id), inArray(personalWallets.id, allWalletIds)))
        .all(),
      suggestionItemId !== null
        ? db
            .select({
              id: personalPlannedItems.id,
              status: personalPlannedItems.status,
              dueOn: personalPlannedItems.dueOn,
            })
            .from(personalPlannedItems)
            .where(
              and(
                eq(personalPlannedItems.id, suggestionItemId),
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.kind, 'alloc_suggestion'),
              ),
            )
            .get()
        : Promise.resolve(undefined),
    ]);

    if (!planRow) {
      throw new ApiError('NOT_FOUND', 404, 'Plan not found');
    }

    const ownedWalletIds = new Set(walletRows.map((w) => w.id));
    for (const wid of allWalletIds) {
      if (!ownedWalletIds.has(wid)) {
        throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
      }
    }

    if (suggestionItemId !== null) {
      if (!suggestionItem) {
        throw new ApiError('NOT_FOUND', 404, 'Planned item not found');
      }
      if (suggestionItem.status === 'confirmed') {
        const resBody: AcceptResponse = { items: [], created: 0 };
        return c.json(resBody, 200);
      }
      if (suggestionItem.status !== 'waiting') {
        throw new ApiError('ALREADY_RESOLVED', 409, 'Planned item already resolved');
      }
    }

    // Merge lines by destination wallet; skip lines back into sourceWalletId or with amount <= 0
    const mergedByWallet = new Map<
      string,
      { walletId: string; amount: number; partsByKey: Map<string, ParsedAcceptPart> }
    >();
    const walletOrder: string[] = [];

    for (const line of parsedLines) {
      if (line.walletId === sourceWalletId || line.amount <= 0) continue;
      let entry = mergedByWallet.get(line.walletId);
      if (!entry) {
        entry = { walletId: line.walletId, amount: 0, partsByKey: new Map() };
        mergedByWallet.set(line.walletId, entry);
        walletOrder.push(line.walletId);
      }
      entry.amount += line.amount;
      for (const p of line.parts) {
        if (p.amount <= 0) continue;
        const pKey = `${p.kindId ?? ''}\0${p.lineId ?? ''}\0${p.reason ?? ''}`;
        const existingPart = entry.partsByKey.get(pKey);
        if (existingPart) {
          existingPart.amount += p.amount;
        } else {
          entry.partsByKey.set(pKey, { ...p });
        }
      }
    }

    const today = vnDate(new Date());
    const now = nowIso();
    const refPrefix = suggestionItemId ?? newId();
    const dueOn = suggestionItem?.dueOn ?? today;

    const stmts: BatchItem<'sqlite'>[] = [];
    const createdItems: PlannedItemView[] = [];

    for (const walletId of walletOrder) {
      const merged = mergedByWallet.get(walletId)!;
      const parts = [...merged.partsByKey.values()];

      const draft: RecurringDraft = {
        type: 'transfer',
        walletId: sourceWalletId,
        toWalletId: walletId,
        amount: merged.amount,
        tags: [],
        note: null,
        excludeFromReports: true,
      };
      const meta: Record<string, unknown> = {
        planId,
        suggestionItemId,
        sourceWalletId,
        parts,
      };

      const itemId = newId();
      const refKey = `${refPrefix}:${walletId}`;

      stmts.push(
        db
          .insert(personalPlannedItems)
          .values({
            id: itemId,
            userId: user.id,
            kind: 'alloc_transfer',
            refKey,
            ruleId: null,
            dueOn,
            draft: JSON.stringify(draft),
            meta: JSON.stringify(meta),
            status: 'waiting',
            transactionId: null,
            createdOn: today,
            resolvedAt: null,
          })
          .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
      );

      createdItems.push({
        id: itemId,
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn,
        draft,
        status: 'waiting',
        meta,
        createdOn: today,
      });
    }

    if (suggestionItemId !== null) {
      stmts.push(
        db
          .update(personalPlannedItems)
          .set({
            status: 'confirmed',
            resolvedAt: now,
          })
          .where(
            and(
              eq(personalPlannedItems.id, suggestionItemId),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
    }

    if (stmts.length > 0) {
      await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    }

    const resBody: AcceptResponse = {
      items: createdItems,
      created: createdItems.length,
    };
    return c.json(resBody, 200);
  });

  // Query cost: <= 1 + 4*confirmIds.length + ceil(skipIds.length / 50)
  app.post('/me/personal/allocation/confirm-batch', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<AllocConfirmBatchInput>(c);

    if (
      !body ||
      typeof body !== 'object' ||
      !Array.isArray(body.confirmIds) ||
      !Array.isArray(body.skipIds) ||
      body.confirmIds.length + body.skipIds.length > MAX_ALLOC_BATCH_IDS ||
      body.confirmIds.some((id) => typeof id !== 'string' || id.trim().length === 0) ||
      body.skipIds.some((id) => typeof id !== 'string' || id.trim().length === 0)
    ) {
      throw new ApiError(
        'VALIDATION',
        422,
        `confirmIds and skipIds must be arrays of non-empty strings totalling at most ${MAX_ALLOC_BATCH_IDS}`,
      );
    }

    if (body.confirmIds.length === 0 && body.skipIds.length === 0) {
      const empty: AllocConfirmBatchResult = { confirmed: [], skipped: [], failed: [] };
      return c.json(empty, 200);
    }

    const db = getDb(c.env);
    const now = new Date().toISOString();
    const allUniqueIds = [...new Set([...body.confirmIds, ...body.skipIds])];

    const itemChunks = await Promise.all(
      chunk(allUniqueIds, 85).map((idsChunk) =>
        db
          .select()
          .from(personalPlannedItems)
          .where(
            and(
              eq(personalPlannedItems.userId, user.id),
              inArray(personalPlannedItems.id, idsChunk),
            ),
          )
          .all(),
      ),
    );

    const itemsById = new Map<string, PlannedItemRow>();
    for (const row of itemChunks.flat()) {
      itemsById.set(row.id, row);
    }

    const confirmed: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];
    const seen = new Set<string>();

    const confirmHandler = plannedKinds.alloc_transfer!;

    for (const id of body.confirmIds) {
      if (seen.has(id)) {
        failed.push(id);
        continue;
      }
      seen.add(id);

      const item = itemsById.get(id);
      if (!item || item.kind !== 'alloc_transfer' || item.status !== 'waiting') {
        failed.push(id);
        continue;
      }

      try {
        const { transactionId, extra } = await confirmHandler.confirm(db, user.id, item, {}, now);
        const updateItemStmt = db
          .update(personalPlannedItems)
          .set({
            status: 'confirmed',
            transactionId,
            resolvedAt: now,
          })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>;

        await db.batch([updateItemStmt, ...extra] as [
          BatchItem<'sqlite'>,
          ...BatchItem<'sqlite'>[],
        ]);
        confirmed.push(id);
      } catch (err) {
        // One item that fails (already handled, lock, a bad wallet) must not stop the rest.
        console.warn('alloc confirm-batch item failed', id, err);
        failed.push(id);
      }
    }

    const skipOps: { id: string; stmt: BatchItem<'sqlite'> }[] = [];
    for (const id of body.skipIds) {
      if (seen.has(id)) {
        failed.push(id);
        continue;
      }
      seen.add(id);

      const item = itemsById.get(id);
      if (!item || item.kind !== 'alloc_transfer' || item.status !== 'waiting') {
        failed.push(id);
        continue;
      }

      skipOps.push({
        id: item.id,
        stmt: db
          .update(personalPlannedItems)
          .set({ status: 'dismissed', resolvedAt: now })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      });
    }

    for (const batchChunk of chunk(skipOps, ALLOC_SKIP_BATCH_SIZE)) {
      try {
        await db.batch(
          batchChunk.map((op) => op.stmt) as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
        );
        for (const op of batchChunk) {
          skipped.push(op.id);
        }
      } catch {
        for (const op of batchChunk) {
          failed.push(op.id);
        }
      }
    }

    const resBody: AllocConfirmBatchResult = { confirmed, skipped, failed };
    return c.json(resBody, 200);
  });

  return app;
}

/**
 * Query cost: <= 2. Queues one `alloc_suggestion` planned item when an income entry matches
 * a plan trigger (recurring rule id, or category + optional wallet).
 */
export async function maybeQueueAllocSuggestion(
  db: Db,
  userId: string,
  entry: EntryView,
  today: string,
): Promise<void> {
  if (entry.type !== 'income' || entry.amount <= 0) {
    return;
  }

  const plans = await db
    .select({
      id: personalAllocPlans.id,
      isCurrent: personalAllocPlans.isCurrent,
      triggerRuleId: personalAllocPlans.triggerRuleId,
      triggerCategoryId: personalAllocPlans.triggerCategoryId,
      triggerWalletId: personalAllocPlans.triggerWalletId,
    })
    .from(personalAllocPlans)
    .where(eq(personalAllocPlans.userId, userId))
    .orderBy(desc(personalAllocPlans.isCurrent), asc(personalAllocPlans.sortOrder))
    .all();

  if (plans.length === 0) {
    return;
  }

  const matched = plans.find((p) => {
    if (p.triggerRuleId !== null) {
      if (entry.source === 'recurring' && entry.ruleId === p.triggerRuleId) {
        return true;
      }
    }
    if (p.triggerCategoryId !== null && entry.categoryId === p.triggerCategoryId) {
      if (p.triggerWalletId === null || entry.walletId === p.triggerWalletId) {
        return true;
      }
    }
    return false;
  });

  if (!matched) {
    return;
  }

  const refKey = `${matched.id}:${entry.id}`;
  const meta = {
    planId: matched.id,
    amount: entry.amount,
    sourceWalletId: entry.walletId,
    transactionId: entry.id,
  };

  await db
    .insert(personalPlannedItems)
    .values({
      id: newId(),
      userId,
      kind: 'alloc_suggestion',
      refKey,
      ruleId: entry.ruleId ?? null,
      dueOn: entry.date,
      draft: null,
      meta: JSON.stringify(meta),
      status: 'waiting',
      transactionId: null,
      createdOn: today,
      resolvedAt: null,
    })
    .onConflictDoNothing()
    .run();
}
