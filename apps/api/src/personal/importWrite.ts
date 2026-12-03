import { and, eq, inArray, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { personalCaptureCounters } from '@cc/api-db/schema';
import { sha256Hex } from '@cc/api-util/ids';
import { importRefSeed, type ImportRow } from '@cc/core';

export const IMPORT_USER_DAY_LIMIT = 2500;
export const IMPORT_APP_DAY_LIMIT = 6000;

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
