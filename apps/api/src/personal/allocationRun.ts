import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocKinds,
  personalAllocPlanLines,
  personalAllocPlanServices,
  personalAllocPlans,
  personalAllocWallets,
  personalAssets,
  personalPlannedItems,
  personalRecurringRules,
  personalTransactions,
  personalWalletRates,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  AllocLockError,
  buildSuggestion,
  heldByKindAndWallet,
  nextDueDate,
  nextOccurrenceAfter,
  occurrencesBetween,
  replayEntryVndAmounts,
  vnDate,
  yearlyFundNeed,
  type AcceptResponse,
  type AllocPlanFixedLineView,
  type AllocPlanKindLineView,
  type AllocPlanServiceView,
  type AllocPlanView,
  type BreakdownAssetRowView,
  type BreakdownResponse,
  type BreakdownWalletRowView,
  type CalcEntry,
  type DistributionResponse,
  type DistributionRowView,
  type Earmark,
  type EntryView,
  type LeanPreset,
  type PersonalEntryType,
  type PlannedItemView,
  type RecurringDraft,
  type RecurringSchedule,
  type SuggestInput,
  type SuggestLine,
  type SuggestPlan,
  type SuggestResponse,
  type Suggestion,
} from '@cc/core';
import { loadCachedWalletsSummary, type CachedWalletsSummary } from './wallets';
import { parseJson } from './validate';

interface KindRow {
  id: string;
  name: string;
  assetGroupName: string | null;
  sortOrder: number;
}

interface AssetRow {
  id: string;
  name: string;
  groupName: string;
}

interface AllocWalletRow {
  walletId: string;
  kindId: string | null;
  fundTarget: number | null;
  fundTargetCurrency: string | null;
  fundDueMmdd: string | null;
  fundPriority: number;
}

interface LoadedPlanRows {
  plans: {
    id: string;
    name: string;
    isCurrent: number;
    sortOrder: number;
    leanPreset: LeanPreset;
    roundStep: number;
    priorityCapPct: number;
    triggerRuleId: string | null;
    triggerCategoryId: string | null;
    triggerWalletId: string | null;
  }[];
  lines: {
    id: string;
    planId: string;
    lineType: 'fixed' | 'kind';
    kindId: string | null;
    walletId: string | null;
    ruleId: string | null;
    amount: number | null;
    bps: number | null;
  }[];
  services: {
    planId: string;
    kindId: string;
    walletId: string;
    bps: number;
  }[];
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

function assemblePlans(rows: LoadedPlanRows): AllocPlanView[] {
  const servicesByPlanKind = new Map<string, AllocPlanServiceView[]>();
  for (const s of rows.services) {
    const key = `${s.planId}:${s.kindId}`;
    const list = servicesByPlanKind.get(key) ?? [];
    list.push({ walletId: s.walletId, bps: s.bps });
    servicesByPlanKind.set(key, list);
  }

  const fixedByPlan = new Map<string, AllocPlanFixedLineView[]>();
  const kindsByPlan = new Map<string, AllocPlanKindLineView[]>();

  for (const l of rows.lines) {
    if (l.lineType === 'fixed') {
      const list = fixedByPlan.get(l.planId) ?? [];
      list.push({
        id: l.id,
        kindId: l.kindId ?? null,
        walletId: l.walletId ?? null,
        ruleId: l.ruleId ?? null,
        amount: l.amount ?? null,
      });
      fixedByPlan.set(l.planId, list);
    } else if (l.kindId !== null) {
      const list = kindsByPlan.get(l.planId) ?? [];
      list.push({
        kindId: l.kindId,
        targetBps: l.bps ?? 0,
        services: servicesByPlanKind.get(`${l.planId}:${l.kindId}`) ?? [],
      });
      kindsByPlan.set(l.planId, list);
    }
  }

  return rows.plans.map((p) => ({
    id: p.id,
    name: p.name,
    isCurrent: Boolean(p.isCurrent),
    sortOrder: p.sortOrder,
    leanPreset: p.leanPreset,
    roundStep: p.roundStep,
    priorityCapPct: p.priorityCapPct,
    trigger: {
      ruleId: p.triggerRuleId ?? null,
      categoryId: p.triggerCategoryId ?? null,
      walletId: p.triggerWalletId ?? null,
    },
    fixed: fixedByPlan.get(p.id) ?? [],
    kinds: kindsByPlan.get(p.id) ?? [],
  }));
}

async function ensureMissingAssetKinds(
  db: Db,
  userId: string,
  existingRows: KindRow[],
  assetRows: AssetRow[],
): Promise<KindRow[]> {
  const seenGroups = new Set<string>();
  const seenNames = new Set<string>();
  let maxSortOrder = -1;

  for (const r of existingRows) {
    if (r.assetGroupName !== null) {
      seenGroups.add(r.assetGroupName.trim().toLowerCase());
    }
    seenNames.add(r.name.trim().toLowerCase());
    if (r.sortOrder > maxSortOrder) {
      maxSortOrder = r.sortOrder;
    }
  }

  const toInsert: {
    id: string;
    userId: string;
    name: string;
    assetGroupName: string;
    sortOrder: number;
  }[] = [];

  for (const r of assetRows) {
    const trimmed = r.groupName.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenGroups.has(key) || seenNames.has(key)) continue;
    seenGroups.add(key);
    seenNames.add(key);
    maxSortOrder += 1;
    toInsert.push({
      id: newId(),
      userId,
      name: trimmed,
      assetGroupName: trimmed,
      sortOrder: maxSortOrder,
    });
  }

  if (toInsert.length === 0) {
    return existingRows;
  }

  await db.insert(personalAllocKinds).values(toInsert).onConflictDoNothing();

  return db
    .select({
      id: personalAllocKinds.id,
      name: personalAllocKinds.name,
      assetGroupName: personalAllocKinds.assetGroupName,
      sortOrder: personalAllocKinds.sortOrder,
    })
    .from(personalAllocKinds)
    .where(eq(personalAllocKinds.userId, userId))
    .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
    .all();
}

function buildAssetKindMap(kinds: KindRow[], assets: AssetRow[]): Map<string, string> {
  const byGroup = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const k of kinds) {
    if (k.assetGroupName !== null) {
      byGroup.set(k.assetGroupName.trim().toLowerCase(), k.id);
    }
    byName.set(k.name.trim().toLowerCase(), k.id);
  }
  const map = new Map<string, string>();
  for (const a of assets) {
    const key = a.groupName.trim().toLowerCase();
    const kindId = byGroup.get(key) ?? byName.get(key);
    if (kindId) {
      map.set(a.id, kindId);
    }
  }
  return map;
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
  allocWallets: AllocWalletRow[],
  assetKind: Map<string, string>,
  earmarks: Earmark[],
) {
  let entries: CalcEntry[] = [];
  let entryVnd = new Map<string, number | null>();

  if (earmarks.length > 0) {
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
        })
        .from(personalTransactions)
        .where(eq(personalTransactions.userId, userId))
        .all(),
      db
        .select({
          walletId: personalWalletRates.walletId,
          forAmount: personalWalletRates.forAmount,
          vndAmount: personalWalletRates.vndAmount,
          setOn: personalWalletRates.setOn,
        })
        .from(personalWalletRates)
        .where(eq(personalWalletRates.userId, userId))
        .all(),
    ]);

    entries = txRows.map((e) => ({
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
    }));

    const replay = replayEntryVndAmounts(summary.wallets, entries, { rates: rateRows });
    entryVnd = replay.entryVnd;
  }

  const allocWalletById = new Map(allocWallets.map((w) => [w.walletId, w]));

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
      kindId: allocWalletById.get(w.id)?.kindId ?? null,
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
    assetKind,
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
    const [
      summary,
      rawKinds,
      assetRows,
      allocWallets,
      planRows,
      lineRows,
      serviceRows,
      plannedRows,
    ] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          id: personalAllocKinds.id,
          name: personalAllocKinds.name,
          assetGroupName: personalAllocKinds.assetGroupName,
          sortOrder: personalAllocKinds.sortOrder,
        })
        .from(personalAllocKinds)
        .where(eq(personalAllocKinds.userId, user.id))
        .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
          groupName: personalAssets.groupName,
        })
        .from(personalAssets)
        .where(eq(personalAssets.userId, user.id))
        .orderBy(asc(personalAssets.sortOrder), asc(personalAssets.createdAt))
        .all(),
      db
        .select({
          walletId: personalAllocWallets.walletId,
          kindId: personalAllocWallets.kindId,
          fundTarget: personalAllocWallets.fundTarget,
          fundTargetCurrency: personalAllocWallets.fundTargetCurrency,
          fundDueMmdd: personalAllocWallets.fundDueMmdd,
          fundPriority: personalAllocWallets.fundPriority,
        })
        .from(personalAllocWallets)
        .where(eq(personalAllocWallets.userId, user.id))
        .all(),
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
        })
        .from(personalAllocPlans)
        .where(and(eq(personalAllocPlans.userId, user.id), eq(personalAllocPlans.isCurrent, 1)))
        .all(),
      db
        .select({
          id: personalAllocPlanLines.id,
          planId: personalAllocPlanLines.planId,
          lineType: personalAllocPlanLines.lineType,
          kindId: personalAllocPlanLines.kindId,
          walletId: personalAllocPlanLines.walletId,
          ruleId: personalAllocPlanLines.ruleId,
          amount: personalAllocPlanLines.amount,
          bps: personalAllocPlanLines.bps,
        })
        .from(personalAllocPlanLines)
        .where(eq(personalAllocPlanLines.userId, user.id))
        .orderBy(asc(personalAllocPlanLines.sortOrder))
        .all(),
      db
        .select({
          planId: personalAllocPlanServices.planId,
          kindId: personalAllocPlanServices.kindId,
          walletId: personalAllocPlanServices.walletId,
          bps: personalAllocPlanServices.bps,
        })
        .from(personalAllocPlanServices)
        .where(eq(personalAllocPlanServices.userId, user.id))
        .orderBy(asc(personalAllocPlanServices.walletId))
        .all(),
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

    const kinds = await ensureMissingAssetKinds(db, user.id, rawKinds, assetRows);
    const assetKind = buildAssetKindMap(kinds, assetRows);

    const earmarks = parseEarmarks(
      plannedRows.filter((r) => r.kind === 'alloc_transfer' && r.status === 'confirmed'),
    );
    const waitingSuggestion = plannedRows.find(
      (r) => r.kind === 'alloc_suggestion' && r.status === 'waiting',
    );

    const held = await computeHeld(db, user.id, summary, allocWallets, assetKind, earmarks);

    const plans = assemblePlans({ plans: planRows, lines: lineRows, services: serviceRows });
    const currentPlan = plans[0] ?? null;

    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    const kindById = new Map(kinds.map((k) => [k.id, k]));

    let waitingToInvest = 0;
    for (const r of held.rows) {
      if (r.kindId === null) {
        waitingToInvest += r.vnd;
      }
    }

    const unrated = held.unratedWalletIds
      .map((walletId) => {
        const w = walletById.get(walletId);
        if (!w) return null;
        return { walletId: w.id, name: w.name, currency: w.currency };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let rows: DistributionRowView[] = [];

    if (byParam === 'kind') {
      const agg = new Map<string, { vnd: number; pending: number }>();
      for (const r of held.rows) {
        if (r.kindId === null) continue;
        const cur = agg.get(r.kindId) ?? { vnd: 0, pending: 0 };
        cur.vnd += r.vnd;
        cur.pending += r.pending;
        agg.set(r.kindId, cur);
      }

      const targetBpsByKind = new Map<string, number>();
      if (currentPlan) {
        for (const k of currentPlan.kinds) {
          targetBpsByKind.set(k.kindId, k.targetBps);
          if (!agg.has(k.kindId)) {
            agg.set(k.kindId, { vnd: 0, pending: 0 });
          }
        }
      }

      let totalVnd = 0;
      for (const v of agg.values()) totalVnd += v.vnd;

      rows = [...agg.entries()].map(([kindId, val]) => {
        const targetBps = targetBpsByKind.get(kindId);
        const targetPct = targetBps !== undefined ? targetBps / 100 : null;
        const targetVnd =
          targetBps !== undefined ? Math.round((totalVnd * targetBps) / 10000) : null;
        return {
          id: kindId,
          name: kindById.get(kindId)?.name ?? kindId,
          vnd: val.vnd,
          pending: val.pending,
          pct: roundPct(val.vnd, totalVnd),
          targetPct,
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
    } else {
      const agg = new Map<string, { vnd: number; pending: number }>();
      for (const r of held.rows) {
        if (r.kindId === null) continue;
        const cur = agg.get(r.walletId) ?? { vnd: 0, pending: 0 };
        cur.vnd += r.vnd;
        cur.pending += r.pending;
        agg.set(r.walletId, cur);
      }

      const targetBpsByWallet = new Map<string, number>();
      if (currentPlan) {
        for (const k of currentPlan.kinds) {
          const activeSvcs = k.services.filter((s) => {
            const w = walletById.get(s.walletId);
            return w !== undefined && !w.archived;
          });
          const activeSum = activeSvcs.reduce((s, x) => s + x.bps, 0);
          if (activeSum <= 0) continue;
          for (const s of activeSvcs) {
            const effectiveBps = (k.targetBps * s.bps) / activeSum;
            targetBpsByWallet.set(
              s.walletId,
              (targetBpsByWallet.get(s.walletId) ?? 0) + effectiveBps,
            );
            if (!agg.has(s.walletId)) {
              agg.set(s.walletId, { vnd: 0, pending: 0 });
            }
          }
        }
      }

      let totalVnd = 0;
      for (const v of agg.values()) totalVnd += v.vnd;

      rows = [...agg.entries()]
        .filter(([walletId]) => {
          const w = walletById.get(walletId);
          return w !== undefined && !w.archived;
        })
        .map(([walletId, val]) => {
          const targetBps = targetBpsByWallet.get(walletId);
          const targetPct = targetBps !== undefined ? Math.round(targetBps) / 100 : null;
          const targetVnd =
            targetBps !== undefined ? Math.round((totalVnd * targetBps) / 10000) : null;
          return {
            id: walletId,
            name: walletById.get(walletId)?.name ?? walletId,
            vnd: val.vnd,
            pending: val.pending,
            pct: roundPct(val.vnd, totalVnd),
            targetPct,
            gap: targetVnd !== null ? val.vnd - targetVnd : null,
          };
        });

      rows.sort((a, b) => {
        if (b.vnd !== a.vnd) return b.vnd - a.vnd;
        return a.name.localeCompare(b.name);
      });
    }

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

    const db = getDb(c.env);
    const [summary, rawKinds, assetRows, allocWallets, earmarkRows] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          id: personalAllocKinds.id,
          name: personalAllocKinds.name,
          assetGroupName: personalAllocKinds.assetGroupName,
          sortOrder: personalAllocKinds.sortOrder,
        })
        .from(personalAllocKinds)
        .where(eq(personalAllocKinds.userId, user.id))
        .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
          groupName: personalAssets.groupName,
        })
        .from(personalAssets)
        .where(eq(personalAssets.userId, user.id))
        .orderBy(asc(personalAssets.sortOrder), asc(personalAssets.createdAt))
        .all(),
      db
        .select({
          walletId: personalAllocWallets.walletId,
          kindId: personalAllocWallets.kindId,
          fundTarget: personalAllocWallets.fundTarget,
          fundTargetCurrency: personalAllocWallets.fundTargetCurrency,
          fundDueMmdd: personalAllocWallets.fundDueMmdd,
          fundPriority: personalAllocWallets.fundPriority,
        })
        .from(personalAllocWallets)
        .where(eq(personalAllocWallets.userId, user.id))
        .all(),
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

    const kinds = await ensureMissingAssetKinds(db, user.id, rawKinds, assetRows);
    const kindById = new Map(kinds.map((k) => [k.id, k]));
    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    const assetById = new Map(assetRows.map((a) => [a.id, a]));

    if (kindIdParam !== null && !kindById.has(kindIdParam)) {
      throw new ApiError('NOT_FOUND', 404, 'Kind not found');
    }
    if (walletIdParam !== null && !walletById.has(walletIdParam)) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    const assetKind = buildAssetKindMap(kinds, assetRows);
    const earmarks = parseEarmarks(earmarkRows);
    const held = await computeHeld(db, user.id, summary, allocWallets, assetKind, earmarks);

    const unratedSet = new Set(held.unratedWalletIds);
    const byWallet: BreakdownWalletRowView[] = [];
    const byAsset: BreakdownAssetRowView[] = [];

    if (kindIdParam !== null) {
      const kind = kindById.get(kindIdParam)!;
      const matchingHeld = held.rows.filter((r) => r.kindId === kindIdParam);

      for (const r of matchingHeld) {
        const w = walletById.get(r.walletId);
        byWallet.push({
          walletId: r.walletId,
          name: w?.name ?? r.walletId,
          vnd: r.vnd,
          pending: r.pending,
          kindId: kindIdParam,
          kindName: kind.name,
        });
      }

      const holdingsSumByWallet = new Map<string, number>();
      for (const w of summary.wallets) {
        if (w.archived || unratedSet.has(w.id)) continue;
        const holdings = summary.holdingsByWallet.get(w.id) ?? [];
        for (const h of holdings) {
          if ((h.costVnd ?? 0) <= 0) continue;
          if (assetKind.get(h.assetId) !== kindIdParam) continue;
          const cost = h.costVnd!;
          holdingsSumByWallet.set(w.id, (holdingsSumByWallet.get(w.id) ?? 0) + cost);
          byAsset.push({
            assetId: h.assetId,
            name: assetById.get(h.assetId)?.name ?? h.assetId,
            walletId: w.id,
            walletName: w.name,
            kindId: kindIdParam,
            kindName: kind.name,
            vnd: cost,
            pending: 0,
          });
        }
      }

      for (const r of matchingHeld) {
        const holdingsCost = holdingsSumByWallet.get(r.walletId) ?? 0;
        const cashPart = Math.max(0, r.vnd - holdingsCost);
        if (cashPart > 0) {
          const wName = walletById.get(r.walletId)?.name ?? r.walletId;
          byAsset.push({
            assetId: null,
            name: wName,
            walletId: r.walletId,
            walletName: wName,
            kindId: kindIdParam,
            kindName: kind.name,
            vnd: cashPart,
            pending: r.pending,
          });
        }
      }
    } else if (walletIdParam !== null) {
      const wallet = walletById.get(walletIdParam)!;
      const matchingHeld = held.rows.filter((r) => r.walletId === walletIdParam);

      for (const r of matchingHeld) {
        const kName = r.kindId ? (kindById.get(r.kindId)?.name ?? r.kindId) : null;
        byWallet.push({
          walletId: walletIdParam,
          name: kName ?? 'Tiền chờ đầu tư',
          vnd: r.vnd,
          pending: r.pending,
          kindId: r.kindId,
          kindName: kName,
        });
      }

      if (!wallet.archived && !unratedSet.has(wallet.id)) {
        const holdingsSumByKind = new Map<string, number>();
        const holdings = summary.holdingsByWallet.get(wallet.id) ?? [];
        for (const h of holdings) {
          if ((h.costVnd ?? 0) <= 0) continue;
          const kId = assetKind.get(h.assetId) ?? null;
          const kKey = kId ?? '';
          const cost = h.costVnd!;
          holdingsSumByKind.set(kKey, (holdingsSumByKind.get(kKey) ?? 0) + cost);
          byAsset.push({
            assetId: h.assetId,
            name: assetById.get(h.assetId)?.name ?? h.assetId,
            walletId: wallet.id,
            walletName: wallet.name,
            kindId: kId,
            kindName: kId ? (kindById.get(kId)?.name ?? null) : null,
            vnd: cost,
            pending: 0,
          });
        }

        for (const r of matchingHeld) {
          const kKey = r.kindId ?? '';
          const holdingsCost = holdingsSumByKind.get(kKey) ?? 0;
          const cashPart = Math.max(0, r.vnd - holdingsCost);
          if (cashPart > 0) {
            const kName = r.kindId ? (kindById.get(r.kindId)?.name ?? null) : null;
            byAsset.push({
              assetId: null,
              name: kName ?? 'Tiền chờ đầu tư',
              walletId: wallet.id,
              walletName: wallet.name,
              kindId: r.kindId,
              kindName: kName,
              vnd: cashPart,
              pending: r.pending,
            });
          }
        }
      }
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

    const db = getDb(c.env);
    const [
      summary,
      rawKinds,
      assetRows,
      allocWallets,
      planRows,
      lineRows,
      serviceRows,
      earmarkRows,
      activeRules,
    ] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          id: personalAllocKinds.id,
          name: personalAllocKinds.name,
          assetGroupName: personalAllocKinds.assetGroupName,
          sortOrder: personalAllocKinds.sortOrder,
        })
        .from(personalAllocKinds)
        .where(eq(personalAllocKinds.userId, user.id))
        .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
          groupName: personalAssets.groupName,
        })
        .from(personalAssets)
        .where(eq(personalAssets.userId, user.id))
        .orderBy(asc(personalAssets.sortOrder), asc(personalAssets.createdAt))
        .all(),
      db
        .select({
          walletId: personalAllocWallets.walletId,
          kindId: personalAllocWallets.kindId,
          fundTarget: personalAllocWallets.fundTarget,
          fundTargetCurrency: personalAllocWallets.fundTargetCurrency,
          fundDueMmdd: personalAllocWallets.fundDueMmdd,
          fundPriority: personalAllocWallets.fundPriority,
        })
        .from(personalAllocWallets)
        .where(eq(personalAllocWallets.userId, user.id))
        .all(),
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
        })
        .from(personalAllocPlans)
        .where(
          planIdParam !== null
            ? and(eq(personalAllocPlans.id, planIdParam), eq(personalAllocPlans.userId, user.id))
            : and(eq(personalAllocPlans.userId, user.id), eq(personalAllocPlans.isCurrent, 1)),
        )
        .all(),
      db
        .select({
          id: personalAllocPlanLines.id,
          planId: personalAllocPlanLines.planId,
          lineType: personalAllocPlanLines.lineType,
          kindId: personalAllocPlanLines.kindId,
          walletId: personalAllocPlanLines.walletId,
          ruleId: personalAllocPlanLines.ruleId,
          amount: personalAllocPlanLines.amount,
          bps: personalAllocPlanLines.bps,
        })
        .from(personalAllocPlanLines)
        .where(eq(personalAllocPlanLines.userId, user.id))
        .orderBy(asc(personalAllocPlanLines.sortOrder))
        .all(),
      db
        .select({
          planId: personalAllocPlanServices.planId,
          kindId: personalAllocPlanServices.kindId,
          walletId: personalAllocPlanServices.walletId,
          bps: personalAllocPlanServices.bps,
        })
        .from(personalAllocPlanServices)
        .where(eq(personalAllocPlanServices.userId, user.id))
        .orderBy(asc(personalAllocPlanServices.walletId))
        .all(),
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

    const plans = assemblePlans({ plans: planRows, lines: lineRows, services: serviceRows });
    const selectedPlan = plans[0] ?? null;
    if (!selectedPlan) {
      throw new ApiError('NOT_FOUND', 404, 'Plan not found');
    }

    const walletById = new Map(summary.wallets.map((w) => [w.id, w]));
    if (sourceWalletIdParam !== null && !walletById.has(sourceWalletIdParam)) {
      throw new ApiError('NOT_FOUND', 404, 'Source wallet not found');
    }

    const kinds = await ensureMissingAssetKinds(db, user.id, rawKinds, assetRows);
    const kindById = new Map(kinds.map((k) => [k.id, k]));
    const assetById = new Map(assetRows.map((a) => [a.id, a]));
    const allocWalletById = new Map(allocWallets.map((w) => [w.walletId, w]));
    const assetKind = buildAssetKindMap(kinds, assetRows);
    const earmarks = parseEarmarks(earmarkRows);

    const heldResult = await computeHeld(db, user.id, summary, allocWallets, assetKind, earmarks);

    const today = vnDate(new Date());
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

    const suggestKinds: SuggestPlan['kinds'] = selectedPlan.kinds.map((k) => {
      const activeServices: { walletId: string; bps: number }[] = [];
      for (const s of k.services) {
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
        name: kindById.get(k.kindId)?.name ?? k.kindId,
        targetBps: k.targetBps,
        services: activeServices,
      };
    });

    const planKindIds = new Set(suggestKinds.map((k) => k.kindId));

    // Held values for buildSuggestion (+ fixed lines into a wallet whose kind is in the plan)
    const suggestHeld: SuggestInput['held'] = heldResult.rows
      .filter((r): r is typeof r & { kindId: string } => r.kindId !== null)
      .map((r) => ({ kindId: r.kindId, walletId: r.walletId, vnd: r.vnd }));

    for (const f of activeFixed) {
      const planFixed = selectedPlan.fixed.find((pf) => pf.id === f.id);
      const fixedKindId = planFixed?.kindId ?? allocWalletById.get(f.walletId)?.kindId ?? null;
      const effectiveAmount = yearlyNeedByFixedId.get(f.id) ?? f.amount;
      if (fixedKindId !== null && planKindIds.has(fixedKindId) && effectiveAmount > 0) {
        suggestHeld.push({ kindId: fixedKindId, walletId: f.walletId, vnd: effectiveAmount });
      }
    }

    // Priority funds (no dueMmdd, priority = 1, missing > 0)
    const priorityFunds: SuggestInput['priorityFunds'] = [];
    for (const aw of allocWallets) {
      if (!aw.fundPriority || aw.fundTarget === null || aw.fundDueMmdd !== null) continue;
      if (!isActiveWallet(aw.walletId)) continue;
      const vndValue = summary.vndValues.get(aw.walletId) ?? null;
      if (vndValue === null) continue;
      const missing = aw.fundTarget - Math.max(0, vndValue);
      if (missing > 0) {
        priorityFunds.push({
          walletId: aw.walletId,
          kindId: aw.kindId,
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
          ? (allocWalletById.get(destWalletId)?.kindId ?? null)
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
        const kindId = assetId ? (assetKind.get(assetId) ?? null) : null;
        if (kindId !== null && planKindIds.has(kindId)) {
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

    const suggestPlan: SuggestPlan = {
      leanPreset: selectedPlan.leanPreset,
      roundStep: selectedPlan.roundStep,
      priorityCapPct: selectedPlan.priorityCapPct,
      fixed: activeFixed,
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

    const resBody: SuggestResponse = {
      ...suggestion,
      plan: selectedPlan,
      billsWindowEnd,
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

    interface ParsedAcceptLine {
      walletId: string;
      amount: number;
      parts: { kindId: string | null; amount: number }[];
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
      const parts: { kindId: string | null; amount: number }[] = [];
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
          parts.push({ kindId, amount: partObj.amount });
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
      { walletId: string; amount: number; partsByKind: Map<string | null, number> }
    >();
    const walletOrder: string[] = [];

    for (const line of parsedLines) {
      if (line.walletId === sourceWalletId || line.amount <= 0) continue;
      let entry = mergedByWallet.get(line.walletId);
      if (!entry) {
        entry = { walletId: line.walletId, amount: 0, partsByKind: new Map() };
        mergedByWallet.set(line.walletId, entry);
        walletOrder.push(line.walletId);
      }
      entry.amount += line.amount;
      for (const p of line.parts) {
        if (p.amount <= 0) continue;
        entry.partsByKind.set(p.kindId, (entry.partsByKind.get(p.kindId) ?? 0) + p.amount);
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
      const parts = [...merged.partsByKind.entries()].map(([kindId, amount]) => ({
        kindId,
        amount,
      }));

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
