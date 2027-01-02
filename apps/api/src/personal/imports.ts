import { Hono } from 'hono';
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalCaptureAccounts,
  personalCaptureSeen,
  personalCategories,
  personalImportItems,
  personalImportMappings,
  personalImportNames,
  personalImports,
  personalMerchantMemory,
  personalPlannedItems,
  personalTransactionFx,
  personalTransactions,
  personalWalletOptions,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  MAX_ASSET_DECIMALS,
  isCurrencyCode,
  timeBucket,
  vnDate,
  type CaptureDraft,
  type CaptureMeta,
  type CurrencyCode,
  type DupCandidate,
  type GroupRow,
  type ImportRow,
  type ImportRowType,
  type WalletKind,
  addDaysUtc,
} from '@cc/core';
import {
  foldVi,
  nameKey,
  type ImportAnswers,
  type ImportAssetCreate,
  type ImportAssignInput,
  type ImportAssignResult,
  type ImportCategoryCreate,
  type ImportCheckInput,
  type ImportCheckResult,
  type ImportCheckRowResult,
  type ImportCreateInput,
  type ImportMapping,
  type ImportRowsResult,
  type ImportWalletCreate,
} from '@cc/core-capture';
import { guessFromMemory, isLikelyDuplicate, merchantKey, type ImportRowsInput, type MemoryRow } from '@cc/api-domain';
import { personalBatchActivityStmt } from '@cc/api-db/personalActivity';
import { buildBatchSnapshot, type BatchPreviewItem } from './activityLog';
import { loadGroupRows } from './groupShares';
import {
  allowanceLeft,
  allowanceStmts,
  chunk,
  computeImportRefKey,
  insertAssetsStmts,
  insertCategoriesStmts,
  insertImportItemsStmts,
  insertWalletsStmts,
  loadImportItemCounts,
  parseImportQuantity,
  toImportView,
  upsertImportNamesStmts,
  upsertMappingStmt,
  type ImportAssetInsert,
  type ImportCaptureFlagInsert,
  type ImportCategoryInsert,
  type ImportItemLinkInsert,
  type ImportNameUpsert,
  type ImportPlannedItemInsert,
  type ImportWalletInsert,
} from './importWrite';
import { getImportDetail, listUserImports, undoImportStep } from './importUndo';
import { name1to40, parseJson } from './validate';

const MAX_CHECK_ROWS = 200;
const MAX_SEND_ROWS = 50;
const IN_CHUNK_SIZE = 85;
const VALID_ROW_TYPES = new Set<ImportRowType>(['expense', 'income', 'transfer', 'buy', 'sell']);

function normaliseTimeSec(time: string | null): string | null {
  if (!time) return null;
  const trimmed = time.trim();
  if (!trimmed) return null;
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
}

function validateImportRowArray(rawRows: unknown, maxRows: number): ImportRow[] {
  if (!Array.isArray(rawRows)) {
    throw new ApiError('VALIDATION', 422, 'rows must be an array');
  }
  if (rawRows.length > maxRows) {
    throw new ApiError('TOO_LARGE', 413, `At most ${maxRows} rows per request`);
  }

  for (const r of rawRows) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      throw new ApiError('VALIDATION', 422, 'Each row must be an object');
    }
    const row = r as Record<string, unknown>;
    if (
      typeof row.line !== 'number' ||
      typeof row.date !== 'string' ||
      typeof row.type !== 'string' ||
      !VALID_ROW_TYPES.has(row.type as ImportRowType) ||
      typeof row.amount !== 'number' ||
      typeof row.currency !== 'string'
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid row fields');
    }
  }

  return rawRows as ImportRow[];
}

function validateCheckInput(raw: unknown): ImportCheckInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request body');
  }
  const body = raw as Record<string, unknown>;
  if (body.provider !== 'gemini' && body.provider !== 'sheet') {
    throw new ApiError('VALIDATION', 422, 'provider must be gemini or sheet');
  }
  if (typeof body.headerFingerprint !== 'string') {
    throw new ApiError('VALIDATION', 422, 'headerFingerprint must be a string');
  }
  const rows = validateImportRowArray(body.rows, MAX_CHECK_ROWS);

  return {
    provider: body.provider,
    headerFingerprint: body.headerFingerprint,
    rows,
  };
}

function validateCreateInput(raw: unknown): ImportCreateInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request body');
  }
  const body = raw as Record<string, unknown>;
  if (body.provider !== 'gemini' && body.provider !== 'sheet') {
    throw new ApiError('VALIDATION', 422, 'provider must be gemini or sheet');
  }
  if (typeof body.headerFingerprint !== 'string') {
    throw new ApiError('VALIDATION', 422, 'headerFingerprint must be a string');
  }
  if (typeof body.rowsHash !== 'string' || body.rowsHash.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, 'rowsHash must be a non-empty string');
  }
  if (typeof body.rowCount !== 'number' || !Number.isInteger(body.rowCount) || body.rowCount < 0) {
    throw new ApiError('VALIDATION', 422, 'rowCount must be a non-negative integer');
  }
  if (
    typeof body.unreadableCount !== 'number' ||
    !Number.isInteger(body.unreadableCount) ||
    body.unreadableCount < 0
  ) {
    throw new ApiError('VALIDATION', 422, 'unreadableCount must be a non-negative integer');
  }
  if (body.firstDate !== null && typeof body.firstDate !== 'string') {
    throw new ApiError('VALIDATION', 422, 'firstDate must be a string or null');
  }
  if (body.lastDate !== null && typeof body.lastDate !== 'string') {
    throw new ApiError('VALIDATION', 422, 'lastDate must be a string or null');
  }
  if (
    body.mapping !== null &&
    (typeof body.mapping !== 'object' || Array.isArray(body.mapping))
  ) {
    throw new ApiError('VALIDATION', 422, 'mapping must be an object or null');
  }

  return {
    provider: body.provider,
    headerFingerprint: body.headerFingerprint,
    rowsHash: body.rowsHash.trim(),
    rowCount: body.rowCount,
    unreadableCount: body.unreadableCount,
    firstDate: body.firstDate as string | null,
    lastDate: body.lastDate as string | null,
    mapping: body.mapping as ImportMapping | null,
  };
}

function validateStringRecord(raw: unknown, field: string): Record<string, string> {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, `${field} must be an object`);
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string') {
      throw new ApiError('VALIDATION', 422, `${field} values must be strings`);
    }
    out[k] = v;
  }
  return out;
}

function validateAssetCreate(raw: unknown): ImportAssetCreate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid asset create payload');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid asset name');
  }
  const name = obj.name.trim();
  if (name.length < 1 || name.length > 40) {
    throw new ApiError('VALIDATION', 422, 'Invalid asset name');
  }
  if (typeof obj.unit !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid asset unit');
  }
  const unit = obj.unit.trim();
  if (unit.length > 20) {
    throw new ApiError('VALIDATION', 422, 'Invalid asset unit');
  }
  if (typeof obj.groupName !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid asset groupName');
  }
  const groupName = obj.groupName.trim();
  if (groupName.length < 1 || groupName.length > 30) {
    throw new ApiError('VALIDATION', 422, 'Invalid asset groupName');
  }
  if (
    typeof obj.decimals !== 'number' ||
    !Number.isInteger(obj.decimals) ||
    obj.decimals < 0 ||
    obj.decimals > MAX_ASSET_DECIMALS
  ) {
    throw new ApiError('VALIDATION', 422, 'Invalid asset decimals');
  }
  return { name, unit, decimals: obj.decimals, groupName };
}

function validateWalletCreate(raw: unknown): ImportWalletCreate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid wallet create payload');
  }
  const obj = raw as Record<string, unknown>;
  const name = name1to40(obj.name);

  let currency: CurrencyCode = 'VND';
  if (obj.currency !== undefined) {
    if (!isCurrencyCode(obj.currency)) {
      throw new ApiError('VALIDATION', 422, 'Invalid wallet currency');
    }
    currency = obj.currency;
  }

  let kind: WalletKind = 'everyday';
  if (obj.kind !== undefined) {
    if (obj.kind !== 'everyday' && obj.kind !== 'investment') {
      throw new ApiError('VALIDATION', 422, 'Invalid wallet kind');
    }
    kind = obj.kind;
  }

  return { name, currency, kind };
}

function validateCategoryCreate(raw: unknown): ImportCategoryCreate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid category create payload');
  }
  const obj = raw as Record<string, unknown>;
  const name = name1to40(obj.name);
  if (obj.type !== 'expense' && obj.type !== 'income') {
    throw new ApiError('VALIDATION', 422, 'Invalid category type');
  }
  return { name, type: obj.type };
}

function validateAssignInput(raw: unknown): ImportAssignInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request body');
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.kind !== 'wallet' &&
    obj.kind !== 'to_wallet' &&
    obj.kind !== 'category' &&
    obj.kind !== 'asset'
  ) {
    throw new ApiError('VALIDATION', 422, 'kind must be wallet, to_wallet, category, or asset');
  }
  if (typeof obj.nameKey !== 'string' || obj.nameKey.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, 'nameKey must be a non-empty string');
  }
  if (typeof obj.targetId !== 'string' || obj.targetId.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, 'targetId must be a non-empty string');
  }
  return {
    kind: obj.kind,
    nameKey: obj.nameKey.trim(),
    targetId: obj.targetId.trim(),
  };
}

function validateAnswers(raw: unknown): ImportAnswers | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'answers must be an object');
  }
  const obj = raw as Record<string, unknown>;

  const wallets: ImportAnswers['wallets'] = {};
  if (obj.wallets !== undefined) {
    if (!obj.wallets || typeof obj.wallets !== 'object' || Array.isArray(obj.wallets)) {
      throw new ApiError('VALIDATION', 422, 'answers.wallets must be an object');
    }
    for (const [k, v] of Object.entries(obj.wallets as Record<string, unknown>)) {
      if (typeof v === 'string') {
        wallets[k] = v;
      } else if (v && typeof v === 'object' && !Array.isArray(v) && 'create' in v) {
        wallets[k] = { create: validateWalletCreate((v as { create: unknown }).create) };
      } else {
        throw new ApiError('VALIDATION', 422, 'Invalid answers.wallets entry');
      }
    }
  }

  const transferDestinations = validateStringRecord(
    obj.transferDestinations,
    'answers.transferDestinations',
  );

  const categories: ImportAnswers['categories'] = {};
  if (obj.categories !== undefined) {
    if (!obj.categories || typeof obj.categories !== 'object' || Array.isArray(obj.categories)) {
      throw new ApiError('VALIDATION', 422, 'answers.categories must be an object');
    }
    for (const [k, v] of Object.entries(obj.categories as Record<string, unknown>)) {
      if (typeof v === 'string') {
        categories[k] = v;
      } else if (v && typeof v === 'object' && !Array.isArray(v) && 'create' in v) {
        categories[k] = { create: validateCategoryCreate((v as { create: unknown }).create) };
      } else {
        throw new ApiError('VALIDATION', 422, 'Invalid answers.categories entry');
      }
    }
  }

  if (obj.noWallet !== undefined && obj.noWallet !== null && typeof obj.noWallet !== 'string') {
    throw new ApiError('VALIDATION', 422, 'answers.noWallet must be a string or null');
  }
  const noWallet = (obj.noWallet ?? null) as string | null;

  const assets: ImportAnswers['assets'] = {};
  if (obj.assets !== undefined) {
    if (!obj.assets || typeof obj.assets !== 'object' || Array.isArray(obj.assets)) {
      throw new ApiError('VALIDATION', 422, 'answers.assets must be an object');
    }
    for (const [k, v] of Object.entries(obj.assets as Record<string, unknown>)) {
      if (typeof v === 'string') {
        assets[k] = v;
      } else if (v && typeof v === 'object' && !Array.isArray(v) && 'create' in v) {
        assets[k] = { create: validateAssetCreate((v as { create: unknown }).create) };
      } else {
        throw new ApiError('VALIDATION', 422, 'Invalid answers.assets entry');
      }
    }
  }

  return { wallets, noWallet, transferDestinations, categories, assets };
}

function validateRowsInput(raw: unknown): ImportRowsInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request body');
  }
  const body = raw as Record<string, unknown>;
  const rows = validateImportRowArray(body.rows, MAX_SEND_ROWS);
  if (typeof body.last !== 'boolean') {
    throw new ApiError('VALIDATION', 422, 'last must be a boolean');
  }
  const answers = validateAnswers(body.answers);

  return { rows, answers, last: body.last };
}

interface TxRow {
  id: string;
  walletId: string;
  type: string;
  amount: number;
  transferId: string | null;
  assetId: string | null;
  date: string;
  time: string | null;
  currency: string;
}

interface AssetInfo {
  id: string;
  name: string;
  decimals: number;
  hidden: number;
  sortOrder: number;
}

interface WalletInfo {
  id: string;
  name: string;
  currency: string;
  linkedBankCode: string | null;
}

interface CategoryInfo {
  id: string;
  type: string;
  name: string;
}

interface DuplicateContext {
  allTxCandidates: TxRow[];
  transferInByTransferId: Map<string, TxRow>;
  waitingItems: { id: string; draft: CaptureDraft; line?: number }[];
  groupRows: GroupRow[];
}

interface ImportLookupContext extends DuplicateContext {
  existingRefKeys: Set<string>;
  walletRows: WalletInfo[];
  activeWalletById: Map<string, WalletInfo>;
  captureAccountRows: { source: string; last4: string; walletId: string }[];
  categoryRows: CategoryInfo[];
  activeCategoryById: Map<string, CategoryInfo>;
  assetRows: AssetInfo[];
  allAssetById: Map<string, AssetInfo>;
  allAssetByLowerName: Map<string, AssetInfo>;
  activeAssetByLowerName: Map<string, AssetInfo>;
  rememberedWallets: Map<string, string>;
  rememberedToWalletDefaults: Map<string, string>;
  rememberedCategories: Map<string, string>;
  memoryByMerchantKey: Map<string, MemoryRow[]>;
}

async function loadImportContext(
  db: Db,
  userId: string,
  rows: ImportRow[],
  rowRefKeys: string[],
  opts: { loadCaptureAccounts: boolean; loadMerchantMemory: boolean },
): Promise<ImportLookupContext> {
  const uniqueRefKeys = Array.from(new Set(rowRefKeys));
  const refChunks = chunk(uniqueRefKeys, IN_CHUNK_SIZE);

  let fromDate = '';
  let toDate = '';
  const nonVndCurrencies = new Set<string>();
  const merchantKeys = new Set<string>();

  if (rows.length > 0) {
    let minDate = rows[0]!.date;
    let maxDate = rows[0]!.date;
    for (const r of rows) {
      if (r.date < minDate) minDate = r.date;
      if (r.date > maxDate) maxDate = r.date;
      if (r.currency !== 'VND') nonVndCurrencies.add(r.currency);
      if (opts.loadMerchantMemory && (r.type === 'expense' || r.type === 'income') && r.description) {
        const mk = merchantKey(r.description);
        if (mk) merchantKeys.add(mk);
      }
    }
    fromDate = addDaysUtc(minDate, -2);
    toDate = addDaysUtc(maxDate, 2);
  }

  const merchantKeyChunks = opts.loadMerchantMemory
    ? chunk(Array.from(merchantKeys), IN_CHUNK_SIZE)
    : [];

  const [
    plannedChunks,
    seenChunks,
    nameRows,
    walletRows,
    captureAccountRows,
    categoryRows,
    assetRows,
    txRows,
    fxRows,
    groupRows,
    memoryChunks,
  ] = await Promise.all([
    rows.length > 0
      ? Promise.all(
          refChunks.map((keys, idx) =>
            db
              .select({
                id: personalPlannedItems.id,
                refKey: personalPlannedItems.refKey,
                status: personalPlannedItems.status,
                dueOn: personalPlannedItems.dueOn,
                draft: personalPlannedItems.draft,
              })
              .from(personalPlannedItems)
              .where(
                and(
                  eq(personalPlannedItems.userId, userId),
                  eq(personalPlannedItems.kind, 'capture'),
                  idx === 0
                    ? or(
                        inArray(personalPlannedItems.refKey, keys),
                        and(
                          eq(personalPlannedItems.status, 'waiting'),
                          gte(personalPlannedItems.dueOn, fromDate),
                          lte(personalPlannedItems.dueOn, toDate),
                        ),
                      )
                    : inArray(personalPlannedItems.refKey, keys),
                ),
              )
              .all(),
          ),
        )
      : Promise.resolve([]),
    rows.length > 0
      ? Promise.all(
          refChunks.map((keys) =>
            db
              .select({ refKey: personalCaptureSeen.refKey })
              .from(personalCaptureSeen)
              .where(
                and(
                  eq(personalCaptureSeen.userId, userId),
                  inArray(personalCaptureSeen.refKey, keys),
                ),
              )
              .all(),
          ),
        )
      : Promise.resolve([]),
    db
      .select({
        kind: personalImportNames.kind,
        nameKey: personalImportNames.nameKey,
        targetId: personalImportNames.targetId,
      })
      .from(personalImportNames)
      .where(eq(personalImportNames.userId, userId))
      .all(),
    db
      .select({
        id: personalWallets.id,
        name: personalWallets.name,
        currency: personalWallets.currency,
        linkedBankCode: personalWalletOptions.linkedBankCode,
      })
      .from(personalWallets)
      .leftJoin(
        personalWalletOptions,
        eq(personalWalletOptions.walletId, personalWallets.id),
      )
      .leftJoin(
        personalWalletSettings,
        eq(personalWalletSettings.walletId, personalWallets.id),
      )
      .where(
        and(
          eq(personalWallets.userId, userId),
          isNull(personalWalletSettings.archivedAt),
        ),
      )
      .orderBy(
        sql`coalesce(${personalWalletSettings.sortOrder}, 0) asc`,
        asc(personalWallets.createdAt),
      )
      .all(),
    opts.loadCaptureAccounts
      ? db
          .select({
            source: personalCaptureAccounts.source,
            last4: personalCaptureAccounts.last4,
            walletId: personalCaptureAccounts.walletId,
          })
          .from(personalCaptureAccounts)
          .where(eq(personalCaptureAccounts.userId, userId))
          .all()
      : Promise.resolve([]),
    db
      .select({
        id: personalCategories.id,
        type: personalCategories.type,
        name: personalCategories.name,
      })
      .from(personalCategories)
      .where(and(eq(personalCategories.userId, userId), eq(personalCategories.hidden, 0)))
      .all(),
    db
      .select({
        id: personalAssets.id,
        name: personalAssets.name,
        decimals: personalAssets.decimals,
        hidden: personalAssets.hidden,
        sortOrder: personalAssets.sortOrder,
      })
      .from(personalAssets)
      .where(eq(personalAssets.userId, userId))
      .all(),
    rows.length > 0
      ? db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            type: personalTransactions.type,
            amount: personalTransactions.amount,
            transferId: personalTransactions.transferId,
            assetId: personalTransactions.assetId,
            date: personalTransactions.date,
            time: personalTransactions.time,
            currency: personalWallets.currency,
          })
          .from(personalTransactions)
          .innerJoin(personalWallets, eq(personalWallets.id, personalTransactions.walletId))
          .where(
            and(
              eq(personalTransactions.userId, userId),
              gte(personalTransactions.date, fromDate),
              lte(personalTransactions.date, toDate),
            ),
          )
          .all()
      : Promise.resolve([] as TxRow[]),
    rows.length > 0 && nonVndCurrencies.size > 0
      ? db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            type: personalTransactions.type,
            amount: personalTransactionFx.amount,
            transferId: personalTransactions.transferId,
            assetId: personalTransactions.assetId,
            date: personalTransactions.date,
            time: personalTransactions.time,
            currency: personalTransactionFx.currency,
          })
          .from(personalTransactionFx)
          .innerJoin(
            personalTransactions,
            eq(personalTransactions.id, personalTransactionFx.transactionId),
          )
          .where(
            and(
              eq(personalTransactionFx.userId, userId),
              inArray(personalTransactionFx.currency, [...nonVndCurrencies]),
              gte(personalTransactions.date, fromDate),
              lte(personalTransactions.date, toDate),
            ),
          )
          .all()
      : Promise.resolve([] as TxRow[]),
    rows.length > 0
      ? loadGroupRows(db, userId, { from: fromDate, to: toDate })
      : Promise.resolve([] as GroupRow[]),
    merchantKeyChunks.length > 0
      ? Promise.all(
          merchantKeyChunks.map((keys) =>
            db
              .select({
                merchantKey: personalMerchantMemory.merchantKey,
                bucket: personalMerchantMemory.bucket,
                categoryId: personalMerchantMemory.categoryId,
                walletId: personalMerchantMemory.walletId,
                count: personalMerchantMemory.count,
              })
              .from(personalMerchantMemory)
              .where(
                and(
                  eq(personalMerchantMemory.userId, userId),
                  inArray(personalMerchantMemory.merchantKey, keys),
                ),
              )
              .all(),
          ),
        )
      : Promise.resolve([]),
  ]);

  const plannedRows = plannedChunks.flat();
  const existingRefKeys = new Set<string>();
  const waitingItems: { id: string; draft: CaptureDraft }[] = [];
  const seenWaitingIds = new Set<string>();

  for (const p of plannedRows) {
    existingRefKeys.add(p.refKey);
    if (p.status === 'waiting' && p.draft && !seenWaitingIds.has(p.id)) {
      seenWaitingIds.add(p.id);
      try {
        const parsed = JSON.parse(p.draft) as CaptureDraft;
        if (parsed.amount !== null && parsed.type !== null) {
          waitingItems.push({ id: p.id, draft: parsed });
        }
      } catch {
        // ignore malformed draft
      }
    }
  }
  for (const s of seenChunks.flat()) {
    existingRefKeys.add(s.refKey);
  }

  const activeWalletById = new Map(walletRows.map((w) => [w.id, w]));
  const activeCategoryById = new Map(categoryRows.map((cat) => [cat.id, cat]));
  const allAssetById = new Map(assetRows.map((a) => [a.id, a]));
  const allAssetByLowerName = new Map(
    assetRows.map((a) => [a.name.trim().toLowerCase(), a]),
  );
  const activeAssetByLowerName = new Map(
    assetRows
      .filter((a) => a.hidden === 0)
      .map((a) => [a.name.trim().toLowerCase(), a]),
  );

  const rememberedWallets = new Map<string, string>();
  const rememberedToWalletDefaults = new Map<string, string>();
  const rememberedCategories = new Map<string, string>();
  for (const n of nameRows) {
    if (n.kind === 'wallet') {
      if (activeWalletById.has(n.targetId)) {
        rememberedWallets.set(n.nameKey, n.targetId);
      }
    } else if (n.kind === 'to_wallet_default') {
      if (activeWalletById.has(n.targetId)) {
        rememberedToWalletDefaults.set(n.nameKey, n.targetId);
      }
    } else if (n.kind === 'category') {
      if (activeCategoryById.has(n.targetId)) {
        rememberedCategories.set(n.nameKey, n.targetId);
      }
    }
  }

  const transferInByTransferId = new Map<string, TxRow>();
  for (const tx of txRows) {
    if (tx.type === 'transfer_in' && tx.transferId) {
      transferInByTransferId.set(tx.transferId, tx);
    }
  }

  const memoryByMerchantKey = new Map<string, MemoryRow[]>();
  for (const row of memoryChunks.flat()) {
    const list = memoryByMerchantKey.get(row.merchantKey) ?? [];
    list.push({
      bucket: row.bucket,
      categoryId: row.categoryId || null,
      walletId: row.walletId || null,
      count: row.count,
    });
    memoryByMerchantKey.set(row.merchantKey, list);
  }

  return {
    existingRefKeys,
    waitingItems,
    allTxCandidates: [...txRows, ...fxRows],
    transferInByTransferId,
    groupRows,
    walletRows,
    activeWalletById,
    captureAccountRows,
    categoryRows,
    activeCategoryById,
    assetRows,
    allAssetById,
    allAssetByLowerName,
    activeAssetByLowerName,
    rememberedWallets,
    rememberedToWalletDefaults,
    rememberedCategories,
    memoryByMerchantKey,
  };
}

function findDuplicateMatches(
  row: ImportRow,
  walletId: string | null,
  toWalletId: string | null,
  assetId: string | null,
  ctx: DuplicateContext,
): NonNullable<ImportCheckRowResult['duplicateOf']>[] {
  const rowTimeSec = normaliseTimeSec(row.time);
  const rowHasTime = rowTimeSec !== null;
  const fallbackTime = rowTimeSec ?? '00:00:00';
  const rowAt = `${row.date}T${fallbackTime}+07:00`;

  const primaryDirection: 'out' | 'in' =
    row.type === 'income' || row.type === 'sell' ? 'in' : 'out';

  const primaryItem: Omit<DupCandidate, 'kind' | 'id'> = {
    amount: row.amount,
    currency: row.currency,
    walletId,
    at: rowAt,
    hasTime: rowHasTime,
    direction: primaryDirection,
  };

  const destItem: Omit<DupCandidate, 'kind' | 'id'> | null =
    row.type === 'transfer'
      ? {
          amount: row.amount,
          currency: row.currency,
          walletId: toWalletId,
          at: rowAt,
          hasTime: rowHasTime,
          direction: 'in',
        }
      : null;

  const buildTxCand = (tx: TxRow, direction: 'out' | 'in'): DupCandidate => {
    const txTimeSec = normaliseTimeSec(tx.time);
    const txHasTime = txTimeSec !== null;
    const effectiveTime = txHasTime ? txTimeSec : fallbackTime;
    return {
      kind: 'transaction',
      id: tx.id,
      amount: tx.amount,
      currency: tx.currency,
      walletId: tx.walletId,
      at: `${tx.date}T${effectiveTime}+07:00`,
      hasTime: txHasTime,
      direction,
    };
  };

  // 1. Confirmed transactions: prefer non-conflict matches over conflict matches
  const nonConflictTx: NonNullable<ImportCheckRowResult['duplicateOf']>[] = [];
  const conflictTx: NonNullable<ImportCheckRowResult['duplicateOf']>[] = [];
  const seenNonConflictTx = new Set<string>();
  const seenConflictTx = new Set<string>();

  for (const tx of ctx.allTxCandidates) {
    if (row.type === 'expense') {
      if (tx.type !== 'expense' || seenNonConflictTx.has(tx.id)) continue;
      if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
        seenNonConflictTx.add(tx.id);
        nonConflictTx.push({ kind: 'transaction', id: tx.id, conflict: false });
      }
    } else if (row.type === 'income') {
      if (tx.type !== 'income' || seenNonConflictTx.has(tx.id)) continue;
      if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
        seenNonConflictTx.add(tx.id);
        nonConflictTx.push({ kind: 'transaction', id: tx.id, conflict: false });
      }
    } else if (row.type === 'transfer') {
      if (tx.type === 'transfer_out' && !seenNonConflictTx.has(tx.id)) {
        if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
          const pair = tx.transferId ? ctx.transferInByTransferId.get(tx.transferId) : undefined;
          if (toWalletId === null || !pair || pair.walletId === toWalletId) {
            seenNonConflictTx.add(tx.id);
            nonConflictTx.push({ kind: 'transaction', id: tx.id, conflict: false });
          }
        }
      } else if (tx.type === 'expense' && !seenConflictTx.has(tx.id)) {
        if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
          seenConflictTx.add(tx.id);
          conflictTx.push({ kind: 'transaction', id: tx.id, conflict: true });
        }
      } else if (
        tx.type === 'income' &&
        !seenConflictTx.has(tx.id) &&
        destItem !== null &&
        (toWalletId !== null || (row.toWallet !== null && row.toWallet.trim() !== ''))
      ) {
        if (isLikelyDuplicate(destItem, buildTxCand(tx, 'in'))) {
          seenConflictTx.add(tx.id);
          conflictTx.push({ kind: 'transaction', id: tx.id, conflict: true });
        }
      }
    } else if (row.type === 'buy') {
      if (tx.type === 'buy' && !seenNonConflictTx.has(tx.id)) {
        const assetMatches =
          assetId === null || tx.assetId === null || assetId === tx.assetId;
        if (assetMatches && isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
          seenNonConflictTx.add(tx.id);
          nonConflictTx.push({ kind: 'transaction', id: tx.id, conflict: false });
        }
      } else if (tx.type === 'expense' && !seenConflictTx.has(tx.id)) {
        if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
          seenConflictTx.add(tx.id);
          conflictTx.push({ kind: 'transaction', id: tx.id, conflict: true });
        }
      }
    } else if (row.type === 'sell') {
      if (tx.type === 'sell' && !seenNonConflictTx.has(tx.id)) {
        const assetMatches =
          assetId === null || tx.assetId === null || assetId === tx.assetId;
        if (assetMatches && isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
          seenNonConflictTx.add(tx.id);
          nonConflictTx.push({ kind: 'transaction', id: tx.id, conflict: false });
        }
      } else if (tx.type === 'income' && !seenConflictTx.has(tx.id)) {
        if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
          seenConflictTx.add(tx.id);
          conflictTx.push({ kind: 'transaction', id: tx.id, conflict: true });
        }
      }
    }
  }

  const matches: NonNullable<ImportCheckRowResult['duplicateOf']>[] =
    nonConflictTx.length > 0 ? [...nonConflictTx] : [...conflictTx];

  // 2. Waiting capture items
  for (const w of ctx.waitingItems) {
    const wDir: 'out' | 'in' =
      w.draft.type === 'income' || w.draft.type === 'sell' ? 'in' : 'out';
    const wHasTime =
      w.draft.time !== undefined
        ? w.draft.time !== null
        : w.draft.occurredAt.includes('T');
    const cand: DupCandidate = {
      kind: 'item',
      id: w.id,
      amount: w.draft.amount!,
      currency: w.draft.currency ?? 'VND',
      walletId: w.draft.walletId,
      at: w.draft.occurredAt,
      hasTime: wHasTime,
      direction: wDir,
    };
    if (isLikelyDuplicate(primaryItem, cand)) {
      matches.push({
        kind: 'item',
        id: w.id,
        conflict: false,
        ...(w.line !== undefined ? { line: w.line } : {}),
      });
    }
  }

  // 3. Group expenses and group payments (received and made)
  for (const g of ctx.groupRows) {
    if (g.source === 'expense' && g.iPaid) {
      const cand: DupCandidate = {
        kind: 'group_expense',
        id: g.rootId,
        amount: g.total,
        currency: 'VND',
        walletId: g.link?.walletId ?? null,
        at: `${g.date}T${fallbackTime}+07:00`,
        hasTime: false,
        direction: 'out',
      };
      if (isLikelyDuplicate(primaryItem, cand)) {
        matches.push({ kind: 'group_expense', id: g.rootId, conflict: false });
      }
    } else if (g.source === 'payment') {
      const cand: DupCandidate = {
        kind: 'group_payment',
        id: g.rootId,
        amount: g.total,
        currency: 'VND',
        walletId: g.link?.walletId ?? null,
        at: `${g.date}T${fallbackTime}+07:00`,
        hasTime: false,
        direction: g.iPaid ? 'out' : 'in',
      };
      if (
        isLikelyDuplicate(primaryItem, cand) ||
        (destItem !== null && !g.iPaid && isLikelyDuplicate(destItem, cand))
      ) {
        matches.push({ kind: 'group_payment', id: g.rootId, conflict: false });
      }
    }
  }

  return matches;
}

export function importRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/imports/mapping/:fingerprint', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const fingerprint = c.req.param('fingerprint');
    const db = getDb(c.env);

    const row = await db
      .select({ mapping: personalImportMappings.mapping })
      .from(personalImportMappings)
      .where(
        and(
          eq(personalImportMappings.userId, user.id),
          eq(personalImportMappings.headerFingerprint, fingerprint),
        ),
      )
      .get();

    const mapping = row ? (JSON.parse(row.mapping) as ImportMapping) : null;
    return c.json({ mapping }, 200);
  });

  app.post('/me/personal/imports/check', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const input = validateCheckInput(await parseJson<unknown>(c));
    const db = getDb(c.env);
    const now = new Date();

    if (input.rows.length === 0) {
      const allowance = await allowanceLeft(db, user.id, now);
      const empty: ImportCheckResult = {
        rows: [],
        unknown: {
          wallets: [],
          noWalletCount: 0,
          transferNoDestination: [],
          categories: [],
          assets: [],
        },
        allowance,
      };
      return c.json(empty, 200);
    }

    const rowRefKeys = await Promise.all(input.rows.map((r) => computeImportRefKey(r)));
    const [ctx, allowance] = await Promise.all([
      loadImportContext(db, user.id, input.rows, rowRefKeys, {
        loadCaptureAccounts: true,
        loadMerchantMemory: false,
      }),
      allowanceLeft(db, user.id, now),
    ]);

    const walletsByBankCode = new Map<string, WalletInfo[]>();
    const walletsByNameKey = new Map<string, WalletInfo[]>();
    for (const w of ctx.walletRows) {
      if (w.linkedBankCode) {
        const code = w.linkedBankCode.trim().toUpperCase();
        const list = walletsByBankCode.get(code) ?? [];
        list.push(w);
        walletsByBankCode.set(code, list);
      }
      const wk = nameKey(w.name);
      if (wk) {
        const list = walletsByNameKey.get(wk) ?? [];
        list.push(w);
        walletsByNameKey.set(wk, list);
      }
    }

    const captureAccountsByLast4 = new Map<string, { source: string; walletId: string }[]>();
    for (const acc of ctx.captureAccountRows) {
      if (!ctx.activeWalletById.has(acc.walletId)) continue;
      const list = captureAccountsByLast4.get(acc.last4) ?? [];
      list.push({ source: acc.source, walletId: acc.walletId });
      captureAccountsByLast4.set(acc.last4, list);
    }

    const categoryByTypeAndFolded = new Map<string, string>();
    for (const cat of ctx.categoryRows) {
      const key = `${cat.type}:${foldVi(cat.name).toLowerCase()}`;
      if (!categoryByTypeAndFolded.has(key)) {
        categoryByTypeAndFolded.set(key, cat.id);
      }
    }

    const suggestWalletId = (wk: string): string | null => {
      const bankCode = wk.split(' ')[0] ?? '';
      const last4Match = /\b(\d{4})$/.exec(wk);
      if (last4Match) {
        const accounts = captureAccountsByLast4.get(last4Match[1]!) ?? [];
        if (accounts.length > 0) {
          const matchingBank = bankCode
            ? accounts.filter((acc) => {
                const w = ctx.activeWalletById.get(acc.walletId);
                return (
                  w?.linkedBankCode?.trim().toUpperCase() === bankCode ||
                  acc.source.toUpperCase().includes(bankCode)
                );
              })
            : accounts;
          const pool = matchingBank.length > 0 ? matchingBank : accounts;
          const uniqueIds = new Set(pool.map((a) => a.walletId));
          if (uniqueIds.size === 1) {
            return [...uniqueIds][0]!;
          }
        }
      }

      if (bankCode) {
        const byBank = walletsByBankCode.get(bankCode);
        if (byBank && byBank.length === 1) {
          return byBank[0]!.id;
        }
      }

      const byName = walletsByNameKey.get(wk);
      if (byName && byName.length === 1) {
        return byName[0]!.id;
      }

      return null;
    };

    const resolveWalletForDup = (raw: string | null): string | null => {
      if (!raw || !raw.trim()) return null;
      const wk = nameKey(raw);
      return ctx.rememberedWallets.get(wk) ?? suggestWalletId(wk);
    };

    const seenInFile = new Set<string>();
    const rowResults: ImportCheckRowResult[] = [];
    const unknownWallets = new Map<
      string,
      { name: string; nameKey: string; count: number; suggestedWalletId: string | null }
    >();
    let noWalletCount = 0;
    const unknownTransferNoDest = new Map<
      string,
      { fromNameKey: string; count: number; suggestedWalletId: string | null }
    >();
    const unknownCategories = new Map<
      string,
      {
        name: string;
        nameKey: string;
        type: 'expense' | 'income';
        count: number;
        suggestedCategoryId: string | null;
      }
    >();
    const unknownAssets = new Map<
      string,
      { name: string; count: number; suggestedAssetId: string | null }
    >();

    for (let i = 0; i < input.rows.length; i++) {
      const row = input.rows[i]!;
      const refKey = rowRefKeys[i]!;

      if (seenInFile.has(refKey)) {
        rowResults.push({ line: row.line, status: 'in_file_repeat', refKey });
        continue;
      }
      seenInFile.add(refKey);

      if (ctx.existingRefKeys.has(refKey)) {
        rowResults.push({ line: row.line, status: 'seen', refKey });
        continue;
      }

      const trimmedWallet = row.wallet?.trim() ?? '';
      let walletKey: string | null = null;
      if (!trimmedWallet) {
        noWalletCount++;
      } else {
        walletKey = nameKey(trimmedWallet);
        if (!ctx.rememberedWallets.has(walletKey)) {
          const existing = unknownWallets.get(walletKey);
          if (existing) {
            existing.count++;
          } else {
            unknownWallets.set(walletKey, {
              name: trimmedWallet,
              nameKey: walletKey,
              count: 1,
              suggestedWalletId: suggestWalletId(walletKey),
            });
          }
        }
      }

      if (row.type === 'transfer') {
        const trimmedTo = row.toWallet?.trim() ?? '';
        if (trimmedTo) {
          const toKey = nameKey(trimmedTo);
          if (!ctx.rememberedWallets.has(toKey) && toKey !== walletKey) {
            const existing = unknownWallets.get(toKey);
            if (existing) {
              existing.count++;
            } else {
              unknownWallets.set(toKey, {
                name: trimmedTo,
                nameKey: toKey,
                count: 1,
                suggestedWalletId: suggestWalletId(toKey),
              });
            }
          }
        } else if (walletKey) {
          if (!ctx.rememberedToWalletDefaults.has(walletKey)) {
            const existing = unknownTransferNoDest.get(walletKey);
            if (existing) {
              existing.count++;
            } else {
              unknownTransferNoDest.set(walletKey, {
                fromNameKey: walletKey,
                count: 1,
                suggestedWalletId: null,
              });
            }
          }
        }
      }

      if ((row.type === 'expense' || row.type === 'income') && row.category?.trim()) {
        const trimmedCat = row.category.trim();
        const ck = nameKey(trimmedCat);
        const typedKey = `${row.type}:${ck}`;
        const rememberedTyped = ctx.rememberedCategories.get(typedKey);
        const rememberedPlain = ctx.rememberedCategories.get(ck);
        const plainMatchesType =
          rememberedPlain !== undefined &&
          ctx.activeCategoryById.get(rememberedPlain)?.type === row.type;

        if (!rememberedTyped && !plainMatchesType) {
          const existing = unknownCategories.get(typedKey);
          if (existing) {
            existing.count++;
          } else {
            const suggestedCategoryId =
              categoryByTypeAndFolded.get(`${row.type}:${foldVi(trimmedCat).toLowerCase()}`) ??
              null;
            unknownCategories.set(typedKey, {
              name: trimmedCat,
              nameKey: ck,
              type: row.type,
              count: 1,
              suggestedCategoryId,
            });
          }
        }
      }

      if ((row.type === 'buy' || row.type === 'sell') && row.asset?.trim()) {
        const trimmedAsset = row.asset.trim();
        const lowerAsset = trimmedAsset.toLowerCase();
        if (!ctx.activeAssetByLowerName.has(lowerAsset)) {
          const existing = unknownAssets.get(lowerAsset);
          if (existing) {
            existing.count++;
          } else {
            unknownAssets.set(lowerAsset, {
              name: trimmedAsset,
              count: 1,
              suggestedAssetId: null,
            });
          }
        }
      }

      const walletId = resolveWalletForDup(row.wallet);
      const toWalletId =
        row.type === 'transfer'
          ? row.toWallet?.trim()
            ? resolveWalletForDup(row.toWallet)
            : walletKey
              ? (ctx.rememberedToWalletDefaults.get(walletKey) ?? null)
              : null
          : null;
      const assetId =
        (row.type === 'buy' || row.type === 'sell') && row.asset?.trim()
          ? (ctx.activeAssetByLowerName.get(row.asset.trim().toLowerCase())?.id ?? null)
          : null;

      const dup = findDuplicateMatches(row, walletId, toWalletId, assetId, ctx)[0];
      if (dup) {
        rowResults.push({
          line: row.line,
          status: 'duplicate',
          refKey,
          duplicateOf: dup,
        });
      } else {
        rowResults.push({
          line: row.line,
          status: 'new',
          refKey,
        });
      }

      // Add to waitingItems so subsequent rows in the same file detect within-file likely duplicates (spec D-I5)
      const timeSec = normaliseTimeSec(row.time);
      const occurredAt = new Date(`${row.date}T${timeSec ?? '00:00:00'}+07:00`).toISOString();
      ctx.waitingItems.push({
        id: `line:${row.line}`,
        line: row.line,
        draft: {
          type: row.type,
          amount: row.amount,
          currency: row.currency,
          walletId,
          categoryId: null,
          merchant: row.description?.trim() || null,
          occurredAt,
          note: null,
          tags: [],
          time: row.time,
          ...(row.type === 'transfer' ? { toWalletId } : {}),
          ...(row.type === 'buy' || row.type === 'sell' ? { assetId, quantity: null } : {}),
        },
      });
    }

    const result: ImportCheckResult = {
      rows: rowResults,
      unknown: {
        wallets: Array.from(unknownWallets.values()),
        noWalletCount,
        transferNoDestination: Array.from(unknownTransferNoDest.values()),
        categories: Array.from(unknownCategories.values()),
        assets: Array.from(unknownAssets.values()),
      },
      allowance,
    };

    return c.json(result, 200);
  });

  app.post('/me/personal/imports', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const input = validateCreateInput(await parseJson<unknown>(c));
    const db = getDb(c.env);
    const now = nowIso();

    const findActiveByHash = () =>
      db
        .select()
        .from(personalImports)
        .where(
          and(
            eq(personalImports.userId, user.id),
            eq(personalImports.rowsHash, input.rowsHash),
            inArray(personalImports.status, ['sending', 'done']),
          ),
        )
        .get();

    const existing = await findActiveByHash();
    if (existing) {
      if (existing.status === 'done') {
        throw new ApiError('ALREADY_IMPORTED', 409, 'This file has already been imported', {
          id: existing.id,
        });
      }
      if (input.mapping !== null) {
        await db.batch([
          upsertMappingStmt(db, user.id, input.headerFingerprint, input.mapping, now),
        ]);
      }
      const counts = await loadImportItemCounts(db, user.id, existing.id);
      return c.json(toImportView(existing, counts), 200);
    }

    const newRow: typeof personalImports.$inferInsert = {
      id: newId(),
      userId: user.id,
      provider: input.provider,
      headerFingerprint: input.headerFingerprint,
      rowsHash: input.rowsHash,
      rowCount: input.rowCount,
      sentCount: 0,
      unreadableCount: input.unreadableCount,
      firstDate: input.firstDate,
      lastDate: input.lastDate,
      status: 'sending',
      createdAt: now,
      updatedAt: now,
      undoneAt: null,
    };

    const stmts: BatchItem<'sqlite'>[] = [
      db.insert(personalImports).values(newRow) as unknown as BatchItem<'sqlite'>,
    ];
    if (input.mapping !== null) {
      stmts.push(upsertMappingStmt(db, user.id, input.headerFingerprint, input.mapping, now));
    }

    try {
      await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    } catch (err) {
      if (isDbError(err, 'UNIQUE')) {
        const winner = await findActiveByHash();
        if (winner) {
          if (winner.status === 'done') {
            throw new ApiError('ALREADY_IMPORTED', 409, 'This file has already been imported', {
              id: winner.id,
            });
          }
          const counts = await loadImportItemCounts(db, user.id, winner.id);
          return c.json(toImportView(winner, counts), 200);
        }
      }
      throw err;
    }

    const created: typeof personalImports.$inferSelect = {
      id: newRow.id,
      userId: newRow.userId,
      provider: newRow.provider,
      headerFingerprint: newRow.headerFingerprint,
      rowsHash: newRow.rowsHash,
      rowCount: newRow.rowCount,
      sentCount: 0,
      unreadableCount: newRow.unreadableCount ?? 0,
      firstDate: newRow.firstDate ?? null,
      lastDate: newRow.lastDate ?? null,
      status: 'sending',
      createdAt: now,
      updatedAt: now,
      undoneAt: null,
    };

    return c.json(toImportView(created, { waiting: 0, confirmed: 0 }), 201);
  });

  app.post('/me/personal/imports/:id/rows', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const importId = c.req.param('id');
    const input = validateRowsInput(await parseJson<unknown>(c));
    const db = getDb(c.env);
    const now = new Date();
    const nowIsoStr = now.toISOString();

    const [importRow, allowance] = await Promise.all([
      db
        .select()
        .from(personalImports)
        .where(and(eq(personalImports.id, importId), eq(personalImports.userId, user.id)))
        .get(),
      allowanceLeft(db, user.id, now),
    ]);

    if (!importRow) {
      throw new ApiError('NOT_FOUND', 404, 'Import not found');
    }
    if (importRow.status !== 'sending') {
      throw new ApiError('CONFLICT', 409, 'Import is no longer accepting rows');
    }

    if (
      input.rows.length > 0 &&
      (input.rows.length > allowance.userLeft || input.rows.length > allowance.appLeft)
    ) {
      throw new ApiError('IMPORT_LIMIT', 429, 'Daily import limit reached', {
        userLeft: allowance.userLeft,
        appLeft: allowance.appLeft,
      });
    }

    const rowRefKeys =
      input.rows.length > 0
        ? await Promise.all(input.rows.map((r) => computeImportRefKey(r)))
        : [];

    const ctx = await loadImportContext(db, user.id, input.rows, rowRefKeys, {
      loadCaptureAccounts: false,
      loadMerchantMemory: input.rows.length > 0,
    });

    // Process answers: validate ownership, update in-memory maps, prepare DB upserts/inserts
    const nameUpserts: ImportNameUpsert[] = [];
    const newWalletsToCreate: ImportWalletInsert[] = [];
    const newCategoriesToCreate: ImportCategoryInsert[] = [];
    const newAssetsToCreate: ImportAssetInsert[] = [];
    let noWalletId: string | null = null;
    let maxAssetSortOrder = ctx.assetRows.reduce(
      (max, a) => (a.sortOrder > max ? a.sortOrder : max),
      -1,
    );

    if (input.answers) {
      const { wallets, noWallet, transferDestinations, categories, assets } = input.answers;

      const hasWalletCreates = Object.values(wallets).some((v) => typeof v !== 'string');
      const hasCategoryCreates = Object.values(categories).some((v) => typeof v !== 'string');

      const [walletMetaRow, catMaxRow] = await Promise.all([
        hasWalletCreates
          ? db
              .select({
                hasDefault: sql<number>`coalesce(max(${personalWallets.isDefault}), 0)`,
                maxOrder: sql<number | null>`max(coalesce(${personalWalletSettings.sortOrder}, 0))`,
              })
              .from(personalWallets)
              .leftJoin(
                personalWalletSettings,
                eq(personalWalletSettings.walletId, personalWallets.id),
              )
              .where(eq(personalWallets.userId, user.id))
              .get()
          : Promise.resolve(undefined),
        hasCategoryCreates
          ? db
              .select({
                maxOrder: sql<number | null>`max(${personalCategories.sortOrder})`,
              })
              .from(personalCategories)
              .where(eq(personalCategories.userId, user.id))
              .get()
          : Promise.resolve(undefined),
      ]);

      let hasDefaultWallet = Boolean(walletMetaRow?.hasDefault);
      let maxWalletSortOrder = walletMetaRow?.maxOrder ?? -1;
      let maxCategorySortOrder = catMaxRow?.maxOrder ?? -1;
      const defaultWalletStartDate = importRow.firstDate ?? vnDate(now);

      if (noWallet !== null) {
        if (!ctx.activeWalletById.has(noWallet)) {
          throw new ApiError('VALIDATION', 422, 'Unknown wallet in answers.noWallet');
        }
        noWalletId = noWallet;
      }

      for (const [rawKey, answer] of Object.entries(wallets)) {
        const wk = nameKey(rawKey) || rawKey.trim().toUpperCase();
        if (!wk) continue;

        let walletId: string;
        if (typeof answer === 'string') {
          if (!ctx.activeWalletById.has(answer)) {
            throw new ApiError('VALIDATION', 422, 'Unknown wallet in answers.wallets');
          }
          walletId = answer;
        } else {
          const spec = answer.create;
          const currency = (spec.currency ?? 'VND') as CurrencyCode;
          const kind = (spec.kind ?? 'everyday') as WalletKind;
          const isDefault = !hasDefaultWallet;
          hasDefaultWallet = true;
          maxWalletSortOrder += 1;
          walletId = newId();

          newWalletsToCreate.push({
            id: walletId,
            name: spec.name,
            currency,
            kind,
            startDate: defaultWalletStartDate,
            isDefault,
            sortOrder: maxWalletSortOrder,
          });
          ctx.activeWalletById.set(walletId, {
            id: walletId,
            name: spec.name,
            currency,
            linkedBankCode: null,
          });
        }

        ctx.rememberedWallets.set(wk, walletId);
        nameUpserts.push({ kind: 'wallet', nameKey: wk, targetId: walletId });
      }

      for (const [rawKey, walletId] of Object.entries(transferDestinations)) {
        if (!ctx.activeWalletById.has(walletId)) {
          throw new ApiError('VALIDATION', 422, 'Unknown wallet in answers.transferDestinations');
        }
        const fk = nameKey(rawKey) || rawKey.trim().toUpperCase();
        if (!fk) continue;
        ctx.rememberedToWalletDefaults.set(fk, walletId);
        nameUpserts.push({ kind: 'to_wallet_default', nameKey: fk, targetId: walletId });
      }

      for (const [rawKey, answer] of Object.entries(categories)) {
        let ck: string;
        if (rawKey.startsWith('expense:') || rawKey.startsWith('income:')) {
          ck = nameKey(rawKey.slice(rawKey.indexOf(':') + 1));
        } else {
          ck = nameKey(rawKey);
        }
        if (!ck) continue;

        let categoryId: string;
        let catType: 'expense' | 'income';
        if (typeof answer === 'string') {
          const cat = ctx.activeCategoryById.get(answer);
          if (!cat) {
            throw new ApiError('VALIDATION', 422, 'Unknown category in answers.categories');
          }
          categoryId = answer;
          catType = cat.type as 'expense' | 'income';
        } else {
          const spec = answer.create;
          maxCategorySortOrder += 1;
          categoryId = newId();
          catType = spec.type;
          newCategoriesToCreate.push({
            id: categoryId,
            type: spec.type,
            name: spec.name,
            icon: spec.type === 'income' ? 'coins' : 'receipt',
            sortOrder: maxCategorySortOrder,
          });
          ctx.activeCategoryById.set(categoryId, {
            id: categoryId,
            type: spec.type,
            name: spec.name,
          });
        }

        const typedKey = `${catType}:${ck}`;
        ctx.rememberedCategories.set(typedKey, categoryId);
        if (!ctx.rememberedCategories.has(ck)) {
          ctx.rememberedCategories.set(ck, categoryId);
        }
        nameUpserts.push({ kind: 'category', nameKey: typedKey, targetId: categoryId });
      }

      for (const [rawKey, answer] of Object.entries(assets)) {
        const keyLower = rawKey.trim().toLowerCase();
        if (!keyLower) continue;

        if (typeof answer === 'string') {
          const existingAsset = ctx.allAssetById.get(answer);
          if (!existingAsset) {
            throw new ApiError('VALIDATION', 422, 'Unknown asset in answers.assets');
          }
          ctx.allAssetByLowerName.set(keyLower, existingAsset);
          ctx.activeAssetByLowerName.set(keyLower, existingAsset);
        } else {
          const spec = answer.create;
          const specLower = spec.name.trim().toLowerCase();
          const already = ctx.allAssetByLowerName.get(specLower);
          if (already) {
            ctx.allAssetByLowerName.set(keyLower, already);
            ctx.activeAssetByLowerName.set(keyLower, already);
          } else {
            maxAssetSortOrder += 1;
            const createdAsset: AssetInfo = {
              id: newId(),
              name: spec.name,
              decimals: spec.decimals,
              hidden: 0,
              sortOrder: maxAssetSortOrder,
            };
            newAssetsToCreate.push({
              id: createdAsset.id,
              name: spec.name,
              unit: spec.unit,
              groupName: spec.groupName,
              decimals: spec.decimals,
              sortOrder: maxAssetSortOrder,
            });
            ctx.allAssetById.set(createdAsset.id, createdAsset);
            ctx.allAssetByLowerName.set(specLower, createdAsset);
            ctx.allAssetByLowerName.set(keyLower, createdAsset);
            ctx.activeAssetByLowerName.set(specLower, createdAsset);
            ctx.activeAssetByLowerName.set(keyLower, createdAsset);
          }
        }
      }
    }

    const baseTags = importRow.provider === 'gemini' ? ['import', 'gemini'] : ['import'];
    const createdOn = vnDate(now);
    const seenInBatch = new Set<string>();
    const plannedInserts: ImportPlannedItemInsert[] = [];
    const linkInserts: ImportItemLinkInsert[] = [];
    const flagInserts: ImportCaptureFlagInsert[] = [];
    const batchItems: BatchPreviewItem[] = [];
    let skippedSeen = 0;

    for (let i = 0; i < input.rows.length; i++) {
      const row = input.rows[i]!;
      const refKey = rowRefKeys[i]!;

      if (seenInBatch.has(refKey) || ctx.existingRefKeys.has(refKey)) {
        skippedSeen += 1;
        continue;
      }
      seenInBatch.add(refKey);

      const trimmedWallet = row.wallet?.trim() ?? '';
      const walletKey = trimmedWallet ? nameKey(trimmedWallet) : null;
      const walletId = walletKey
        ? (ctx.rememberedWallets.get(walletKey) ?? null)
        : noWalletId;

      let toWalletId: string | null = null;
      if (row.type === 'transfer') {
        const trimmedTo = row.toWallet?.trim() ?? '';
        if (trimmedTo) {
          toWalletId = ctx.rememberedWallets.get(nameKey(trimmedTo)) ?? null;
        } else if (walletKey) {
          toWalletId = ctx.rememberedToWalletDefaults.get(walletKey) ?? null;
        }
      }

      const trimmedDesc = row.description?.trim() || null;
      const mKey = trimmedDesc ? merchantKey(trimmedDesc) || null : null;
      const bucket = row.time ? timeBucket(row.time) : null;
      const memRows = mKey ? ctx.memoryByMerchantKey.get(mKey) : undefined;
      const memGuess = memRows && memRows.length > 0 ? guessFromMemory(memRows, bucket) : null;

      let categoryId: string | null = null;
      if (row.type === 'expense' || row.type === 'income') {
        const memCat =
          memGuess?.categoryId &&
          ctx.activeCategoryById.get(memGuess.categoryId)?.type === row.type
            ? memGuess.categoryId
            : null;

        let sheetCat: string | null = null;
        if (row.category?.trim()) {
          const ck = nameKey(row.category.trim());
          const typed = ctx.rememberedCategories.get(`${row.type}:${ck}`);
          if (typed && ctx.activeCategoryById.get(typed)?.type === row.type) {
            sheetCat = typed;
          } else {
            const plain = ctx.rememberedCategories.get(ck);
            if (plain && ctx.activeCategoryById.get(plain)?.type === row.type) {
              sheetCat = plain;
            }
          }
        }

        categoryId = memCat ?? sheetCat;
      }

      let assetId: string | null = null;
      let quantity: number | null = null;
      if (row.type === 'buy' || row.type === 'sell') {
        const assetInfo = row.asset?.trim()
          ? (ctx.allAssetByLowerName.get(row.asset.trim().toLowerCase()) ?? null)
          : null;
        if (assetInfo) {
          assetId = assetInfo.id;
          quantity = parseImportQuantity(row.quantity, assetInfo.decimals);
        }
      }

      const timeSec = normaliseTimeSec(row.time);
      const occurredAt = new Date(
        `${row.date}T${timeSec ?? '00:00:00'}+07:00`,
      ).toISOString();

      const draft: CaptureDraft = {
        type: row.type,
        amount: row.amount,
        currency: row.currency,
        walletId,
        categoryId,
        merchant: trimmedDesc,
        occurredAt,
        note: null,
        tags: [...baseTags],
        time: row.time,
        ...(row.type === 'transfer' ? { toWalletId } : {}),
        ...(row.type === 'buy' || row.type === 'sell' ? { assetId, quantity } : {}),
      };

      const meta: CaptureMeta = {
        source: 'sheet',
        templateId: null,
        trusted: true,
        explicitFields: true,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: mKey,
        clue: memGuess?.clue ?? null,
        needsAmount: false,
        importId: importRow.id,
        sheet: {
          wallet: trimmedWallet || null,
          toWallet: row.toWallet?.trim() || null,
          category: row.category?.trim() || null,
          asset: row.asset?.trim() || null,
          ...(row.quantity?.trim() ? { quantity: row.quantity.trim() } : {}),
        },
        ...(row.warnings.length > 0 ? { warnings: row.warnings } : {}),
      };

      const itemId = newId();
      const matches = findDuplicateMatches(row, walletId, toWalletId, assetId, ctx);
      const seenFlagKeys = new Set<string>();
      for (const m of matches) {
        const fk = `${m.kind}:${m.id}`;
        if (seenFlagKeys.has(fk)) continue;
        seenFlagKeys.add(fk);
        flagInserts.push({
          itemId,
          matchKind: m.kind,
          matchId: m.id,
          createdAt: nowIsoStr,
        });
      }

      plannedInserts.push({
        id: itemId,
        userId: user.id,
        refKey,
        dueOn: row.date,
        draft: JSON.stringify(draft),
        meta: JSON.stringify(meta),
        createdOn,
      });

      linkInserts.push({
        importId: importRow.id,
        itemId,
        refKey,
        userId: user.id,
      });

      batchItems.push({
        transactionId: itemId,
        note: trimmedDesc,
        amount: row.amount,
        currency: row.currency as CurrencyCode,
      });

      // Add to waitingItems so subsequent rows in this same part detect within-file likely duplicates
      ctx.waitingItems.push({ id: itemId, draft });
    }

    const sent = plannedInserts.length;
    const nextStatus = input.last ? 'done' : 'sending';

    const writeStmts: BatchItem<'sqlite'>[] = [
      ...insertWalletsStmts(db, user.id, newWalletsToCreate, nowIsoStr),
      ...insertCategoriesStmts(db, user.id, newCategoriesToCreate, nowIsoStr),
      ...insertAssetsStmts(db, user.id, newAssetsToCreate, nowIsoStr),
      ...upsertImportNamesStmts(db, user.id, nameUpserts, nowIsoStr),
      ...insertImportItemsStmts(db, plannedInserts, linkInserts, flagInserts),
      ...allowanceStmts(db, user.id, sent, now),
      db
        .update(personalImports)
        .set({
          sentCount: sql`${personalImports.sentCount} + ${sent}`,
          status: nextStatus,
          updatedAt: nowIsoStr,
        })
        .where(
          and(eq(personalImports.id, importRow.id), eq(personalImports.userId, user.id)),
        ) as unknown as BatchItem<'sqlite'>,
      ...(sent > 0
        ? [
            personalBatchActivityStmt(db, {
              userId: user.id,
              action: 'batch_added',
              origin: 'import',
              batchRef: `import:${importRow.id}`,
              details: { batch: buildBatchSnapshot(batchItems, importRow.provider) },
              device: c.get('deviceHash') ?? null,
              now: nowIsoStr,
            }),
          ]
        : []),
    ];

    await db.batch(writeStmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const counts = await loadImportItemCounts(db, user.id, importRow.id);
    const updatedRow: typeof personalImports.$inferSelect = {
      ...importRow,
      sentCount: importRow.sentCount + sent,
      status: nextStatus,
      updatedAt: nowIsoStr,
    };

    const result: ImportRowsResult = {
      sent,
      skippedSeen,
      import: toImportView(updatedRow, counts),
    };

    return c.json(result, 200);
  });

  app.post('/me/personal/imports/:id/assign', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const importId = c.req.param('id');
    const input = validateAssignInput(await parseJson<unknown>(c));
    const db = getDb(c.env);
    const nowIsoStr = nowIso();

    const rawKey = input.nameKey;
    const targetNameKey =
      input.kind === 'category' && (rawKey.startsWith('expense:') || rawKey.startsWith('income:'))
        ? nameKey(rawKey.slice(rawKey.indexOf(':') + 1))
        : nameKey(rawKey);
    if (!targetNameKey) {
      throw new ApiError('VALIDATION', 422, 'Invalid nameKey');
    }

    const [importRow, walletTarget, categoryTarget, assetTarget, waitingRows] = await Promise.all([
      db
        .select({ id: personalImports.id })
        .from(personalImports)
        .where(and(eq(personalImports.id, importId), eq(personalImports.userId, user.id)))
        .get(),
      input.kind === 'wallet' || input.kind === 'to_wallet'
        ? db
            .select({ id: personalWallets.id })
            .from(personalWallets)
            .leftJoin(
              personalWalletSettings,
              eq(personalWalletSettings.walletId, personalWallets.id),
            )
            .where(
              and(
                eq(personalWallets.id, input.targetId),
                eq(personalWallets.userId, user.id),
                isNull(personalWalletSettings.archivedAt),
              ),
            )
            .get()
        : Promise.resolve(undefined),
      input.kind === 'category'
        ? db
            .select({ id: personalCategories.id, type: personalCategories.type })
            .from(personalCategories)
            .where(
              and(
                eq(personalCategories.id, input.targetId),
                eq(personalCategories.userId, user.id),
                eq(personalCategories.hidden, 0),
              ),
            )
            .get()
        : Promise.resolve(undefined),
      input.kind === 'asset'
        ? db
            .select({ id: personalAssets.id, decimals: personalAssets.decimals })
            .from(personalAssets)
            .where(
              and(
                eq(personalAssets.id, input.targetId),
                eq(personalAssets.userId, user.id),
                eq(personalAssets.hidden, 0),
              ),
            )
            .get()
        : Promise.resolve(undefined),
      db
        .select({
          id: personalPlannedItems.id,
          draft: personalPlannedItems.draft,
          meta: personalPlannedItems.meta,
        })
        .from(personalImportItems)
        .innerJoin(personalPlannedItems, eq(personalPlannedItems.id, personalImportItems.itemId))
        .where(
          and(
            eq(personalImportItems.importId, importId),
            eq(personalImportItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        )
        .all(),
    ]);

    if (!importRow) {
      throw new ApiError('NOT_FOUND', 404, 'Import not found');
    }
    if ((input.kind === 'wallet' || input.kind === 'to_wallet') && !walletTarget) {
      throw new ApiError('VALIDATION', 422, 'Unknown wallet targetId');
    }
    if (input.kind === 'category' && !categoryTarget) {
      throw new ApiError('VALIDATION', 422, 'Unknown category targetId');
    }
    if (input.kind === 'asset' && !assetTarget) {
      throw new ApiError('VALIDATION', 422, 'Unknown asset targetId');
    }

    const matchingIds: string[] = [];
    const assetQtyUpdates: { id: string; quantity: number }[] = [];
    for (const row of waitingRows) {
      if (!row.draft || !row.meta) continue;
      let draft: CaptureDraft;
      let meta: CaptureMeta;
      try {
        draft = JSON.parse(row.draft) as CaptureDraft;
        meta = JSON.parse(row.meta) as CaptureMeta;
      } catch {
        continue;
      }
      const sheet = meta.sheet;
      if (!sheet) continue;

      if (input.kind === 'wallet') {
        if (!draft.walletId && sheet.wallet && nameKey(sheet.wallet) === targetNameKey) {
          matchingIds.push(row.id);
        }
      } else if (input.kind === 'to_wallet') {
        if (
          draft.type === 'transfer' &&
          !draft.toWalletId &&
          sheet.toWallet &&
          nameKey(sheet.toWallet) === targetNameKey
        ) {
          matchingIds.push(row.id);
        }
      } else if (input.kind === 'category') {
        if (
          draft.type === categoryTarget!.type &&
          !draft.categoryId &&
          sheet.category &&
          nameKey(sheet.category) === targetNameKey
        ) {
          matchingIds.push(row.id);
        }
      } else if (input.kind === 'asset') {
        if (
          (draft.type === 'buy' || draft.type === 'sell') &&
          !draft.assetId &&
          sheet.asset &&
          nameKey(sheet.asset) === targetNameKey
        ) {
          const parsedQty =
            draft.quantity == null && sheet.quantity
              ? parseImportQuantity(sheet.quantity, assetTarget!.decimals)
              : null;
          if (parsedQty !== null) {
            assetQtyUpdates.push({ id: row.id, quantity: parsedQty });
          } else {
            matchingIds.push(row.id);
          }
        }
      }
    }

    const jsonPath =
      input.kind === 'wallet'
        ? '$.walletId'
        : input.kind === 'to_wallet'
          ? '$.toWalletId'
          : input.kind === 'asset'
            ? '$.assetId'
            : '$.categoryId';

    const nameUpserts: ImportNameUpsert[] =
      input.kind === 'asset'
        ? []
        : input.kind === 'category'
          ? [
              {
                kind: 'category',
                nameKey: `${categoryTarget!.type}:${targetNameKey}`,
                targetId: input.targetId,
              },
            ]
          : [
              {
                kind: 'wallet',
                nameKey: targetNameKey,
                targetId: input.targetId,
              },
            ];

    const stmts: BatchItem<'sqlite'>[] = [
      ...chunk(matchingIds, IN_CHUNK_SIZE).map(
        (ids) =>
          db
            .update(personalPlannedItems)
            .set({
              draft: sql`json_set(${personalPlannedItems.draft}, ${jsonPath}, ${input.targetId})`,
            })
            .where(
              and(
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.status, 'waiting'),
                inArray(personalPlannedItems.id, ids),
              ),
            ) as unknown as BatchItem<'sqlite'>,
      ),
      ...assetQtyUpdates.map(
        (u) =>
          db
            .update(personalPlannedItems)
            .set({
              draft: sql`json_set(${personalPlannedItems.draft}, '$.assetId', ${input.targetId}, '$.quantity', ${u.quantity})`,
            })
            .where(
              and(
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.status, 'waiting'),
                eq(personalPlannedItems.id, u.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
      ),
      ...upsertImportNamesStmts(db, user.id, nameUpserts, nowIsoStr),
    ];

    if (stmts.length > 0) {
      await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    }

    const result: ImportAssignResult = {
      updated: matchingIds.length + assetQtyUpdates.length,
    };
    return c.json(result, 200);
  });

  app.get('/me/personal/imports', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const result = await listUserImports(db, user.id);
    return c.json(result, 200);
  });

  app.get('/me/personal/imports/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const importId = c.req.param('id');
    const db = getDb(c.env);
    const detail = await getImportDetail(db, user.id, importId);
    return c.json(detail, 200);
  });

  app.post('/me/personal/imports/:id/undo', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const importId = c.req.param('id');
    const db = getDb(c.env);
    const body = await c.req.json<{ reviewedPaymentIds?: unknown }>().catch(() => null);
    const reviewedPaymentIds = body?.reviewedPaymentIds ?? [];
    if (!Array.isArray(reviewedPaymentIds) || reviewedPaymentIds.some(id => typeof id !== 'string')) {
      throw new ApiError('VALIDATION', 422, 'Invalid payment list');
    }
    const result = await undoImportStep(db, user.id, importId, {
      device: c.get('deviceHash') ?? null,
      reviewedPaymentIds,
    }).catch(error => {
      if (isDbError(error, 'NOT NULL constraint failed: personal_imports.updated_at')) {
        throw new ApiError('CONFLICT', 409, 'Review new payments before undoing.', { paymentsChanged: true });
      }
      throw error;
    });
    return c.json(result, 200);
  });

  return app;
}
