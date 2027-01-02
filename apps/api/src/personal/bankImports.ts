import { Hono, type Context } from 'hono';
import { and, eq, gt, sql, getTableColumns, type Table } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings, Env } from '@cc/api-db/env';
import {
  personalImportItems,
  personalPlannedItems,
  personalBankChecked,
  personalWallets,
  personalBankLines,
  personalImportDetails,
  personalImports,
  personalCaptureAccounts,
  personalCaptureFlags,
  personalCategories,
  personalEntriesToUpdate,
  personalImportGroupPayments,
  personalImportReplaced,
  personalTags,
  personalTransactions,
  personalTransactionTags,
  trips,
} from '@cc/api-db/schema';
import { pictureImportFor } from '@cc/api-auth/me';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, sha256Hex } from '@cc/api-util/ids';
import { requestToday } from '@cc/api-util/today';
import { assertWritable } from '@cc/api-auth/actor';
import { merchantKey, checkedUpTo, settleGaps, walletForLine } from '@cc/api-domain';
import {
  vnDate,
  isCurrencyCode,
  CLIENT_DATE_HEADER,
  type CaptureDraft,
  type CaptureMeta,
  type EntryInput,
} from '@cc/core';
import {
  type BankSaveInput,
  type BankSaveResult,
  type BankCheckView,
  type CheckEntry,
  type CheckedUpToResponse,
  type BankCorrectInput,
  type BankDecision,
  type BankPaidBackInput,
  type ImportGroupPayment,
  type CheckedLine,
  cleanBankText,
  lineForServer,
  type BankDoubt,
  type BankLinesInput,
  type BankLineInput,
  type SavedDifference,
  type SavedGap,
} from '@cc/core-capture';
import { bankContext, compare, type BankContext } from './bankContext';
import { commitGuardedWrite, requireWriteVersion, writeConflict } from './writeGuards';
import { deleteTransactionStmts } from './entryDelete';
import { prepareEntryWrite, type EntryWriteOptions } from './entryWrite';
import { loadEntryFxMap } from './entryFx';
import { personalVersionExpr } from '@cc/api-db/personalSync';
import { groupPayments } from './bankChecks';
import { loadPersonItems } from '../me/balances';
import { createSettlement, checkSettlementBudget, type PaymentBatch } from '../me/settle';
import { insertPayment } from '../payments/routes';
import {
  IMPORT_USER_DAY_LIMIT,
  IMPORT_APP_DAY_LIMIT,
  IMPORT_APP_SCOPE,
  importUserScope,
  importAllowanceWindow,
  type ImportPlannedItemInsert,
  allowanceLeft,
  allowanceStmts,
  loadImportItemCounts,
  toImportView,
} from './importWrite';

type Row = typeof personalBankLines.$inferSelect;
type Summary<T> = T & { walletId?: string | null };
type Ctx = Context<AppBindings>;
const path = '/me/personal/imports/bank';
const invalid = (): never => {
  throw new ApiError('VALIDATION', 422, 'Invalid bank check');
};
const missing = (): never => {
  throw new ApiError('NOT_FOUND', 404);
};
const LIST_LIMIT = 1000;
const ref = /^bank:VCB:(\d{4}|-):[0-9a-f]{32}(?:#(?:[2-9]|[1-9][0-9]+))?$/;
const id = (s: unknown) => typeof s === 'string' && /^[\w:|.-]+$/.test(s);
const digits = (s: unknown) => typeof s === 'string' && /^\d{4}$/.test(s);
const amount = (n: number) => Number.isSafeInteger(n) && n > 0;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const direction = (s: unknown) => s === 'in' || s === 'out';
const doubts = new Set(['amount', 'direction', 'account', 'moment', 'overlap', 'partial']);
function moment(s: string) {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(s)) return false;
  const date = new Date(s + 'Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 19) === s;
}
function fields(value: unknown, keys: string) {
  const names = keys.split(' ');
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((k) => Object.hasOwn(value, k))
  );
}
function validLine(l: BankLineInput) {
  if (
    !fields(l, 'refKey kind last4 date time direction amount currency code words doubts') ||
    typeof l.refKey !== 'string' ||
    !ref.test(l.refKey) ||
    !['account', 'card'].includes(l.kind) ||
    !(l.last4 === null || digits(l.last4)) ||
    typeof l.date !== 'string' ||
    typeof l.time !== 'string' ||
    !moment(l.date + 'T' + l.time) ||
    !(l.direction === null || direction(l.direction)) ||
    !amount(l.amount) ||
    !isCurrencyCode(l.currency) ||
    !(l.code === null || (typeof l.code === 'string' && l.code.length <= 64)) ||
    typeof l.words !== 'string' ||
    l.words.length > 200 ||
    /\d{6}/.test(l.words) ||
    !Array.isArray(l.doubts) ||
    !l.doubts.every((d) => doubts.has(d))
  )
    return false;
  const clean = cleanBankText(l);
  return clean.words === l.words && clean.code === l.code;
}
function validate(input: BankLinesInput) {
  const keys = input && typeof input === 'object' && !Array.isArray(input) ? Object.keys(input) : [];
  const required = ['lines', 'gaps', 'unreadCards', 'unknownPictures', 'complete', 'last'];
  const allowed =
    keys.length >= required.length &&
    keys.every((k) => required.includes(k) || k === 'baseRevision') &&
    required.every((k) => Object.hasOwn(input, k));
  if (
    !allowed ||
    (input.baseRevision !== undefined &&
      (typeof input.baseRevision !== 'string' || !input.baseRevision || input.baseRevision.length > 64)) ||
    !Array.isArray(input.lines) ||
    !input.lines.length ||
    input.lines.length > 200 ||
    !input.lines.every(validLine) ||
    new Set(input.lines.map((l) => l.refKey)).size !== input.lines.length ||
    !Array.isArray(input.gaps) ||
    input.gaps.length > LIST_LIMIT ||
    !input.gaps.every(
      (g) =>
        fields(g, 'id last4 from to amount hint') &&
        id(g.id) &&
        !/\d{6}/.test(g.id) &&
        (g.last4 === null || digits(g.last4)) &&
        moment(g.from) &&
        moment(g.to) &&
        Number.isSafeInteger(g.amount) &&
        typeof g.hint === 'boolean',
    ) ||
    !count(input.unreadCards) ||
    !count(input.unknownPictures) ||
    typeof input.complete !== 'boolean' ||
    typeof input.last !== 'boolean'
  )
    invalid();
}

async function owner(c: Ctx) {
  const userId = (await getSessionUser(c))!.id;
  if (!pictureImportFor(c.env.PICTURE_IMPORT_USERS, userId).pictureImport) missing();
  return { db: getDb(c.env), userId, now: new Date() };
}

/** A decision about an inbox item goes on to the entry that item became. */
async function followItems(db: Db, userId: string, rows: Row[]) {
  const keys = (r: Row): string[] => [r.chosen, r.keepMine, ...JSON.parse(r.notSame)].filter((k) => k?.startsWith('item:'));
  const ids = [...new Set(rows.flatMap(keys))].map((key) => key.slice(5));
  if (!ids.length) return;
  const confirmed = await db.all<{ id: string; transactionId: string }>(sql`
    SELECT id, transaction_id AS transactionId FROM personal_planned_items
    WHERE user_id=${userId} AND status='confirmed' AND transaction_id IS NOT NULL
      AND id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`);
  const entries = new Map(confirmed.map((i) => ['item:' + i.id, 'transaction:' + i.transactionId]));
  const follow = (key: string) => entries.get(key) ?? key;
  for (const r of rows) {
    r.chosen = r.chosen && follow(r.chosen);
    r.keepMine = r.keepMine && follow(r.keepMine);
    r.notSame = JSON.stringify([...new Set((JSON.parse(r.notSame) as string[]).map(follow))]);
  }
}

async function load(db: Db, userId: string, importId: string, now: Date, readOnly = false) {
  const found = await db
    .select({
      entry: personalImports,
      detail: personalImportDetails,
      // Read before anything is compared, so a correction can tell that the entries changed since.
      version: sql<number>`coalesce(${personalVersionExpr(userId)}, 0)`,
      accounts: sql<string>`(SELECT json_group_array(json_object('source',source,'last4',last4,'walletId',wallet_id))
      FROM personal_capture_accounts WHERE user_id=${userId})`,
      latestEntryDate: sql<string | null>`(SELECT max(d) FROM (
        SELECT max(date) AS d FROM personal_transactions WHERE user_id=${userId}
        UNION ALL
        SELECT max(t.spent_on) AS d FROM transactions t
          JOIN participants p ON p.trip_id=t.trip_id AND p.user_id=${userId} AND p.status='active'
          JOIN trips tr ON tr.id=t.trip_id AND tr.delete_after IS NULL
          WHERE t.is_latest=1
      ))`,
    })
    .from(personalImports)
    .innerJoin(personalImportDetails, eq(personalImports.id, personalImportDetails.importId))
    .where(
      and(
        eq(personalImports.id, importId),
        eq(personalImports.userId, userId),
        eq(personalImportDetails.userId, userId),
        eq(personalImportDetails.bank, 'VCB'),
        eq(personalImports.status, 'done'),
      ),
    )
    .get();
  const { entry, detail, version, accounts: accountJson, latestEntryDate } = found ?? missing();
  const removed = !!detail.linesRemovedAt || detail.keepUntil <= now.toISOString();
  if (removed && !readOnly) missing();
  const rows = removed
    ? []
    : await db
        .select()
        .from(personalBankLines)
        .where(
          and(
            eq(personalBankLines.importId, importId),
            eq(personalBankLines.userId, userId),
            gt(personalBankLines.deleteAfter, now.toISOString()),
          ),
        )
        .orderBy(sql`rowid`)
        .all();
  await followItems(db, userId, rows);
  const accounts: { source: string; last4: string; walletId: string }[] = JSON.parse(accountJson);
  return {
    db,
    userId,
    importId,
    now,
    entry,
    detail,
    version,
    latestEntryDate,
    removed,
    rows,
    accounts,
    newLines: 0,
    /** An amount just confirmed, which its waiting item gets in the same batch as the check. */
    amountFor: null as { itemRefKey: string; amount: number } | null,
    counts: {
      read: 0,
      missing: 0,
      waiting: 0,
      unreadCards: 0,
      unknownPictures: 0,
      ...JSON.parse(detail.counts),
    } as Record<'read' | 'missing' | 'waiting' | 'unreadCards' | 'unknownPictures', number> & {
      /** Names the pictures sent so far. Answers and saved differences keep it, `updatedAt` changes with each. */
      pictures?: string;
    },
    gaps: JSON.parse(detail.gaps) as Summary<SavedGap>[],
    differences: JSON.parse(detail.differences) as Summary<SavedDifference>[],
  };
}
type Check = Awaited<ReturnType<typeof load>>;

const picturesRevision = ({ counts, detail }: Check) => counts.pictures ?? detail.createdAt;

async function merge(check: Check, input: BankLinesInput) {
  const { db, rows, now, userId, importId, detail } = check;
  const existing = new Map(rows.map((r) => [r.refKey, r]));
  const fresh = input.lines.filter((l) => !existing.has(l.refKey));
  if (rows.length + fresh.length > 1000) invalid();
  const allowance = await allowanceLeft(db, userId, now);
  if (fresh.length > Math.min(allowance.userLeft, allowance.appLeft)) {
    throw new ApiError('IMPORT_LIMIT', 429, 'Daily import limit reached', allowance);
  }
  const history = await db.all<Pick<Row, 'refKey' | 'chosen' | 'notSame' | 'keepMine' | 'overlapKeep' | 'confirmed'>>(sql`
    SELECT ref_key AS refKey, chosen, not_same AS notSame, keep_mine AS keepMine, overlap_keep AS overlapKeep,
      confirmed
    FROM personal_bank_lines WHERE user_id = ${userId} AND delete_after > ${now.toISOString()}
      AND ref_key IN (SELECT value FROM json_each(${JSON.stringify(fresh.map((l) => l.refKey))}))
    ORDER BY created_at, rowid`);
  const latest = new Map(history.map((r) => [r.refKey, r]));
  const added: BankLineInput[] = [];
  for (const raw of input.lines) {
    const l = lineForServer(raw, raw.refKey);
    const old = existing.get(l.refKey);
    const prior = old ?? latest.get(l.refKey);
    const confirmed: string[] = JSON.parse(old?.confirmed ?? '[]');
    // What was answered about a partly read line, here or in an earlier check.
    const answered: string[] = JSON.parse(prior?.confirmed ?? '[]');
    const removedPartial = answered.includes('partial_drop');
    // A partly read line that was removed comes back once it is read whole.
    const revived = removedPartial && !l.doubts.includes('partial');
    const overlapKeep = revived ? null : (prior?.overlapKeep ?? null);
    if (old && confirmed.includes('amount')) l.amount = old.amount;
    if (old && confirmed.includes('direction')) l.direction = old.direction;
    if (old && confirmed.includes('moment')) {
      l.date = old.date;
      l.time = old.time;
    }
    if (old && confirmed.includes('account')) {
      l.last4 = old.last4;
      l.code = cleanBankText(l).code;
    }
    l.doubts = l.doubts.filter((d) => !confirmed.includes(d) &&
      !(d === 'partial' && answered.includes('partial')) &&
      !(d === 'overlap' && prior?.overlapKeep != null && !removedPartial));
    const values = { ...l, doubts: JSON.stringify(l.doubts) };
    if (old) {
      Object.assign(old, values);
      if (revived) {
        old.overlapKeep = null;
        old.confirmed = JSON.stringify(confirmed.filter((c) => c !== 'partial_drop'));
        added.push(l);
      }
    } else {
      if (overlapKeep !== 0) added.push(l);
      rows.push({
        ...values,
        userId,
        importId,
        id: newId(),
        walletId: null,
        itemId: null,
        confirmed: JSON.stringify(answered.filter((c) => c === 'partial' || (c === 'partial_drop' && !revived))),
        overlapKeep,
        chosen: prior?.chosen ?? null,
        notSame: prior?.notSame ?? '[]',
        keepMine: prior?.keepMine ?? null,
        state: 'missing',
        matchKind: null,
        matchId: null,
        createdAt: now.toISOString(),
        deleteAfter: detail.keepUntil,
      });
    }
  }
  const emptyCheck =
    existing.size === 0 &&
    check.gaps.length === 0 &&
    check.counts.unreadCards === 0 &&
    check.counts.unknownPictures === 0;
  const mayReplace =
    input.complete &&
    (emptyCheck || input.baseRevision === picturesRevision(check));
  // The earlier parts of one long upload keep the revision, so that its last part still matches it.
  if (input.last || input.baseRevision !== picturesRevision(check)) check.counts.pictures = newId();
  check.gaps = settleGaps(check.gaps, input.gaps, added, mayReplace);
  check.counts.unreadCards = mayReplace
    ? input.unreadCards
    : Math.max(check.counts.unreadCards, input.unreadCards);
  check.counts.unknownPictures = mayReplace
    ? input.unknownPictures
    : Math.max(check.counts.unknownPictures, input.unknownPictures);
  detail.leftAt = null;
  check.newLines = fresh.length;
  return allowanceStmts(db, userId, fresh.length, now);
}

/** D1 limits one value to 2 MB, so long lists are bound in parts. */
function parts<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  let size = Infinity;
  for (const row of rows) {
    const bytes = new TextEncoder().encode(JSON.stringify(row)).length + 1;
    if (size + bytes > 900_000) {
      result.push([]);
      size = 0;
    }
    result.at(-1)!.push(row);
    size += bytes;
  }
  return result;
}

// Drizzle insert-select emits every table column, in declaration order.
function jsonRows(table: Table, rows: unknown[]) {
  const columns = Object.keys(getTableColumns(table)).map((key) => sql`value ->> ${key}`);
  return sql`SELECT ${sql.join(columns, sql`, `)} FROM json_each(${JSON.stringify(rows)}) WHERE true`;
}

function writeLines({ db, rows }: Check) {
  const columns = getTableColumns(personalBankLines);
  const set = Object.fromEntries(
    Object.entries(columns)
      .filter(([k]) => !['id', 'userId', 'importId', 'refKey', 'createdAt', 'deleteAfter'].includes(k))
      .map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]),
  );
  return parts(rows).map((part) =>
    db
      .insert(personalBankLines)
      .select(jsonRows(personalBankLines, part))
      .onConflictDoUpdate({ target: [personalBankLines.importId, personalBankLines.refKey], set }),
  );
}

function checkWrites(check: Check, lines: CheckedLine[], extra: BatchItem<'sqlite'>[] = [], guard = sql`1`): [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] {
  const { db, importId, rows, now, detail, counts, accounts } = check;
  const visible = rows.filter((r) => r.overlapKeep !== 0);
  const marks = progress(check, lines);
  const dates = visible.map((r) => r.date).sort();
  counts.read = visible.length;
  counts.missing = visible.filter((r) => r.state === 'missing').length;
  counts.waiting = visible.filter((r) => r.state === 'waiting').length;
  const withWallet = (s: Summary<SavedGap | SavedDifference>) => ({
    ...s,
    walletId: walletForLine(s, accounts) ?? s.walletId ?? null,
  });
  const firstDate = dates[0] ?? null;
  const lastDate = dates.at(-1) ?? null;
  // Recheck the version and allowance inside the same atomic batch. A lost
  // race must roll back all lines, links and counters, including on deletion.
  const updatedAt = new Date(Math.max(+now, Date.parse(detail.updatedAt) + 1)).toISOString();
  const revision = sql`CASE WHEN updated_at=${detail.updatedAt} AND lines_removed_at IS NULL AND (${guard})
    AND EXISTS (SELECT 1 FROM personal_imports WHERE id=${importId} AND status='done')
    THEN ${updatedAt} END`;
  const totals = JSON.stringify(counts);
  const guardedCounts = check.newLines
    ? sql`CASE WHEN NOT EXISTS (
    SELECT 1 FROM personal_capture_counters WHERE window=${importAllowanceWindow(now)}
    AND ((scope=${importUserScope(check.userId)} AND count>${IMPORT_USER_DAY_LIMIT})
      OR (scope=${IMPORT_APP_SCOPE} AND count>${IMPORT_APP_DAY_LIMIT}))
    ) THEN ${totals} END`
    : totals;
  Object.assign(check.entry, { firstDate, lastDate, rowCount: counts.read, unreadableCount: counts.unreadCards });
  // The delete comes first only so that the batch is never typed as empty.
  return [
    db
      .delete(personalBankChecked)
      .where(and(eq(personalBankChecked.importId, importId), eq(personalBankChecked.userId, check.userId))),
    ...writeLines(check),
    ...(marks.length
      ? [
          db.insert(personalBankChecked).select(
            jsonRows(
              personalBankChecked,
              marks.map(({ walletId, at }) => ({ userId: check.userId, importId, walletId, checkedUpTo: at })),
            ),
          ),
        ]
      : []),
    db
      .update(personalImports)
      .set({
        firstDate,
        lastDate,
        rowCount: counts.read,
        sentCount: check.entry.sentCount,
        unreadableCount: counts.unreadCards,
        updatedAt,
      })
      .where(eq(personalImports.id, importId)),
    ...extra,
    db
      .update(personalImportDetails)
      .set({
        periodFrom: firstDate,
        periodTo: lastDate,
        updatedAt: revision,
        leftAt: detail.leftAt,
        gaps: JSON.stringify(check.gaps.map(withWallet)),
        differences: JSON.stringify(check.differences.map(withWallet)),
        counts: guardedCounts,
      })
      .where(eq(personalImportDetails.importId, importId)),
  ];
}

async function store(check: Check, lines: CheckedLine[], extra: BatchItem<'sqlite'>[] = [], guard = sql`1`) {
  const { db, now } = check;
  await db.batch(checkWrites(check, lines, extra, guard))
    .catch(async (error) => {
      if (isDbError(error, 'NOT NULL constraint failed: personal_import_details.counts')) {
        throw new ApiError(
          'IMPORT_LIMIT',
          429,
          'Daily import limit reached',
          await allowanceLeft(db, check.userId, now),
        );
      }
      if (
        isDbError(error, 'NOT NULL constraint failed: personal_import_details.updated_at') ||
        isDbError(error, 'NOT NULL constraint failed: personal_planned_items.status') ||
        isDbError(error, 'UNIQUE constraint failed: personal_planned_items')
      )
        throw writeConflict();
      throw error;
    });
}

export function bankImportRoutes() {
  const app = new Hono<AppBindings>();
  app.post(path, requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const body = await c.req.json<{ kind: 'pictures' | 'video'; requestId: string }>().catch(invalid);
    if (!fields(body, 'kind requestId') || !['pictures', 'video'].includes(body.kind) || !id(body.requestId)) invalid();
    const rowsHash = 'bank:' + body.requestId;
    const importId = newId();
    const createdAt = now.toISOString();
    await db.batch([
      db
        .insert(personalImports)
        .values({
          id: importId,
          userId,
          provider: 'sheet',
          headerFingerprint: 'bank:VCB',
          rowsHash,
          rowCount: 0,
          status: 'done',
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing(),
      db.insert(personalImportDetails).select(sql`
        SELECT id,user_id,${body.kind},'VCB',NULL,NULL,'{}','[]','[]',created_at,updated_at,NULL,${new Date(+now + 90 * 86400000).toISOString()},NULL
        FROM personal_imports WHERE id=${importId} AND user_id=${userId}`),
    ]);
    const row =
      (await db
        .select()
        .from(personalImports)
        .where(
          and(
            eq(personalImports.userId, userId),
            eq(personalImports.rowsHash, rowsHash),
            eq(personalImports.headerFingerprint, 'bank:VCB'),
            eq(personalImports.status, 'done'),
          ),
        )
        .get()) ?? missing();
    const detail = await db
      .select()
      .from(personalImportDetails)
      .where(eq(personalImportDetails.importId, row.id))
      .get();
    return c.json(toImportView(row, await loadImportItemCounts(db, userId, row.id), detail));
  });

  app.put(path + '/:id/lines', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now);
    const input = await c.req.json<BankLinesInput>().catch(invalid);
    validate(input);
    const extra = await merge(check, input);
    const lines = await evaluate(check, input.last);
    await store(check, lines, extra);
    return input.last ? c.json(await view(check, lines)) : c.body(null, 204);
  });

  app.put(path + '/:id/differences', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now);
    const body = await c.req.json<{ differences: SavedDifference[] }>().catch(invalid);
    const reasonKinds = new Set(['gap', 'missing', 'wallet', 'unexplained']);
    const validDiff = (d: SavedDifference) => {
      if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
      const keys = Object.keys(d);
      const base = ['last4', 'at', 'amount', 'unexplained'];
      if (
        keys.length < base.length ||
        !base.every((k) => Object.hasOwn(d, k)) ||
        !keys.every((k) => base.includes(k) || k === 'reasons')
      )
        return false;
      if (!digits(d.last4) || !moment(d.at) || !Number.isSafeInteger(d.amount) || !Number.isSafeInteger(d.unexplained))
        return false;
      if (d.reasons !== undefined) {
        if (
          !Array.isArray(d.reasons) ||
          d.reasons.length > 4 ||
          !d.reasons.every((r) => fields(r, 'kind amount') && reasonKinds.has(r.kind) && Number.isSafeInteger(r.amount)) ||
          new Set(d.reasons.map((r) => r.kind)).size !== d.reasons.length
        )
          return false;
      }
      return true;
    };
    if (
      !fields(body, 'differences') ||
      !Array.isArray(body.differences) ||
      body.differences.length > LIST_LIMIT ||
      !body.differences.every(validDiff)
    )
      invalid();
    check.differences = body.differences;
    await store(check, await evaluate(check, false));
    return c.body(null, 204);
  });
  app.get(path + '/checked-up-to', requirePersonal, async (c) => {
    const { db, userId } = await owner(c);
    const marks = await db.all<{ walletId: string; at: string }>(sql`
      SELECT m.wallet_id AS walletId, max(m.checked_up_to) AS at FROM personal_bank_checked m
      JOIN personal_wallets w ON w.id=m.wallet_id AND w.user_id=m.user_id
      WHERE m.user_id=${userId} GROUP BY m.wallet_id`);
    return c.json<CheckedUpToResponse>({ marks });
  });
  app.get(path + '/:id', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now, true);
    return c.json(await view(check, await evaluate(check, true)));
  });
  app.post(path + '/:id/decide', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now);
    const extra = await decide(check, await c.req.json<BankDecision>().catch(invalid));
    const lines = await evaluate(check, true);
    await store(check, lines, extra);
    return c.json(await view(check, lines));
  });
  app.post(path + '/:id/save', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now);
    const body = await c.req.json<BankSaveInput>().catch(invalid);
    return c.json(await save(check, body));
  });
  app.post(path + '/:id/correct', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    const check = await load(db, userId, c.req.param('id')!, now);
    const body = await c.req.json<BankCorrectInput>().catch(invalid);
    const lines = await correct(check, body, c.get('deviceHash') ?? null);
    return c.json(await view(check, lines));
  });
  app.post(path + '/:id/paid-back', requirePersonal, async (c) => {
    const { userId, now } = await owner(c);
    // Count actual comparison, key and snapshot queries, including optional lookups.
    const binding = c.env.DB;
    let spent = 0;
    const db = getDb({ ...c.env, DB: {
      prepare(query: string) {
        spent++;
        return binding.prepare(query);
      },
      batch: binding.batch.bind(binding),
    } as D1Database });
    const check = await load(db, userId, c.req.param('id')!, now);
    const body = await c.req.json<BankPaidBackInput>().catch(invalid);
    const today = requestToday(c.req.header(CLIENT_DATE_HEADER), now);
    return c.json({ payments: await paidBack(check, body, today, c.get('deviceHash') ?? '', () => spent) });
  });
  app.post(path + '/:id/leave', requirePersonal, async (c) => {
    const { db, userId, now } = await owner(c);
    if (await c.req.text()) invalid();
    return c.json({ moved: await leaveCheck(db, userId, c.req.param('id')!, now) });
  });
  return app;
}

async function evaluate(check: Check, clues: boolean) {
  const rows = check.rows.filter((r) => r.overlapKeep !== 0);
  if (!rows.length) return [];
  await followItems(check.db, check.userId, rows);
  const context = await bankContext(check.db, check.userId, check.importId, check.now, rows, clues);
  if (check.amountFor) {
    const itemId = context.byRef.get(check.amountFor.itemRefKey)?.id;
    for (const c of context.candidates) {
      if (c.kind === 'item' && c.id === itemId) c.amount = check.amountFor.amount;
    }
  }
  return compare(rows, check.accounts, context, clues);
}

function progress(check: Check, lines: CheckedLine[]) {
  return checkedUpTo(
    lines.map((line) => ({ ...line, line, done: line.added && line.state === 'matched' })),
    check.gaps,
    check.counts.unreadCards,
  );
}

async function view(check: Check, lines: CheckedLine[]): Promise<BankCheckView> {
  const { db, userId, importId, now, detail, removed, counts } = check;
  const [items, allowance, marks, entries] = await Promise.all([
    loadImportItemCounts(db, userId, importId),
    allowanceLeft(db, userId, now),
    removed
      ? db
          .select({ walletId: personalBankChecked.walletId, at: personalBankChecked.checkedUpTo })
          .from(personalBankChecked)
          .where(and(eq(personalBankChecked.importId, importId), eq(personalBankChecked.userId, userId)))
          .all()
      : progress(check, lines),
    removed ? importEntries(db, userId, importId) : undefined,
  ]);
  if (!removed) {
    counts.missing = lines.filter((l) => l.state === 'missing').length;
    counts.waiting = lines.filter((l) => l.state === 'waiting').length;
  }
  return {
    import: toImportView(check.entry, items, { ...detail, counts: JSON.stringify(counts) }),
    lines,
    gaps: check.gaps.map(({ id, last4, from, to, amount, hint, accepted }) => ({
      id,
      last4,
      from,
      to,
      amount,
      hint,
      accepted,
    })),
    differences: check.differences.map(({ last4, at, amount, unexplained, reasons }) => ({
      last4,
      at,
      amount,
      unexplained,
      ...(reasons ? { reasons } : {}),
    })),
    unreadCards: counts.unreadCards,
    unknownPictures: counts.unknownPictures,
    checkedUpTo: marks,
    keptUntil: detail.keepUntil,
    removed,
    revision: picturesRevision(check),
    latestEntryDate: check.latestEntryDate,
    ...(entries ? { entries } : {}),
    allowance,
  };
}

/** The entries this import made that still exist, with their present values. */
function importEntries(db: Db, userId: string, importId: string) {
  return db.all<CheckEntry>(sql`
    SELECT t.id AS transactionId, t.date, t.time, t.amount, w.currency,
      CASE WHEN t.type IN ('income','transfer_in','sell') THEN 'in' ELSE 'out' END AS direction,
      coalesce(nullif(t.note,''), c.name) AS title
    FROM personal_import_items i
    JOIN personal_planned_items p ON p.id=i.item_id AND p.user_id=i.user_id AND p.status='confirmed'
    JOIN personal_transactions t ON t.id=p.transaction_id AND t.user_id=i.user_id
    JOIN personal_wallets w ON w.id=t.wallet_id AND w.user_id=t.user_id
    LEFT JOIN personal_categories c ON c.id=t.category_id AND c.user_id=t.user_id
    WHERE i.user_id=${userId} AND i.import_id=${importId}
    ORDER BY t.date DESC, t.time DESC, t.id`);
}

async function decide(check: Check, d: BankDecision): Promise<BatchItem<'sqlite'>[]> {
  const { db, userId, now } = check;
  if (!d || typeof d !== 'object') return invalid();
  if (d.action === 'accept_gap') {
    if (!fields(d, 'action gapId') || !id(d.gapId)) invalid();
    const gap = check.gaps.find((g) => g.id === d.gapId) ?? invalid();
    gap.accepted = true;
    return [];
  }
  if (d.action === 'wallet') {
    if (!fields(d, 'action last4 walletId') || !digits(d.last4) || !id(d.walletId)) invalid();
    const wallet = await db
      .select()
      .from(personalWallets)
      .where(and(eq(personalWallets.userId, userId), eq(personalWallets.id, d.walletId)))
      .get();
    if (!wallet) invalid();
    const account = {
      userId,
      source: 'picture:VCB',
      last4: d.last4,
      walletId: d.walletId,
      updatedAt: now.toISOString(),
    };
    check.accounts = check.accounts.filter((a) => a.source !== account.source || a.last4 !== d.last4);
    check.accounts.push(account);
    const a = personalCaptureAccounts;
    return [
      db
        .insert(a)
        .values(account)
        .onConflictDoUpdate({
          target: [a.userId, a.source, a.last4],
          set: { walletId: d.walletId, updatedAt: account.updatedAt },
        }),
    ];
  }
  const row = check.rows.find((r) => r.id === d.lineId && r.overlapKeep !== 0) ?? invalid();
  const open: BankDoubt[] = JSON.parse(row.doubts);
  switch (d.action) {
    case 'same':
    case 'not_same':
    case 'keep_mine': {
      if (
        !fields(d, 'action lineId matchKind matchId') ||
        !id(d.matchId) ||
        !['transaction', 'item', 'group_expense', 'group_payment'].includes(d.matchKind)
      )
        invalid();
      const key = d.matchKind + ':' + d.matchId;
      const rejected = new Set<string>(JSON.parse(row.notSame));
      if (d.action === 'not_same') {
        rejected.add(key);
        if (row.chosen === key) row.chosen = null;
        if (row.keepMine === key) row.keepMine = null;
      } else {
        rejected.delete(key);
        row.chosen = d.action === 'same' ? key : null;
        row.keepMine = d.action === 'keep_mine' ? key : null;
      }
      row.notSame = JSON.stringify([...rejected]);
      return [];
    }
    case 'amount': {
      if (!fields(d, 'action lineId amount') || !amount(d.amount)) invalid();
      row.amount = d.amount;
      check.amountFor = { itemRefKey: row.refKey, amount: d.amount };
      row.doubts = JSON.stringify(open.filter((field) => field !== 'amount'));
      row.confirmed = JSON.stringify([...new Set([...JSON.parse(row.confirmed), 'amount'])]);
      // Only the person's own waiting item: never one already confirmed or dismissed.
      const p = personalPlannedItems;
      return [
        db
          .update(p)
          .set({
            draft: sql`json_set(${p.draft}, '$.amount', CAST(${d.amount} AS INTEGER))`,
            meta: sql`json_set(${p.meta}, '$.needsAmount', json('false'))`,
          })
          .where(and(eq(p.userId, userId), eq(p.kind, 'capture'), eq(p.refKey, row.refKey), eq(p.status, 'waiting'))),
      ];
    }
    case 'direction':
      if (!fields(d, 'action lineId direction') || !direction(d.direction)) invalid();
      row.direction = d.direction;
      break;
    case 'account':
      if (!fields(d, 'action lineId last4') || !digits(d.last4)) invalid();
      row.last4 = d.last4;
      row.code = cleanBankText(row).code;
      break;
    case 'moment':
      if (
        !fields(d, 'action lineId date time') ||
        typeof d.date !== 'string' ||
        typeof d.time !== 'string' ||
        !moment(d.date + 'T' + d.time)
      )
        invalid();
      row.date = d.date;
      row.time = d.time;
      break;
    case 'overlap':
      if (!fields(d, 'action lineId keep') || typeof d.keep !== 'boolean' || !open.includes('overlap')) invalid();
      row.overlapKeep = Number(d.keep);
      break;
    case 'partial':
      if (!fields(d, 'action lineId keep') || typeof d.keep !== 'boolean' || !open.includes('partial')) invalid();
      // Which doubt was answered is said here, so that "keep" never answers the overlap one.
      if (!d.keep) row.overlapKeep = 0;
      row.confirmed = JSON.stringify([...new Set([...JSON.parse(row.confirmed), d.keep ? 'partial' : 'partial_drop'])]);
      break;
    default:
      return invalid();
  }
  row.doubts = JSON.stringify(open.filter((field) => field !== d.action));
  if (d.action !== 'overlap' && d.action !== 'partial') row.confirmed = JSON.stringify([...new Set([...JSON.parse(row.confirmed), d.action])]);
  return [];
}

type Choice = BankSaveInput['rows'][number];

async function save(check: Check, body: BankSaveInput): Promise<BankSaveResult> {
  if (
    !fields(body, 'rows') ||
    !Array.isArray(body.rows) ||
    !body.rows.length ||
    body.rows.length > 50 ||
    !body.rows.every(
      (r) =>
        fields(r, 'lineId walletId categoryId toUpdate') &&
        id(r.lineId) &&
        (r.walletId === null || id(r.walletId)) &&
        (r.categoryId === null || id(r.categoryId)) &&
        typeof r.toUpdate === 'boolean',
    ) ||
    new Set(body.rows.map((r) => r.lineId)).size !== body.rows.length
  )
    invalid();
  const { db, userId } = check;
  const bad = await db.get(sql`SELECT 1 FROM json_each(${JSON.stringify(body.rows)}) r
    WHERE (r.value->>'walletId' IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM personal_wallets WHERE user_id=${userId} AND id=r.value->>'walletId'))
    OR (r.value->>'categoryId' IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM personal_categories WHERE user_id=${userId} AND id=r.value->>'categoryId')) LIMIT 1`);
  if (bad) invalid();
  return enqueue(check, body.rows);
}

function planned(check: Check, line: CheckedLine, choice: Choice, itemId: string): ImportPlannedItemInsert {
  const merchant = line.kind === 'card' && line.direction === 'out' ? line.words || null : null;
  const needsAmount = line.doubts.includes('amount');
  const draft: CaptureDraft = {
    type: line.direction === 'in' ? 'income' : 'expense',
    amount: needsAmount ? null : line.amount,
    currency: line.currency,
    walletId: choice.walletId,
    categoryId: choice.categoryId,
    merchant,
    occurredAt: line.date + 'T' + line.time + '+07:00',
    time: line.time.slice(0, 5),
    note: null,
    tags: [],
  };
  const meta: CaptureMeta = {
    source: 'picture:VCB',
    templateId: null,
    trusted: false,
    explicitFields: true,
    notPayment: false,
    balance: null,
    accountLast4: line.last4,
    importId: check.importId,
    bankWords: line.words,
    needsAmount,
    clue: null,
    merchantKey: merchant ? merchantKey(merchant) || null : null,
    ...(choice.toUpdate ? { toUpdate: true } : {}),
  };
  return {
    id: itemId,
    userId: check.userId,
    refKey: line.refKey,
    dueOn: line.date,
    draft: JSON.stringify(draft),
    meta: JSON.stringify(meta),
    createdOn: vnDate(check.now),
  };
}

function inboxWrites(check: Check, items: ImportPlannedItemInsert[], reused: string[]) {
  const { db, userId, importId } = check;
  const links = items.map((i) => ({ importId, userId, itemId: i.id, refKey: i.refKey }));
  const extra: BatchItem<'sqlite'>[] = [];
  if (reused.length) {
    extra.push(
      db
        .delete(personalImportItems)
        .where(
          and(
            eq(personalImportItems.userId, userId),
            sql`item_id IN (SELECT value FROM json_each(${JSON.stringify(reused)}))`,
          ),
        ),
    );
  }
  if (items.length) {
    const p = personalPlannedItems;
    const values = items.map((i) => ({
      ...i,
      kind: 'capture',
      status: 'waiting',
      ruleId: null,
      transactionId: null,
      resolvedAt: null,
    }));
    extra.push(
      ...parts(values).map((part) => db
        .insert(p)
        .select(jsonRows(p, part))
        .onConflictDoUpdate({
          target: p.id,
          set: {
            draft: sql`excluded.draft`,
            meta: sql`excluded.meta`,
            // Restored or confirmed since it was read: give null, so the whole save fails.
            status: sql`CASE WHEN ${p.status}<>'waiting' AND NOT EXISTS (SELECT 1 FROM personal_transactions t
              WHERE t.user_id=${p.userId} AND t.id=${p.transactionId}) THEN 'waiting' END`,
            transactionId: null,
            dueOn: sql`excluded.due_on`,
            createdOn: sql`excluded.created_on`,
            resolvedAt: null,
          },
        })),
      ...parts(links).map((part) => db.insert(personalImportItems).select(jsonRows(personalImportItems, part))),
    );
  }
  return extra;
}

function shouldLeave(line: CheckedLine, row: Row, ctx: BankContext) {
  // The person already had this payment and dismissed it or deleted its entry: leaving doesn't bring it back.
  if (ctx.byRef.has(row.refKey) || ctx.settled.has(row.refKey)) return false;
  if (line.state === 'missing') return true;
  return (
    line.doubts.length === 1 &&
    line.doubts[0] === 'amount' &&
    !line.match &&
    !line.options.length &&
    !row.chosen &&
    !ctx.refs.has(row.refKey)
  );
}

async function enqueue(check: Check, choices?: Choice[]): Promise<BankSaveResult> {
  const { db, userId, importId, now } = check;
  const rows = check.rows.filter((r) => r.overlapKeep !== 0);
  const leaving = choices === undefined;
  if (!rows.length && !leaving) invalid();
  if (leaving) check.detail.leftAt = now.toISOString();
  if (!rows.length) {
    await store(check, []);
    return { rows: [] };
  }
  const ctx = await bankContext(db, userId, importId, now, rows, false);
  const lines = compare(rows, check.accounts, ctx, false);
  const selected =
    choices ??
    lines.flatMap((l, i) =>
      shouldLeave(l, rows[i]!, ctx)
        ? [{ lineId: l.id, walletId: l.walletId, categoryId: l.usual?.categoryId ?? null, toUpdate: false }]
        : [],
    );
  const index = new Map(lines.map((l, i) => [l.id, i]));
  const items: ImportPlannedItemInsert[] = [];
  const reused: string[] = [];
  const result: BankSaveResult = { rows: [] };
  for (const choice of selected) {
    const { lineId } = choice;
    const i = index.get(lineId) ?? invalid();
    const line = lines[i]!;
    const row = rows[i]!;
    if (!leaving && line.doubts.length) invalid();
    const old = ctx.byRef.get(row.refKey);
    if (old && (old.status === 'waiting' || (old.status === 'confirmed' && old.transactionId))) {
      result.rows.push({ lineId, itemId: old.id, state: old.status === 'waiting' ? 'waiting' : 'done' });
      continue;
    }
    // A record turned up since the person looked: show it instead of adding the payment again.
    if (!leaving && (line.match || line.options.length || ctx.settled.has(row.refKey))) throw writeConflict();
    const itemId = old?.id ?? newId();
    if (old) reused.push(itemId);
    items.push(planned(check, line, choice, itemId));
    if (old?.importId !== importId) check.entry.sentCount++;
    row.itemId = itemId;
    row.chosen = row.keepMine = null;
    row.matchKind = 'item';
    row.matchId = itemId;
    row.state = line.state = 'waiting';
    result.rows.push({ lineId, itemId, state: 'added' });
  }
  // A payment in another check may have won since comparison.
  const free = sql`NOT EXISTS (
    SELECT 1 FROM personal_import_group_payments g JOIN transactions h
      ON h.root_id=g.payment_id AND h.is_latest=1 AND h.status='confirmed'
    WHERE g.user_id=${userId} AND g.ref_key IN (SELECT value FROM json_each(${JSON.stringify(items.map(i => i.refKey))})))`;
  await store(check, lines, inboxWrites(check, items, reused), free);
  return result;
}

export async function leaveCheck(db: Db, userId: string, importId: string, now: Date): Promise<number> {
  const check = await load(db, userId, importId, now);
  if (check.detail.leftAt) return 0;
  const result = await enqueue(check);
  return result.rows.filter((r) => r.state === 'added').length;
}

export async function finishLeftChecks(env: Env, now: Date) {
  // Group rows need extra queries for people with trips. Stop before starting
  // any statement over budget. D1 prepares the whole write batch before sending it.
  let remaining = 40;
  const exhausted = new Error('Hourly bank query budget reached');
  const db = getDb({
    ...env,
    DB: {
      prepare(query: string) {
        if (remaining-- <= 0) throw exhausted;
        return env.DB.prepare(query);
      },
      batch: env.DB.batch.bind(env.DB),
    } as D1Database,
  });
  const enabled = (env.PICTURE_IMPORT_USERS ?? '').split(',').map((user) => user.trim());
  const due = await db.all<{ userId: string; importId: string }>(sql`
    SELECT d.user_id AS userId,d.import_id AS importId FROM personal_import_details d
    JOIN user_personal_settings s ON s.user_id=d.user_id AND s.enabled=1
    JOIN personal_imports i ON i.id=d.import_id AND i.user_id=d.user_id AND i.status='done'
    WHERE (${enabled.includes('*') ? 1 : 0} OR d.user_id IN (SELECT value FROM json_each(${JSON.stringify(enabled)})))
      AND d.left_at IS NULL AND d.lines_removed_at IS NULL AND d.bank='VCB'
      AND d.updated_at<=${new Date(+now - 3600000).toISOString()} AND d.keep_until>${now.toISOString()}
      AND EXISTS (SELECT 1 FROM personal_bank_lines l WHERE l.import_id=d.import_id AND l.delete_after>${now.toISOString()})
    ORDER BY d.updated_at,d.import_id LIMIT 3`);
  const errors: unknown[] = [];
  for (const { userId, importId } of due) {
    try {
      await leaveCheck(db, userId, importId, now);
    } catch (error) {
      if (error === exhausted || isDbError(error, exhausted.message)) break;
      errors.push(error); // the other checks still get their turn
    }
  }
  if (errors.length) throw new AggregateError(errors, 'Leaving bank checks failed');
}

/** "Use the bank's date or wallet": the entry is written again with only that changed. Undo puts it back. */
async function correct(check: Check, body: BankCorrectInput, device: string | null) {
  if (!fields(body, 'lineId use') || !id(body.lineId) || !['date', 'wallet'].includes(body.use)) invalid();
  const { db, userId, importId } = check;
  const row = check.rows.find((r) => r.id === body.lineId && r.overlapKeep !== 0) ?? invalid();
  const rows = check.rows.filter((r) => r.overlapKeep !== 0);
  // Read once: the rewritten entry is put into this context afterwards, to stay within the query budget.
  const ctx = await bankContext(db, userId, importId, check.now, rows, true);
  const line = compare(rows, check.accounts, ctx, true).find((l) => l.id === row.id)!;
  const { match } = line;
  if (
    line.state !== 'different_' + body.use ||
    match?.kind !== 'transaction' ||
    !match.editable ||
    (body.use === 'wallet' && !line.walletId)
  )
    invalid();
  const txId = match!.id;
  const t = personalTransactions;
  const [found, fx] = await Promise.all([
    db
      .select({
        tx: getTableColumns(t),
        links: sql<string>`(SELECT json_group_array(p.id) FROM personal_planned_items p
          WHERE p.user_id=${userId} AND p.transaction_id=${txId} AND p.status='confirmed')`,
        tags: sql<string>`(SELECT json_group_array(name) FROM (SELECT g.name FROM ${personalTransactionTags} x
          JOIN ${personalTags} g ON g.id=x.tag_id WHERE x.transaction_id=${txId} ORDER BY x.rowid))`,
        // The line's own item, if it has one, with its record while that still exists.
        old: sql<string | null>`(SELECT json_object('id', p.id, 'status', p.status, 'transactionId', x.id,
          'importId', (SELECT i.import_id FROM personal_import_items i WHERE i.user_id=p.user_id AND i.item_id=p.id LIMIT 1))
          FROM personal_planned_items p
          LEFT JOIN personal_transactions x ON x.user_id=p.user_id AND x.id=p.transaction_id
          WHERE p.user_id=${userId} AND p.ref_key=${row.refKey})`,
        toUpdate: sql<string | null>`(SELECT created_at FROM personal_entries_to_update
          WHERE user_id=${userId} AND transaction_id=${txId})`,
        walletName: sql<string | null>`(SELECT name FROM personal_wallets
          WHERE user_id=${userId} AND id=${line.walletId})`,
      })
      .from(t)
      .where(and(eq(t.id, txId), eq(t.userId, userId)))
      .get(),
    loadEntryFxMap(db, [txId]),
  ]);
  const { tx, tags, toUpdate, walletName } = found ?? missing();
  const old: { id: string; status: string; transactionId: string | null; importId: string | null } | null =
    found!.old ? JSON.parse(found!.old) : null;
  const entryFx = fx.get(txId);
  const entry = {
    type: tx.type as 'expense' | 'income',
    walletId: tx.walletId,
    amount: tx.amount,
    categoryId: tx.categoryId!,
    date: tx.date,
    time: tx.time,
    note: tx.note,
    tags: JSON.parse(tags) as string[],
    excludeFromReports: Boolean(tx.excludeFromReports),
    ...(entryFx ? { fx: entryFx } : {}),
  };
  const now = check.now.toISOString();
  const source = tx.source as EntryWriteOptions['source'];
  const links = JSON.parse(found!.links) as string[];
  const snapshot = JSON.stringify({ entry, source, externalRef: tx.externalRef, toUpdate, links });
  const changed: EntryInput = {
    ...entry,
    ...(body.use === 'date' ? { date: line.date, time: line.time.slice(0, 5) } : { walletId: line.walletId! }),
  };
  const { stmts } = await deleteTransactionStmts(db, userId, txId, { now, activity: false });
  const prepared = await prepareEntryWrite(db, userId, changed, {
    source,
    externalRef: tx.externalRef,
    now,
    activity: { origin: 'inbox', device },
  });
  const entryId = prepared.entries[0]!.id;

  // One item per reference: take over a dismissed one, and never move one that still has its record.
  const reuse = !!old && old.status !== 'waiting' && !old.transactionId;
  const itemId = reuse ? old!.id : newId();
  const refKey = old && !reuse ? row.refKey + '|' + itemId : row.refKey;
  const item = planned(check, line, { lineId: row.id, walletId: null, categoryId: null, toUpdate: false }, itemId);
  const meta: CaptureMeta = JSON.parse(item.meta!);
  delete meta.bankWords;
  const values = {
    ...item,
    refKey,
    kind: 'capture' as const,
    status: 'confirmed' as const,
    draft: JSON.stringify({ ...JSON.parse(item.draft!), walletId: changed.walletId, merchant: null }),
    meta: JSON.stringify({ ...meta, merchantKey: null }),
    transactionId: entryId,
    resolvedAt: now,
  };
  // What reading again would give.
  const candidate = ctx.candidates.find((c) => c.kind === 'transaction' && c.id === txId)!;
  candidate.id = entryId;
  ctx.corrected.add(entryId);
  if (body.use === 'date') {
    candidate.at = line.date + 'T' + changed.time + ':00+07:00';
    candidate.hasTime = true;
  } else {
    candidate.walletId = changed.walletId;
    candidate.walletName = walletName;
  }
  if (refKey === row.refKey) {
    const saved = { id: itemId, refKey, status: 'confirmed', draft: values.draft, transactionId: entryId, importId };
    ctx.byRef.set(refKey, { ...saved, walletName });
    ctx.refs.set(refKey, { origin: 'inbox', key: 'transaction:' + entryId });
  }
  check.entry.sentCount++;
  const lines = compare(rows, check.accounts, ctx, true);
  await commitGuardedWrite(db, userId, (v) => [
    requireWriteVersion(db, userId, check.version),
    ...stmts,
    ...prepared.items(v),
    ...(links.length ? [db.update(personalPlannedItems).set({ transactionId: entryId }).where(
      and(eq(personalPlannedItems.userId, userId), sql`id IN (SELECT value FROM json_each(${found!.links}))`),
    )] : []),
    db.insert(personalPlannedItems).values(values).onConflictDoUpdate({ target: personalPlannedItems.id, set: values }),
    reuse && old.importId
      ? db
          .update(personalImportItems)
          .set({ importId, refKey })
          .where(
            and(
              eq(personalImportItems.userId, userId),
              eq(personalImportItems.itemId, itemId),
              eq(personalImportItems.importId, old.importId),
            ),
          )
      : db.insert(personalImportItems).values({ importId, userId, itemId, refKey }),
    db.insert(personalImportReplaced).values({ importId, itemId, userId, snapshot, createdAt: now }),
    ...(toUpdate
      ? [db.insert(personalEntriesToUpdate).values({ userId, transactionId: entryId, createdAt: toUpdate })]
      : []),
    ...checkWrites(check, lines),
  ]).catch((error) => {
    if (isDbError(error, 'UNIQUE constraint failed: personal_planned_items') ||
        isDbError(error, 'NOT NULL constraint failed: personal_import_details.updated_at')) throw writeConflict();
    throw error;
  });

  return lines;
}

/** The payments already made with this key: the same line tapped twice. */
async function madeWith(db: Db, userId: string, key: string) {
  return db.all<{ paymentId: string; tripId: string; personName: string; amount: number }>(sql`
    SELECT t.id AS paymentId, t.trip_id AS tripId, p.name AS personName, t.amount
    FROM transactions t JOIN participants p ON p.id=t.payer_id
    WHERE t.id IN (
      SELECT payment_id FROM payment_keys WHERE key=${key}
      UNION SELECT x.id FROM settlement_keys k JOIN transactions x
        ON x.trip_id IN (SELECT trip_id FROM participants WHERE user_id=${userId})
        AND x.type='payment' AND json_extract(x.meta_json,'$.settlementId')=k.settlement_id
      WHERE k.key=${key}) AND t.id=t.root_id AND t.type='payment'
      AND EXISTS (SELECT 1 FROM participants receiver WHERE receiver.id=t.to_id
        AND receiver.trip_id=t.trip_id AND receiver.user_id=${userId})`);
}

/** Money in that a friend paid back: recorded in the groups, never as income. */
async function paidBack(
  check: Check,
  body: BankPaidBackInput,
  today: string,
  device: string,
  spent: () => number,
): Promise<ImportGroupPayment[]> {
  if (
    !fields(body, 'lineId personKey tripId') ||
    !id(body.lineId) ||
    !id(body.personKey) ||
    !/^[up]:./.test(body.personKey) ||
    !(body.tripId === null || id(body.tripId))
  )
    invalid();
  const { db, userId, importId } = check;
  const row = check.rows.find((r) => r.id === body.lineId && r.overlapKeep !== 0) ?? invalid();
  // A retry sees the same ordered set until another payment is taken back.
  const reversed = await db.all<{ id: string }>(sql`
    SELECT g.payment_id AS id FROM personal_import_group_payments g
    WHERE g.user_id=${userId} AND g.ref_key=${row.refKey}
      AND NOT EXISTS (SELECT 1 FROM transactions h WHERE h.root_id=g.payment_id
        AND h.is_latest=1 AND h.status='confirmed')
    ORDER BY g.payment_id`);
  // ':' cannot occur in keys supplied through the public payment and settlement routes.
  const key = 'bank:' + await sha256Hex([importId, row.refKey, ...reversed.map((r) => r.id)].join(':'));
  const made = await madeWith(db, userId, key);
  let ids = made.map(m => m.paymentId);
  if (!ids.length) {
    if (row.direction !== 'in' || row.currency !== 'VND' || JSON.parse(row.doubts).length || row.date > today)
      invalid();
    const lines = await evaluate(check, false);
    const generation = JSON.stringify(reversed.map(r => r.id));
    try {
      ids = await record(check, body, lines, key, generation, device, spent);
    } catch (error) {
      if (isDbError(error, 'NOT NULL constraint failed: personal_import_details.updated_at') ||
          isDbError(error, 'UNIQUE constraint failed: personal_import_group_payments') ||
          isDbError(error, 'UNIQUE constraint failed: payment_keys.key')) throw writeConflict();
      throw error;
    }
    if (!ids.length) throw writeConflict();
  }
  return (await groupPayments(db, userId, importId)).filter(g => ids.includes(g.paymentId));
}

async function record(check: Check, body: BankPaidBackInput, lines: CheckedLine[], key: string,
  generation: string, device: string, spent: () => number) {
  const line = lines.find(l => l.id === body.lineId)!;
  const { db, userId, rows } = check;
  const row = rows.find((r) => r.id === line.id)!;
  const own = await db.get<{ id: string; status: string; transactionId: string | null }>(sql`
    SELECT p.id, p.status, x.id AS transactionId FROM personal_planned_items p
    LEFT JOIN personal_transactions x ON x.user_id=p.user_id AND x.id=p.transaction_id
    WHERE p.user_id=${userId} AND p.ref_key=${row.refKey}`);
  const waiting = own?.status === 'waiting' ? own.id : null;
  const free = line.state === 'missing' && !line.match && !line.options.length;
  const onlyOwn = !!waiting && line.match?.kind === 'item' && line.match.id === waiting;
  if (own?.transactionId || !(free || onlyOwn)) throw writeConflict();

  // Bank comparison already spent part of the 50-query budget. Warm at most
  // two snapshots, and leave room for the write only when at most one was cold.
  const person = (await loadPersonItems(db, userId, body.personKey, 2)) ?? missing();
  if (person.rebuilt > 1) throw new ApiError('TRY_AGAIN', 409, 'Still adding things up. Try again.');
  const handled = (): never => {
    throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
  };
  const writable = (tripId: string) => assertWritable(person.trips.get(tripId) as typeof trips.$inferSelect);
  let made: string[] = [];
  const paymentBatch: PaymentBatch = async (ids, writeCost) => {
    made = ids;
    row.state = line.state = 'matched';
    row.matchKind = ids.length === 1 ? 'group_payment' : null;
    row.matchId = ids.length === 1 ? ids[0]! : null;
    row.itemId = null;
    // Run before bumping versions. Reject a disappeared trip or an inbox item
    // created between comparison (or deletion) and the payment.
    const versions = [...person.trips].filter(([id]) => body.tripId === null || id === body.tripId)
      .map(([id, trip]) => ({ id, version: trip.version }));
    const valid = sql`NOT EXISTS (
      SELECT 1 FROM json_each(${JSON.stringify(versions)}) v
      LEFT JOIN trips t ON t.id=v.value->>'id' AND t.version=v.value->>'version'
      WHERE t.id IS NULL)
      AND NOT EXISTS (SELECT 1 FROM personal_planned_items WHERE user_id=${userId} AND ref_key=${row.refKey})`;
    // Read the actual payer and amount from each payment just inserted.
    // The first part alone claims this reference across both routes and all checks.
    const links = db.insert(personalImportGroupPayments).select(sql`
      SELECT ${check.importId}, ${userId}, t.id, t.trip_id, p.name, t.amount, ${check.now.toISOString()},
        ${row.refKey}, CASE WHEN j.key=0 THEN ${generation} END
      FROM json_each(${JSON.stringify(ids)}) j JOIN transactions t ON t.id=j.value
      JOIN participants p ON p.id=t.payer_id`);
    const writes = checkWrites(check, lines, [links], valid);
    // Three deletes and the confirmation check, then one response query.
    const drop = !!own; // waiting, dismissed, or confirmed with its entry deleted since
    const cost = spent() + writeCost + writes.length + (drop ? 4 : 0) + 1;
    checkSettlementBudget(cost, person.rebuilt);
    if (drop) await dropInboxItem(check, own.id, own.status === 'confirmed');
    return writes;
  };
  if (body.tripId !== null) {
    const suggestions = person.snapshots.get(body.tripId)?.suggestions ?? [];
    const item =
      person.items.find(
        (i) =>
          i.tripId === body.tripId &&
          suggestions
            .filter((s) => s.fromId === i.otherPid && s.toId === i.ownerPid)
            .reduce((sum, s) => sum + s.amount, 0) >= row.amount,
      ) ?? handled();
    writable(item.tripId);
    await insertPayment(db, {
      tripId: item.tripId,
      fromId: item.personPid,
      toId: item.ownerPid,
      amount: row.amount,
      status: 'confirmed',
      createdByParticipantId: item.ownerPid,
      actorParticipantId: item.ownerPid,
      actorUserId: userId,
      actorDevice: device,
      idempotencyKey: key,
      paymentBatch,
      spentOn: row.date,
    });
  } else {
    // Only when everything open runs toward the caller: a part the other way couldn't be undone.
    const total = person.items.reduce((sum, i) => sum + i.amount, 0);
    if (!person.items.length || person.items.some((i) => i.amount < 0) || total !== row.amount) handled();
    for (const item of person.items) writable(item.tripId);
    await createSettlement(db, {
      ownerUserId: userId,
      key: person.key,
      paid: row.amount,
      direction: 'toOwner',
      recordedBy: 'owner',
      device,
      idempotencyKey: key,
      person,
      paymentBatch,
      spentOn: row.date,
    });
  }
  return made;
}

/** Deletes the line's inbox item if waiting, dismissed or without its entry, which leaves its reference free. */
async function dropInboxItem({ db, userId }: Check, itemId: string, entryDeleted: boolean) {
  const p = personalPlannedItems;
  const removable = and(eq(p.id, itemId), eq(p.userId, userId), sql`(${p.status} IN ('waiting','dismissed')
    OR ${entryDeleted ? 1 : 0} AND NOT EXISTS (SELECT 1 FROM personal_transactions t WHERE t.id=personal_planned_items.transaction_id
      AND t.user_id=personal_planned_items.user_id))`);
  const still = db.select({ id: p.id }).from(p).where(removable);
  const flags = personalCaptureFlags;
  await db.batch([
    db.delete(flags).where(
      sql`(${flags.itemId} IN ${still}) OR (${flags.matchKind}='item' AND ${flags.matchId} IN ${still})`,
    ),
    db
      .delete(personalImportItems)
      .where(and(eq(personalImportItems.userId, userId), sql`${personalImportItems.itemId} IN ${still}`)),
    db.delete(p).where(removable),
  ]);
  // Confirmed meanwhile: the money already counts once, so no payment.
  if (await db.select({ id: p.id }).from(p).where(eq(p.id, itemId)).get()) throw writeConflict();
}
