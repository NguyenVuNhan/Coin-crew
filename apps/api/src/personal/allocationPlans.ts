import { Hono } from 'hono';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanLines,
  personalAllocPlanServices,
  personalAllocPlans,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import type {
  AllocPlanFixedLineView,
  AllocPlanKindLineView,
  AllocPlanResponse,
  AllocPlansResponse,
  AllocPlanServiceView,
  AllocPlanTriggerView,
  AllocPlanView,
  LeanPreset,
} from '@cc/core';
import { ensureInvestCategories, fixedCategoryId } from './fixedCategories';
import { name1to40, parseJson } from './validate';

const LEAN_PRESETS = new Set<LeanPreset>(['none', 'gentle', 'normal', 'strong', 'fastest']);
const ROUND_STEPS = new Set([1, 1000, 10000, 100000]);

interface ParsedFixedLine {
  kindId: string | null;
  walletId: string;
  ruleId: string | null;
  amount: number | null;
}

interface ParsedKindLine {
  kindId: string;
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
    trigger = {
      ruleId: parseOptionalId(body.trigger.ruleId, 'trigger.ruleId'),
      categoryId: parseOptionalId(body.trigger.categoryId, 'trigger.categoryId'),
      walletId: parseOptionalId(body.trigger.walletId, 'trigger.walletId'),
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
    let totalKindBps = 0;

    for (const item of body.kinds) {
      if (!isPlainObject(item)) {
        throw new ApiError('VALIDATION', 422, 'Invalid kind line');
      }
      const kindId = parseRequiredId(item.kindId, 'kinds.kindId');
      if (seenKinds.has(kindId)) {
        throw new ApiError('VALIDATION', 422, 'Duplicate kindId');
      }
      seenKinds.add(kindId);

      const targetBps = parseIntInRange(item.targetBps, 0, 10000, 'kinds.targetBps');
      totalKindBps += targetBps;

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

      kinds.push({ kindId, targetBps, services });
    }

    if (kinds.length > 0 && totalKindBps !== 10000) {
      throw new ApiError('VALIDATION', 422, 'Kind percentages must sum to 10000 bps');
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
  };
}

function collectReferencedIds(input: ParsedPlanInput) {
  const kindIds = new Set<string>();
  const walletIds = new Set<string>();
  const ruleIds = new Set<string>();
  const categoryIds = new Set<string>();

  if (input.trigger.ruleId) ruleIds.add(input.trigger.ruleId);
  if (input.trigger.categoryId) categoryIds.add(input.trigger.categoryId);
  if (input.trigger.walletId) walletIds.add(input.trigger.walletId);

  for (const f of input.fixed) {
    walletIds.add(f.walletId);
    if (f.kindId) kindIds.add(f.kindId);
    if (f.ruleId) ruleIds.add(f.ruleId);
  }

  for (const k of input.kinds) {
    kindIds.add(k.kindId);
    for (const s of k.services) {
      walletIds.add(s.walletId);
    }
  }

  return {
    kindIds: [...kindIds],
    walletIds: [...walletIds],
    ruleIds: [...ruleIds],
    categoryIds: [...categoryIds],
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
 * and verifies ownership of all referenced kinds (Đầu tư sub-categories), wallets, rules, and
 * categories in one query. Another user's id → 404; a category outside Đầu tư as a kind → 422.
 */
async function loadMetaAndVerifyOwnership(
  db: Db,
  userId: string,
  input: ParsedPlanInput,
  existingPlanId?: string,
): Promise<{ planCount: number; maxSortOrder: number; existingIsCurrent: number; existingSortOrder: number }> {
  const refs = collectReferencedIds(input);

  const branches: SQL[] = [];
  if (existingPlanId !== undefined) {
    branches.push(
      sql`SELECT 'plan' AS t, id, is_current AS a, sort_order AS b FROM personal_alloc_plans WHERE id = ${existingPlanId} AND user_id = ${userId}`,
    );
  } else {
    branches.push(
      sql`SELECT 'meta' AS t, '' AS id, COUNT(*) AS a, COALESCE(MAX(sort_order), -1) AS b FROM personal_alloc_plans WHERE user_id = ${userId}`,
    );
  }

  if (refs.kindIds.length > 0) {
    // A kind is a Đầu tư sub-category (spec §11b, A15): `a` = 1 when its parent is Đầu tư.
    const investId = fixedCategoryId(userId, 'invest');
    branches.push(
      sql`SELECT 'kind' AS t, id, CASE WHEN parent_id = ${investId} THEN 1 ELSE 0 END AS a, 0 AS b FROM personal_categories WHERE user_id = ${userId} AND id IN (${idInList(refs.kindIds)})`,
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

  const rows = await db.all<{ t: string; id: string; a: number; b: number }>(
    sql.join(branches, sql` UNION ALL `),
  );

  let planCount = 0;
  let maxSortOrder = -1;
  let foundPlan = false;
  let existingIsCurrent = 0;
  let existingSortOrder = 0;

  const ownedKinds = new Map<string, boolean>();
  const ownedWallets = new Set<string>();
  const ownedRules = new Set<string>();
  const ownedCategories = new Set<string>();

  for (const r of rows) {
    if (r.t === 'meta') {
      planCount = Number(r.a);
      maxSortOrder = Number(r.b);
    } else if (r.t === 'plan') {
      foundPlan = true;
      existingIsCurrent = Number(r.a);
      existingSortOrder = Number(r.b);
    } else if (r.t === 'kind') {
      ownedKinds.set(r.id, Number(r.a) === 1);
    } else if (r.t === 'wallet') {
      ownedWallets.add(r.id);
    } else if (r.t === 'rule') {
      ownedRules.add(r.id);
    } else if (r.t === 'category') {
      ownedCategories.add(r.id);
    }
  }

  if (existingPlanId !== undefined && !foundPlan) {
    throw new ApiError('NOT_FOUND', 404, 'Plan not found');
  }
  for (const id of refs.kindIds) {
    if (!ownedKinds.has(id)) throw new ApiError('NOT_FOUND', 404, 'Kind not found');
  }
  for (const id of refs.kindIds) {
    if (!ownedKinds.get(id)) {
      throw new ApiError('VALIDATION', 422, 'A kind must be a Đầu tư sub-category');
    }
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

  return { planCount, maxSortOrder, existingIsCurrent, existingSortOrder };
}

function buildPlanChildRows(planId: string, userId: string, input: ParsedPlanInput) {
  const fixedViews: AllocPlanFixedLineView[] = [];
  const lineRows: {
    id: string;
    planId: string;
    userId: string;
    lineType: 'fixed' | 'kind';
    sortOrder: number;
    categoryId: string | null;
    walletId: string | null;
    ruleId: string | null;
    amount: number | null;
    bps: number | null;
  }[] = [];

  input.fixed.forEach((f, idx) => {
    const id = newId();
    lineRows.push({
      id,
      planId,
      userId,
      lineType: 'fixed',
      sortOrder: idx,
      categoryId: f.kindId,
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
    categoryId: string;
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
      categoryId: k.kindId,
      walletId: null,
      ruleId: null,
      amount: null,
      bps: k.targetBps,
    });
    for (const s of k.services) {
      serviceRows.push({
        planId,
        userId,
        categoryId: k.kindId,
        walletId: s.walletId,
        bps: s.bps,
      });
    }
    kindViews.push({
      kindId: k.kindId,
      targetBps: k.targetBps,
      services: k.services,
    });
  });

  return { lineRows, serviceRows, fixedViews, kindViews };
}

function assemblePlanViews(
  planRows: {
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
  }[],
  lineRows: {
    id: string;
    planId: string;
    lineType: 'fixed' | 'kind';
    kindId: string | null;
    walletId: string | null;
    ruleId: string | null;
    amount: number | null;
    bps: number | null;
  }[],
  serviceRows: {
    planId: string;
    kindId: string;
    walletId: string;
    bps: number;
  }[],
): AllocPlanView[] {
  const servicesByPlanKind = new Map<string, AllocPlanServiceView[]>();
  for (const s of serviceRows) {
    const key = `${s.planId}:${s.kindId}`;
    const list = servicesByPlanKind.get(key) ?? [];
    list.push({ walletId: s.walletId, bps: s.bps });
    servicesByPlanKind.set(key, list);
  }

  const fixedByPlan = new Map<string, AllocPlanFixedLineView[]>();
  const kindsByPlan = new Map<string, AllocPlanKindLineView[]>();

  for (const l of lineRows) {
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

  return planRows.map((p) => ({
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

async function loadSinglePlanView(db: Db, userId: string, planId: string): Promise<AllocPlanView | null> {
  const [planRows, lineRows, serviceRows] = await Promise.all([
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
      .where(and(eq(personalAllocPlans.id, planId), eq(personalAllocPlans.userId, userId)))
      .all(),
    db
      .select({
        id: personalAllocPlanLines.id,
        planId: personalAllocPlanLines.planId,
        lineType: personalAllocPlanLines.lineType,
        kindId: personalAllocPlanLines.categoryId,
        walletId: personalAllocPlanLines.walletId,
        ruleId: personalAllocPlanLines.ruleId,
        amount: personalAllocPlanLines.amount,
        bps: personalAllocPlanLines.bps,
      })
      .from(personalAllocPlanLines)
      .where(and(eq(personalAllocPlanLines.planId, planId), eq(personalAllocPlanLines.userId, userId)))
      .orderBy(asc(personalAllocPlanLines.sortOrder))
      .all(),
    db
      .select({
        planId: personalAllocPlanServices.planId,
        kindId: personalAllocPlanServices.categoryId,
        walletId: personalAllocPlanServices.walletId,
        bps: personalAllocPlanServices.bps,
      })
      .from(personalAllocPlanServices)
      .where(
        and(eq(personalAllocPlanServices.planId, planId), eq(personalAllocPlanServices.userId, userId)),
      )
      .orderBy(asc(personalAllocPlanServices.walletId))
      .all(),
  ]);

  if (planRows.length === 0) return null;
  return assemblePlanViews(planRows, lineRows, serviceRows)[0]!;
}

export function allocationPlansRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/allocation/plans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    await ensureInvestCategories(db, user.id);

    const [planRows, lineRows, serviceRows] = await Promise.all([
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
        .where(eq(personalAllocPlans.userId, user.id))
        .orderBy(asc(personalAllocPlans.sortOrder), asc(personalAllocPlans.createdAt))
        .all(),
      db
        .select({
          id: personalAllocPlanLines.id,
          planId: personalAllocPlanLines.planId,
          lineType: personalAllocPlanLines.lineType,
          kindId: personalAllocPlanLines.categoryId,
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
          kindId: personalAllocPlanServices.categoryId,
          walletId: personalAllocPlanServices.walletId,
          bps: personalAllocPlanServices.bps,
        })
        .from(personalAllocPlanServices)
        .where(eq(personalAllocPlanServices.userId, user.id))
        .orderBy(asc(personalAllocPlanServices.walletId))
        .all(),
    ]);

    const body: AllocPlansResponse = {
      plans: assemblePlanViews(planRows, lineRows, serviceRows),
    };
    return c.json(body, 200);
  });

  app.post('/me/personal/allocation/plans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const raw = await parseJson<unknown>(c);
    const input = parsePlanInput(raw);
    const db = getDb(c.env);

    const { planCount, maxSortOrder } = await loadMetaAndVerifyOwnership(db, user.id, input);

    const planId = newId();
    const now = nowIso();
    const isCurrent = planCount === 0 ? 1 : 0;
    const sortOrder = input.sortOrder ?? maxSortOrder + 1;
    const { lineRows, serviceRows, fixedViews, kindViews } = buildPlanChildRows(
      planId,
      user.id,
      input,
    );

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

    const { existingIsCurrent, existingSortOrder } = await loadMetaAndVerifyOwnership(
      db,
      user.id,
      input,
      planId,
    );

    const now = nowIso();
    const sortOrder = input.sortOrder ?? existingSortOrder;
    const { lineRows, serviceRows, fixedViews, kindViews } = buildPlanChildRows(
      planId,
      user.id,
      input,
    );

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
