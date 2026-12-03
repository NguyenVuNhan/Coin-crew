import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalAssetCounts,
  personalAssets,
  personalCaptureCounters,
  personalCaptureFlags,
  personalImportItems,
  personalImportMappings,
  personalImportNames,
  personalImports,
  personalPlannedItems,
} from '@cc/api-db/schema';
import { sha256Hex } from '@cc/api-util/ids';
import {
  importRefSeed,
  isValidQuantity,
  type DupCandidate,
  type ImportMapping,
  type ImportRow,
  type ImportView,
} from '@cc/core';

export const IMPORT_USER_DAY_LIMIT = 2500;
export const IMPORT_APP_DAY_LIMIT = 6000;

/**
 * D1 caps bound parameters at 100 per SQL statement.
 * Each batch size below satisfies `batchSize * columnCount <= 96`.
 */
const PLANNED_INSERT_CHUNK = 8; // <= 12 cols * 8 = 96
const IMPORT_ITEM_INSERT_CHUNK = 20; // 4 cols * 20 = 80
const FLAG_INSERT_CHUNK = 20; // 4 cols * 20 = 80
const NAME_UPSERT_CHUNK = 18; // 5 cols * 18 = 90
const ASSET_INSERT_CHUNK = 8; // <= 11 cols * 8 = 88
const ASSET_COUNT_INSERT_CHUNK = 25; // 3 cols * 25 = 75

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function importAllowanceWindow(now: Date): string {
  return `d:${now.toISOString().slice(0, 10)}`;
}

export function importUserScope(userId: string): string {
  return `import:user:${userId}`;
}

export const IMPORT_APP_SCOPE = 'import:all';

export async function allowanceLeft(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ userLeft: number; appLeft: number }> {
  const window = importAllowanceWindow(now);
  const userScope = importUserScope(userId);

  const rows = await db
    .select({
      scope: personalCaptureCounters.scope,
      count: personalCaptureCounters.count,
    })
    .from(personalCaptureCounters)
    .where(
      and(
        eq(personalCaptureCounters.window, window),
        inArray(personalCaptureCounters.scope, [userScope, IMPORT_APP_SCOPE]),
      ),
    )
    .all();

  let userUsed = 0;
  let appUsed = 0;
  for (const row of rows) {
    if (row.scope === userScope) userUsed = row.count;
    else if (row.scope === IMPORT_APP_SCOPE) appUsed = row.count;
  }

  return {
    userLeft: Math.max(0, IMPORT_USER_DAY_LIMIT - userUsed),
    appLeft: Math.max(0, IMPORT_APP_DAY_LIMIT - appUsed),
  };
}

export function allowanceStmts(
  db: Db,
  userId: string,
  count: number,
  now: Date,
): BatchItem<'sqlite'>[] {
  if (count <= 0) return [];
  const window = importAllowanceWindow(now);
  const userScope = importUserScope(userId);

  return [
    db
      .insert(personalCaptureCounters)
      .values([
        { scope: userScope, window, count },
        { scope: IMPORT_APP_SCOPE, window, count },
      ])
      .onConflictDoUpdate({
        target: [personalCaptureCounters.scope, personalCaptureCounters.window],
        set: { count: sql`${personalCaptureCounters.count} + excluded.count` },
      }) as unknown as BatchItem<'sqlite'>,
  ];
}

export async function hashRefSeed(seed: string): Promise<string> {
  const hex = await sha256Hex(seed);
  return `sheet:h:${hex.slice(0, 32)}`;
}

export async function computeImportRefKey(row: ImportRow): Promise<string> {
  const seed = importRefSeed(row);
  return 'refKey' in seed ? seed.refKey : hashRefSeed(seed.hashSeed);
}

/**
 * Convert a decimal quantity string from an ImportRow (e.g. "25.3" or "25,3")
 * into the asset's integer smallest unit for `decimals`.
 */
export function parseImportQuantity(raw: string | null, decimals: number): number | null {
  if (!raw) return null;
  const s = raw.trim().replace(',', '.');
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const whole = m[1]!;
  const frac = m[2] ?? '';
  if (frac.length <= decimals) {
    const val = Number(whole + frac.padEnd(decimals, '0'));
    return isValidQuantity(val) ? val : null;
  }
  const scale = 10 ** decimals;
  const val = Math.round(Number(s) * scale);
  return isValidQuantity(val) ? val : null;
}

export function upsertMappingStmt(
  db: Db,
  userId: string,
  headerFingerprint: string,
  mapping: ImportMapping,
  nowIsoStr: string,
): BatchItem<'sqlite'> {
  return db
    .insert(personalImportMappings)
    .values({
      userId,
      headerFingerprint,
      mapping: JSON.stringify(mapping),
      updatedAt: nowIsoStr,
    })
    .onConflictDoUpdate({
      target: [personalImportMappings.userId, personalImportMappings.headerFingerprint],
      set: {
        mapping: sql`excluded.mapping`,
        updatedAt: sql`excluded.updated_at`,
      },
    }) as unknown as BatchItem<'sqlite'>;
}

export interface ImportNameUpsert {
  kind: 'wallet' | 'category' | 'to_wallet_default';
  nameKey: string;
  targetId: string;
}

export function upsertImportNamesStmts(
  db: Db,
  userId: string,
  rows: ImportNameUpsert[],
  nowIsoStr: string,
): BatchItem<'sqlite'>[] {
  if (rows.length === 0) return [];
  const deduped = new Map<string, ImportNameUpsert>();
  for (const r of rows) {
    deduped.set(`${r.kind}:${r.nameKey}`, r);
  }
  const values = Array.from(deduped.values()).map((r) => ({
    userId,
    kind: r.kind,
    nameKey: r.nameKey,
    targetId: r.targetId,
    updatedAt: nowIsoStr,
  }));

  return chunk(values, NAME_UPSERT_CHUNK).map(
    (part) =>
      db
        .insert(personalImportNames)
        .values(part)
        .onConflictDoUpdate({
          target: [
            personalImportNames.userId,
            personalImportNames.kind,
            personalImportNames.nameKey,
          ],
          set: {
            targetId: sql`excluded.target_id`,
            updatedAt: sql`excluded.updated_at`,
          },
        }) as unknown as BatchItem<'sqlite'>,
  );
}

export interface ImportAssetInsert {
  id: string;
  name: string;
  unit: string;
  groupName: string;
  decimals: number;
  sortOrder: number;
}

export function insertAssetsStmts(
  db: Db,
  userId: string,
  assets: ImportAssetInsert[],
  nowIsoStr: string,
): BatchItem<'sqlite'>[] {
  if (assets.length === 0) return [];
  const stmts: BatchItem<'sqlite'>[] = [];

  for (const part of chunk(assets, ASSET_INSERT_CHUNK)) {
    stmts.push(
      db.insert(personalAssets).values(
        part.map((a) => ({
          id: a.id,
          userId,
          name: a.name,
          unit: a.unit,
          groupName: a.groupName,
          decimals: a.decimals,
          icon: null,
          hidden: 0,
          sortOrder: a.sortOrder,
          createdAt: nowIsoStr,
          updatedAt: nowIsoStr,
        })),
      ) as unknown as BatchItem<'sqlite'>,
    );
  }

  for (const part of chunk(assets, ASSET_COUNT_INSERT_CHUNK)) {
    stmts.push(
      db
        .insert(personalAssetCounts)
        .values(
          part.map((a) => ({
            assetId: a.id,
            userId,
            entryCount: 0,
          })),
        )
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }

  return stmts;
}

export interface ImportPlannedItemInsert {
  id: string;
  userId: string;
  refKey: string;
  dueOn: string;
  draft: string;
  meta: string;
  createdOn: string;
}

export interface ImportItemLinkInsert {
  importId: string;
  itemId: string;
  refKey: string;
  userId: string;
}

export interface ImportCaptureFlagInsert {
  itemId: string;
  matchKind: DupCandidate['kind'];
  matchId: string;
  createdAt: string;
}

export function insertImportItemsStmts(
  db: Db,
  items: ImportPlannedItemInsert[],
  links: ImportItemLinkInsert[],
  flags: ImportCaptureFlagInsert[],
): BatchItem<'sqlite'>[] {
  const stmts: BatchItem<'sqlite'>[] = [];

  for (const part of chunk(items, PLANNED_INSERT_CHUNK)) {
    stmts.push(
      db
        .insert(personalPlannedItems)
        .values(
          part.map((it) => ({
            id: it.id,
            userId: it.userId,
            kind: 'capture',
            refKey: it.refKey,
            dueOn: it.dueOn,
            draft: it.draft,
            meta: it.meta,
            status: 'waiting' as const,
            createdOn: it.createdOn,
          })),
        )
        .onConflictDoNothing({
          target: [
            personalPlannedItems.userId,
            personalPlannedItems.kind,
            personalPlannedItems.refKey,
          ],
        }) as unknown as BatchItem<'sqlite'>,
    );
  }

  for (const part of chunk(links, IMPORT_ITEM_INSERT_CHUNK)) {
    stmts.push(
      db
        .insert(personalImportItems)
        .values(part)
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }

  for (const part of chunk(flags, FLAG_INSERT_CHUNK)) {
    stmts.push(
      db
        .insert(personalCaptureFlags)
        .values(part)
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }

  return stmts;
}

export async function loadImportItemCounts(
  db: Db,
  userId: string,
  importId: string,
): Promise<{ waiting: number; confirmed: number }> {
  const row = await db
    .select({
      waiting: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'waiting' then 1 else 0 end), 0)`,
      confirmed: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'confirmed' then 1 else 0 end), 0)`,
    })
    .from(personalImportItems)
    .innerJoin(
      personalPlannedItems,
      eq(personalPlannedItems.id, personalImportItems.itemId),
    )
    .where(
      and(
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    )
    .get();

  return {
    waiting: Number(row?.waiting ?? 0),
    confirmed: Number(row?.confirmed ?? 0),
  };
}

export function toImportView(
  row: typeof personalImports.$inferSelect,
  counts: { waiting: number; confirmed: number },
): ImportView {
  return {
    id: row.id,
    provider: row.provider,
    firstDate: row.firstDate,
    lastDate: row.lastDate,
    rowCount: row.rowCount,
    sentCount: row.sentCount,
    unreadableCount: row.unreadableCount,
    status: row.status,
    createdAt: row.createdAt,
    waiting: counts.waiting,
    confirmed: counts.confirmed,
  };
}
