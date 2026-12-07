import { Hono } from 'hono';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanDayTriggers,
  personalAllocPlanLines,
  personalAllocPlanLoans,
  personalAllocPlanServices,
  personalAllocPlans,
  personalContractLoans,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  ALLOC_TARGET_TYPES,
  allocTargetKey,
  parseAllocTargetKey,
  type AllocPlanFixedLineView,
  type AllocPlanKindLineView,
  type AllocPlanLoanLineView,
  type AllocPlanLoanMode,
  type AllocPlanResponse,
  type AllocPlansResponse,
  type AllocPlanServiceView,
  type AllocPlanTriggerView,
  type AllocPlanView,
  type AllocTarget,
  type AllocTargetType,
  type LeanPreset,
} from '@cc/core';
import { loadCategoryWallets, loadPlanViews } from './allocationRun';
import { name1to40, parseJson } from './validate';

const LEAN_PRESETS = new Set<LeanPreset>(['none', 'gentle', 'normal', 'strong', 'fastest']);
const ROUND_STEPS = new Set([1, 1000, 10000, 100000]);
const LOAN_MODES = new Set<AllocPlanLoanMode>(['fixed', 'percent']);

interface ParsedFixedLine {
  kindId: string | null;
  walletId: string;
  ruleId: string | null;
  amount: number | null;
}

interface ParsedKindLine {
  targetType: AllocTargetType;
  targetId: string;
  targetBps: number;
  services: AllocPlanServiceView[];
}

interface ParsedPlanInput {
  name: string;
  leanPreset: LeanPreset;
  roundStep: number;
  priorityCapPct: number;
  sortOrder: number | undefined;
  trigger: AllocPlanTriggerView;
  fixed: ParsedFixedLine[];
  kinds: ParsedKindLine[];
  loans: AllocPlanLoanLineView[] | undefined;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function parseOptionalId(v: unknown, field: string): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v.trim();
}

function parseRequiredId(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v.trim();
}

function parseIntInRange(v: unknown, min: number, max: number, field: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v;
}

function parsePlanInput(body: unknown): ParsedPlanInput {
  if (!isPlainObject(body)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }

  const name = name1to40(body.name);

  let leanPreset: LeanPreset = 'normal';
  if (body.leanPreset !== undefined) {
    if (typeof body.leanPreset !== 'string' || !LEAN_PRESETS.has(body.leanPreset as LeanPreset)) {
      throw new ApiError('VALIDATION', 422, 'Invalid leanPreset');
    }
    leanPreset = body.leanPreset as LeanPreset;
  }

  let roundStep = 10000;
  if (body.roundStep !== undefined) {
    if (
      typeof body.roundStep !== 'number' ||
      !Number.isInteger(body.roundStep) ||
      !ROUND_STEPS.has(body.roundStep)
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid roundStep');
    }
    roundStep = body.roundStep;
  }

  let priorityCapPct = 50;
  if (body.priorityCapPct !== undefined) {
    priorityCapPct = parseIntInRange(body.priorityCapPct, 0, 100, 'priorityCapPct');
  }

  let sortOrder: number | undefined;
  if (body.sortOrder !== undefined) {
    sortOrder = parseIntInRange(body.sortOrder, 0, Number.MAX_SAFE_INTEGER, 'sortOrder');
  }

  let trigger: AllocPlanTriggerView = { ruleId: null, categoryId: null, walletId: null };
  if (body.trigger !== undefined && body.trigger !== null) {
    if (!isPlainObject(body.trigger)) {
      throw new ApiError('VALIDATION', 422, 'Invalid trigger');
    }
    const dayOfMonth =
      body.trigger.dayOfMonth !== undefined && body.trigger.dayOfMonth !== null
        ? parseIntInRange(body.trigger.dayOfMonth, 1, 28, 'trigger.dayOfMonth')
        : null;
    trigger = {
      ruleId: parseOptionalId(body.trigger.ruleId, 'trigger.ruleId'),
      categoryId: parseOptionalId(body.trigger.categoryId, 'trigger.categoryId'),
      walletId: parseOptionalId(body.trigger.walletId, 'trigger.walletId'),
      ...(dayOfMonth !== null ? { dayOfMonth } : {}),
    };
  }

  const fixed: ParsedFixedLine[] = [];
  if (body.fixed !== undefined) {
    if (!Array.isArray(body.fixed)) {
      throw new ApiError('VALIDATION', 422, 'Invalid fixed');
    }
    for (const item of body.fixed) {
      if (!isPlainObject(item)) {
        throw new ApiError('VALIDATION', 422, 'Invalid fixed line');
      }
      const walletId = parseRequiredId(item.walletId, 'fixed.walletId');
      const kindId = parseOptionalId(item.kindId, 'fixed.kindId');
      if (kindId !== null && parseAllocTargetKey(kindId) === null) {
        throw new ApiError('VALIDATION', 422, 'Invalid fixed.kindId');
      }
      const ruleId = parseOptionalId(item.ruleId, 'fixed.ruleId');
      let amount: number | null = null;
      if (item.amount !== undefined && item.amount !== null) {
        amount = parseIntInRange(item.amount, 0, Number.MAX_SAFE_INTEGER, 'fixed.amount');
      } else if (ruleId === null) {
        throw new ApiError('VALIDATION', 422, 'fixed.amount is required');
      }
      fixed.push({ kindId, walletId, ruleId, amount });
    }
  }

  const kinds: ParsedKindLine[] = [];
  if (body.kinds !== undefined) {
    if (!Array.isArray(body.kinds)) {
      throw new ApiError('VALIDATION', 422, 'Invalid kinds');
    }
    const seenKinds = new Set<string>();

    for (const item of body.kinds) {
      if (!isPlainObject(item)) {
        throw new ApiError('VALIDATION', 422, 'Invalid kind line');
      }
      if (!ALLOC_TARGET_TYPES.includes(item.targetType as AllocTargetType)) {
        throw new ApiError('VALIDATION', 422, 'Invalid kinds.targetType');
      }
      const targetType = item.targetType as AllocTargetType;
      const targetId = parseRequiredId(item.targetId, 'kinds.targetId');
      const key = allocTargetKey({ type: targetType, id: targetId });
      if (seenKinds.has(key)) {
        throw new ApiError('VALIDATION', 422, 'Duplicate target');
      }
      seenKinds.add(key);

      const targetBps = parseIntInRange(item.targetBps, 0, 10000, 'kinds.targetBps');

      const services: AllocPlanServiceView[] = [];
      if (item.services !== undefined) {
        if (!Array.isArray(item.services)) {
          throw new ApiError('VALIDATION', 422, 'Invalid services');
        }
        const seenWallets = new Set<string>();
        let totalServiceBps = 0;

        for (const svc of item.services) {
          if (!isPlainObject(svc)) {
            throw new ApiError('VALIDATION', 422, 'Invalid service');
          }
          const walletId = parseRequiredId(svc.walletId, 'services.walletId');
          if (seenWallets.has(walletId)) {
            throw new ApiError('VALIDATION', 422, 'Duplicate service walletId');
          }
          seenWallets.add(walletId);
          const bps = parseIntInRange(svc.bps, 0, 10000, 'services.bps');
          totalServiceBps += bps;
          services.push({ walletId, bps });
        }

        if (services.length > 0 && totalServiceBps !== 10000) {
          throw new ApiError('VALIDATION', 422, 'Service percentages must sum to 10000 bps');
        }
      }

      kinds.push({ targetType, targetId, targetBps, services });
    }
  }

  let loans: AllocPlanLoanLineView[] | undefined;
  if (body.loans !== undefined) {
    if (!Array.isArray(body.loans)) {
      throw new ApiError('VALIDATION', 422, 'Invalid loans');
    }
    const seenLoans = new Set<string>();
    loans = [];
    for (const item of body.loans) {
      if (!isPlainObject(item)) {
        throw new ApiError('VALIDATION', 422, 'Invalid loan line');
      }
      const loanId = parseRequiredId(item.loanId, 'loans.loanId');
      if (seenLoans.has(loanId)) {
        throw new ApiError('VALIDATION', 422, 'Duplicate loanId');
      }
      seenLoans.add(loanId);

      if (typeof item.mode !== 'string' || !LOAN_MODES.has(item.mode as AllocPlanLoanMode)) {
        throw new ApiError('VALIDATION', 422, 'Invalid loans.mode');
      }
      const mode = item.mode as AllocPlanLoanMode;
      if (mode === 'fixed') {
        if (item.bps !== undefined && item.bps !== null) {
          throw new ApiError('VALIDATION', 422, 'loans.bps must be null for fixed mode');
        }
        const amount = parseIntInRange(item.amount, 0, Number.MAX_SAFE_INTEGER, 'loans.amount');
        loans.push({ loanId, mode, amount, bps: null });
      } else {
        if (item.amount !== undefined && item.amount !== null) {
          throw new ApiError('VALIDATION', 422, 'loans.amount must be null for percent mode');
        }
        const bps = parseIntInRange(item.bps, 1, 10000, 'loans.bps');
        loans.push({ loanId, mode, amount: null, bps });
      }
    }
  }

  return {
    name,
    leanPreset,
    roundStep,
    priorityCapPct,
    sortOrder,
    trigger,
    fixed,
    kinds,
    loans,
  };
}

function validatePercentTotal(
  kinds: readonly { targetBps: number }[],
  loans: readonly AllocPlanLoanLineView[],
): void {
  const totalKindBps = kinds.reduce((sum, k) => sum + k.targetBps, 0);
  const totalLoanPctBps = loans.reduce(
    (sum, l) => (l.mode === 'percent' ? sum + (l.bps ?? 0) : sum),
    0,
  );
  if (kinds.length > 0) {
    if (totalKindBps + totalLoanPctBps !== 10000) {
      throw new ApiError('VALIDATION', 422, 'Target percentages must sum to 10000 bps');
    }
  } else if (totalLoanPctBps > 10000) {
    throw new ApiError('VALIDATION', 422, 'Percent loan lines cannot exceed 10000 bps');
  }
}

function collectReferencedIds(input: ParsedPlanInput) {
  const targets = new Map<string, AllocTarget>();
  const walletIds = new Set<string>();
  const ruleIds = new Set<string>();
  const categoryIds = new Set<string>();

  if (input.trigger.ruleId) ruleIds.add(input.trigger.ruleId);
  if (input.trigger.categoryId) categoryIds.add(input.trigger.categoryId);
  if (input.trigger.walletId) walletIds.add(input.trigger.walletId);

  for (const f of input.fixed) {
    walletIds.add(f.walletId);
    const target = f.kindId ? parseAllocTargetKey(f.kindId) : null;
    if (target) targets.set(f.kindId!, target);
    if (f.ruleId) ruleIds.add(f.ruleId);
  }

  for (const k of input.kinds) {
    targets.set(allocTargetKey({ type: k.targetType, id: k.targetId }), {
      type: k.targetType,
      id: k.targetId,
    });
    for (const s of k.services) {
      walletIds.add(s.walletId);
    }
  }

  const of = (type: AllocTargetType) =>
    [...targets.values()].filter((t) => t.type === type).map((t) => t.id);
  for (const id of of('wallet')) walletIds.add(id);
  for (const id of of('category')) categoryIds.add(id);

  return {
    lineCategoryIds: of('category'),
    assetIds: of('asset'),
    walletIds: [...walletIds],
    ruleIds: [...ruleIds],
    categoryIds: [...categoryIds],
    loanIds: (input.loans ?? []).map((l) => l.loanId),
  };
}

function idInList(ids: string[]): SQL {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
}

/**
 * Loads plan metadata (user's plan count/maxSortOrder for create, or target plan row for update)
 * and verifies ownership of every referenced wallet, asset, rule and category in one query.
 * Another user's id → 404; a category line visible in no wallet → 422 (spec §11c, B1).
 */
async function loadMetaAndVerifyOwnership(
  db: Db,
  userId: string,
  input: ParsedPlanInput,
  existingPlanId?: string,
): Promise<{
  planCount: number;
  maxSortOrder: number;
  existingIsCurrent: number;
  existingSortOrder: number;
  existingHasDayTrigger: boolean;
  existingLoans: AllocPlanLoanLineView[];
}> {
  const refs = collectReferencedIds(input);

  const branches: SQL[] = [];
  if (existingPlanId !== undefined) {
    branches.push(
      sql`SELECT 'plan' AS t, id, is_current AS a, sort_order AS b FROM personal_alloc_plans WHERE id = ${existingPlanId} AND user_id = ${userId}`,
    );
    branches.push(
      sql`SELECT 'day_trigger' AS t, plan_id AS id, day AS a, 0 AS b FROM personal_alloc_plan_day_triggers WHERE plan_id = ${existingPlanId} AND user_id = ${userId}`,
    );
    if (input.loans === undefined) {
      branches.push(
        sql`SELECT CASE WHEN mode = 'fixed' THEN 'plan_loan_fixed' ELSE 'plan_loan_percent' END AS t, loan_id AS id, CASE WHEN mode = 'fixed' THEN amount ELSE bps END AS a, sort_order AS b FROM personal_alloc_plan_loans WHERE plan_id = ${existingPlanId} AND user_id = ${userId}`,
      );
    }
  } else {
    branches.push(
      sql`SELECT 'meta' AS t, '' AS id, COUNT(*) AS a, COALESCE(MAX(sort_order), -1) AS b FROM personal_alloc_plans WHERE user_id = ${userId}`,
    );
  }

  if (refs.assetIds.length > 0) {
    branches.push(
      sql`SELECT 'asset' AS t, id, 0 AS a, 0 AS b FROM personal_assets WHERE user_id = ${userId} AND id IN (${idInList(refs.assetIds)})`,
    );
  }
  if (refs.walletIds.length > 0) {
    branches.push(
      sql`SELECT 'wallet' AS t, id, 0 AS a, 0 AS b FROM personal_wallets WHERE user_id = ${userId} AND id IN (${idInList(refs.walletIds)})`,
    );
  }
  if (refs.ruleIds.length > 0) {
    branches.push(
      sql`SELECT 'rule' AS t, id, 0 AS a, 0 AS b FROM personal_recurring_rules WHERE user_id = ${userId} AND id IN (${idInList(refs.ruleIds)})`,
    );
  }
  if (refs.categoryIds.length > 0) {
    branches.push(
      sql`SELECT 'category' AS t, id, 0 AS a, 0 AS b FROM personal_categories WHERE user_id = ${userId} AND id IN (${idInList(refs.categoryIds)})`,
    );
  }

  const [rows, categoryWallets, loanRows] = await Promise.all([
    db.all<{ t: string; id: string; a: number; b: number }>(sql.join(branches, sql` UNION ALL `)),
    refs.lineCategoryIds.length > 0 ? loadCategoryWallets(db, userId) : Promise.resolve(null),
    refs.loanIds.length > 0
      ? db
          .select({
            id: personalContractLoans.id,
            paidBy: personalContractLoans.paidBy,
            archivedAt: personalContractLoans.archivedAt,
          })
          .from(personalContractLoans)
          .where(
            and(
              eq(personalContractLoans.userId, userId),
              inArray(personalContractLoans.id, refs.loanIds),
            ),
          )
          .all()
      : Promise.resolve([]),
  ]);

  let planCount = 0;
  let maxSortOrder = -1;
  let foundPlan = false;
  let existingIsCurrent = 0;
  let existingSortOrder = 0;
  let existingHasDayTrigger = false;

  const ownedAssets = new Set<string>();
  const ownedWallets = new Set<string>();
  const ownedRules = new Set<string>();
  const ownedCategories = new Set<string>();
  const existingLoanEntries: { sortOrder: number; view: AllocPlanLoanLineView }[] = [];

  for (const r of rows) {
    if (r.t === 'meta') {
      planCount = Number(r.a);
      maxSortOrder = Number(r.b);
    } else if (r.t === 'plan') {
      foundPlan = true;
      existingIsCurrent = Number(r.a);
      existingSortOrder = Number(r.b);
    } else if (r.t === 'day_trigger') {
      existingHasDayTrigger = true;
    } else if (r.t === 'plan_loan_fixed') {
      existingLoanEntries.push({
        sortOrder: Number(r.b),
        view: { loanId: r.id, mode: 'fixed', amount: Number(r.a), bps: null },
      });
    } else if (r.t === 'plan_loan_percent') {
      existingLoanEntries.push({
        sortOrder: Number(r.b),
        view: { loanId: r.id, mode: 'percent', amount: null, bps: Number(r.a) },
      });
    } else if (r.t === 'asset') {
      ownedAssets.add(r.id);
    } else if (r.t === 'wallet') {
      ownedWallets.add(r.id);
    } else if (r.t === 'rule') {
      ownedRules.add(r.id);
    } else if (r.t === 'category') {
      ownedCategories.add(r.id);
    }
  }
  existingLoanEntries.sort((x, y) => x.sortOrder - y.sortOrder);
  const existingLoans = existingLoanEntries.map((e) => e.view);

  if (existingPlanId !== undefined && !foundPlan) {
    throw new ApiError('NOT_FOUND', 404, 'Plan not found');
  }
  for (const id of refs.assetIds) {
    if (!ownedAssets.has(id)) throw new ApiError('NOT_FOUND', 404, 'Asset not found');
  }
  for (const id of refs.walletIds) {
    if (!ownedWallets.has(id)) throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  }
  for (const id of refs.ruleIds) {
    if (!ownedRules.has(id)) throw new ApiError('NOT_FOUND', 404, 'Rule not found');
  }
  for (const id of refs.categoryIds) {
    if (!ownedCategories.has(id)) throw new ApiError('NOT_FOUND', 404, 'Category not found');
  }
  for (const id of refs.lineCategoryIds) {
    if ((categoryWallets?.get(id)?.walletIds.length ?? 0) === 0) {
      throw new ApiError('VALIDATION', 422, 'The category is turned off in every wallet');
    }
  }
  if (refs.loanIds.length > 0) {
    const loanById = new Map(loanRows.map((l) => [l.id, l]));
    for (const id of refs.loanIds) {
      const loan = loanById.get(id);
      if (!loan) throw new ApiError('NOT_FOUND', 404, 'Loan not found');
      if (loan.paidBy !== 'owner') {
        throw new ApiError('VALIDATION', 422, 'Only own loans can be added to a plan');
      }
      if (loan.archivedAt !== null) {
        throw new ApiError('VALIDATION', 422, 'Archived loans cannot be added to a plan');
      }
    }
  }

  return {
    planCount,
    maxSortOrder,
    existingIsCurrent,
    existingSortOrder,
    existingHasDayTrigger,
    existingLoans,
  };
}

function buildPlanChildRows(planId: string, userId: string, input: ParsedPlanInput) {
  const fixedViews: AllocPlanFixedLineView[] = [];
  const lineRows: {
    id: string;
    planId: string;
    userId: string;
    lineType: 'fixed' | 'kind';
    sortOrder: number;
    targetType: AllocTargetType | null;
    targetId: string | null;
    walletId: string | null;
    ruleId: string | null;
    amount: number | null;
    bps: number | null;
  }[] = [];

  input.fixed.forEach((f, idx) => {
    const id = newId();
    const target = f.kindId ? parseAllocTargetKey(f.kindId) : null;
    lineRows.push({
      id,
      planId,
      userId,
      lineType: 'fixed',
      sortOrder: idx,
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      walletId: f.walletId,
      ruleId: f.ruleId,
      amount: f.amount,
      bps: null,
    });
    fixedViews.push({
      id,
      kindId: f.kindId,
      walletId: f.walletId,
      ruleId: f.ruleId,
      amount: f.amount,
    });
  });

  const kindViews: AllocPlanKindLineView[] = [];
  const serviceRows: {
    planId: string;
    userId: string;
    targetType: AllocTargetType;
    targetId: string;
    walletId: string;
    bps: number;
  }[] = [];

  input.kinds.forEach((k, idx) => {
    lineRows.push({
      id: newId(),
      planId,
      userId,
      lineType: 'kind',
      sortOrder: idx,
      targetType: k.targetType,
      targetId: k.targetId,
      walletId: null,
      ruleId: null,
      amount: null,
      bps: k.targetBps,
    });
    for (const s of k.services) {
      serviceRows.push({
        planId,
        userId,
        targetType: k.targetType,
        targetId: k.targetId,
        walletId: s.walletId,
        bps: s.bps,
      });
    }
    kindViews.push({
      targetType: k.targetType,
      targetId: k.targetId,
      targetBps: k.targetBps,
      services: k.services,
    });
  });

  const loanViews: AllocPlanLoanLineView[] = [];
  const loanRows: {
    planId: string;
    loanId: string;
    userId: string;
    mode: AllocPlanLoanMode;
    amount: number | null;
    bps: number | null;
    sortOrder: number;
  }[] = [];

  (input.loans ?? []).forEach((l, idx) => {
    loanRows.push({
      planId,
      loanId: l.loanId,
      userId,
      mode: l.mode,
      amount: l.amount,
      bps: l.bps,
      sortOrder: idx,
    });
    loanViews.push({
      loanId: l.loanId,
      mode: l.mode,
      amount: l.amount,
      bps: l.bps,
    });
  });

  return { lineRows, serviceRows, loanRows, fixedViews, kindViews, loanViews };
}

async function loadSinglePlanView(db: Db, userId: string, planId: string): Promise<AllocPlanView | null> {
  return (await loadPlanViews(db, userId, { planId }))[0] ?? null;
}

export function allocationPlansRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/allocation/plans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const body: AllocPlansResponse = {
      plans: await loadPlanViews(db, user.id),
    };
    return c.json(body, 200);
  });

  app.post('/me/personal/allocation/plans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseJson<unknown>(c);
    const input = parsePlanInput(raw);
    validatePercentTotal(input.kinds, input.loans ?? []);
    const db = getDb(c.env);

    const { planCount, maxSortOrder } = await loadMetaAndVerifyOwnership(db, user.id, input);

    const planId = newId();
    const now = nowIso();
    const isCurrent = planCount === 0 ? 1 : 0;
    const sortOrder = input.sortOrder ?? maxSortOrder + 1;
    const { lineRows, serviceRows, loanRows, fixedViews, kindViews, loanViews } =
      buildPlanChildRows(planId, user.id, input);

    const stmts: BatchItem<'sqlite'>[] = [
      db.insert(personalAllocPlans).values({
        id: planId,
        userId: user.id,
        name: input.name,
        isCurrent,
        leanPreset: input.leanPreset,
        roundStep: input.roundStep,
        priorityCapPct: input.priorityCapPct,
        triggerRuleId: input.trigger.ruleId,
        triggerCategoryId: input.trigger.categoryId,
        triggerWalletId: input.trigger.walletId,
        sortOrder,
        createdAt: now,
        updatedAt: now,
      }),
    ];

    if (lineRows.length > 0) {
      stmts.push(db.insert(personalAllocPlanLines).values(lineRows));
    }
    if (serviceRows.length > 0) {
      stmts.push(db.insert(personalAllocPlanServices).values(serviceRows));
    }
    if (loanRows.length > 0) {
      stmts.push(db.insert(personalAllocPlanLoans).values(loanRows));
    }
    if (input.trigger.dayOfMonth !== undefined && input.trigger.dayOfMonth !== null) {
      stmts.push(
        db.insert(personalAllocPlanDayTriggers).values({
          planId,
          userId: user.id,
          day: input.trigger.dayOfMonth,
        }),
      );
    }

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const resBody: AllocPlanResponse = {
      plan: {
        id: planId,
        name: input.name,
        isCurrent: Boolean(isCurrent),
        sortOrder,
        leanPreset: input.leanPreset,
        roundStep: input.roundStep,
        priorityCapPct: input.priorityCapPct,
        trigger: input.trigger,
        fixed: fixedViews,
        kinds: kindViews,
        loans: loanViews,
      },
    };
    return c.json(resBody, 201);
  });

  app.put('/me/personal/allocation/plans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const planId = c.req.param('id');
    const raw = await parseJson<unknown>(c);
    const input = parsePlanInput(raw);
    const db = getDb(c.env);

    const { existingIsCurrent, existingSortOrder, existingHasDayTrigger, existingLoans } =
      await loadMetaAndVerifyOwnership(db, user.id, input, planId);
    validatePercentTotal(input.kinds, input.loans ?? existingLoans);

    const now = nowIso();
    const sortOrder = input.sortOrder ?? existingSortOrder;
    const { lineRows, serviceRows, loanRows, fixedViews, kindViews, loanViews } =
      buildPlanChildRows(planId, user.id, input);

    const stmts: BatchItem<'sqlite'>[] = [
      db
        .update(personalAllocPlans)
        .set({
          name: input.name,
          leanPreset: input.leanPreset,
          roundStep: input.roundStep,
          priorityCapPct: input.priorityCapPct,
          triggerRuleId: input.trigger.ruleId,
          triggerCategoryId: input.trigger.categoryId,
          triggerWalletId: input.trigger.walletId,
          sortOrder,
          updatedAt: now,
        })
        .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id))),
      db
        .delete(personalAllocPlanLines)
        .where(
          and(eq(personalAllocPlanLines.planId, planId), eq(personalAllocPlanLines.userId, user.id)),
        ),
      db
        .delete(personalAllocPlanServices)
        .where(
          and(
            eq(personalAllocPlanServices.planId, planId),
            eq(personalAllocPlanServices.userId, user.id),
          ),
        ),
    ];

    if (lineRows.length > 0) {
      stmts.push(db.insert(personalAllocPlanLines).values(lineRows));
    }
    if (serviceRows.length > 0) {
      stmts.push(db.insert(personalAllocPlanServices).values(serviceRows));
    }
    if (input.loans !== undefined) {
      stmts.push(
        db
          .delete(personalAllocPlanLoans)
          .where(
            and(
              eq(personalAllocPlanLoans.planId, planId),
              eq(personalAllocPlanLoans.userId, user.id),
            ),
          ),
      );
      if (loanRows.length > 0) {
        stmts.push(db.insert(personalAllocPlanLoans).values(loanRows));
      }
    }
    if (input.trigger.dayOfMonth !== undefined && input.trigger.dayOfMonth !== null) {
      stmts.push(
        db
          .insert(personalAllocPlanDayTriggers)
          .values({
            planId,
            userId: user.id,
            day: input.trigger.dayOfMonth,
          })
          .onConflictDoUpdate({
            target: personalAllocPlanDayTriggers.planId,
            set: { day: input.trigger.dayOfMonth },
          }),
      );
    } else if (existingHasDayTrigger) {
      stmts.push(
        db
          .delete(personalAllocPlanDayTriggers)
          .where(
            and(
              eq(personalAllocPlanDayTriggers.planId, planId),
              eq(personalAllocPlanDayTriggers.userId, user.id),
            ),
          ),
      );
    }

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const resBody: AllocPlanResponse = {
      plan: {
        id: planId,
        name: input.name,
        isCurrent: Boolean(existingIsCurrent),
        sortOrder,
        leanPreset: input.leanPreset,
        roundStep: input.roundStep,
        priorityCapPct: input.priorityCapPct,
        trigger: input.trigger,
        fixed: fixedViews,
        kinds: kindViews,
        loans: input.loans !== undefined ? loanViews : existingLoans,
      },
    };
    return c.json(resBody, 200);
  });

  app.post('/me/personal/allocation/plans/:id/current', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const planId = c.req.param('id');
    const db = getDb(c.env);

    const existing = await db
      .select({ id: personalAllocPlans.id })
      .from(personalAllocPlans)
      .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id)))
      .get();

    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Plan not found');
    }

    const now = nowIso();
    await db.batch([
      db
        .update(personalAllocPlans)
        .set({ isCurrent: 0, updatedAt: now })
        .where(and(eq(personalAllocPlans.userId, user.id), eq(personalAllocPlans.isCurrent, 1))),
      db
        .update(personalAllocPlans)
        .set({ isCurrent: 1, updatedAt: now })
        .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id))),
    ]);

    const plan = (await loadSinglePlanView(db, user.id, planId))!;
    const resBody: AllocPlanResponse = { plan };
    return c.json(resBody, 200);
  });

  app.delete('/me/personal/allocation/plans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const planId = c.req.param('id');
    const db = getDb(c.env);

    const existing = await db
      .select({ id: personalAllocPlans.id, isCurrent: personalAllocPlans.isCurrent })
      .from(personalAllocPlans)
      .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id)))
      .get();

    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Plan not found');
    }

    await db
      .delete(personalAllocPlans)
      .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, user.id)));

    if (existing.isCurrent === 1) {
      const next = await db
        .select({ id: personalAllocPlans.id })
        .from(personalAllocPlans)
        .where(eq(personalAllocPlans.userId, user.id))
        .orderBy(asc(personalAllocPlans.sortOrder), asc(personalAllocPlans.createdAt))
        .limit(1)
        .get();

      if (next) {
        await db
          .update(personalAllocPlans)
          .set({ isCurrent: 1, updatedAt: nowIso() })
          .where(and(eq(personalAllocPlans.id, next.id), eq(personalAllocPlans.userId, user.id)));
      }
    }

    return c.json({ ok: true }, 200);
  });

  return app;
}
