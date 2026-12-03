import { Hono } from 'hono';
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalAssets,
  personalCaptureAccounts,
  personalCaptureSeen,
  personalCategories,
  personalImportMappings,
  personalImportNames,
  personalPlannedItems,
  personalTransactionFx,
  personalTransactions,
  personalWalletOptions,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import {
  foldVi,
  isLikelyDuplicate,
  nameKey,
  type CaptureDraft,
  type DupCandidate,
  type ImportCheckInput,
  type ImportCheckResult,
  type ImportCheckRowResult,
  type ImportMapping,
  type ImportRow,
  type ImportRowType,
} from '@cc/core';
import { loadGroupRows } from './groupShares';
import { allowanceLeft, computeImportRefKey } from './importWrite';
import { parseJson } from './validate';

const MAX_CHECK_ROWS = 200;
const IN_CHUNK_SIZE = 85;
const VALID_ROW_TYPES = new Set<ImportRowType>(['expense', 'income', 'transfer', 'buy', 'sell']);

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function normaliseTimeSec(time: string | null): string | null {
  if (!time) return null;
  const trimmed = time.trim();
  if (!trimmed) return null;
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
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
  if (!Array.isArray(body.rows)) {
    throw new ApiError('VALIDATION', 422, 'rows must be an array');
  }
  if (body.rows.length > MAX_CHECK_ROWS) {
    throw new ApiError('TOO_LARGE', 413, `At most ${MAX_CHECK_ROWS} rows per check request`);
  }

  for (const r of body.rows) {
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

  return {
    provider: body.provider,
    headerFingerprint: body.headerFingerprint,
    rows: body.rows as ImportRow[],
  };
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
    const uniqueRefKeys = Array.from(new Set(rowRefKeys));
    const refChunks = chunk(uniqueRefKeys, IN_CHUNK_SIZE);

    let minDate = input.rows[0]!.date;
    let maxDate = input.rows[0]!.date;
    const nonVndCurrencies = new Set<string>();
    for (const r of input.rows) {
      if (r.date < minDate) minDate = r.date;
      if (r.date > maxDate) maxDate = r.date;
      if (r.currency !== 'VND') nonVndCurrencies.add(r.currency);
    }
    const fromDate = addDaysYmd(minDate, -2);
    const toDate = addDaysYmd(maxDate, 2);

    const [
      plannedChunks,
      seenChunks,
      nameRows,
      walletRows,
      captureAccountRows,
      categoryRows,
      assetRows,
      allowance,
      txRows,
      fxRows,
      groupRows,
    ] = await Promise.all([
      Promise.all(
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
                eq(personalPlannedItems.userId, user.id),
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
      ),
      Promise.all(
        refChunks.map((keys) =>
          db
            .select({ refKey: personalCaptureSeen.refKey })
            .from(personalCaptureSeen)
            .where(
              and(
                eq(personalCaptureSeen.userId, user.id),
                inArray(personalCaptureSeen.refKey, keys),
              ),
            )
            .all(),
        ),
      ),
      db
        .select({
          kind: personalImportNames.kind,
          nameKey: personalImportNames.nameKey,
          targetId: personalImportNames.targetId,
        })
        .from(personalImportNames)
        .where(eq(personalImportNames.userId, user.id))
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
            eq(personalWallets.userId, user.id),
            isNull(personalWalletSettings.archivedAt),
          ),
        )
        .orderBy(
          sql`coalesce(${personalWalletSettings.sortOrder}, 0) asc`,
          asc(personalWallets.createdAt),
        )
        .all(),
      db
        .select({
          source: personalCaptureAccounts.source,
          last4: personalCaptureAccounts.last4,
          walletId: personalCaptureAccounts.walletId,
        })
        .from(personalCaptureAccounts)
        .where(eq(personalCaptureAccounts.userId, user.id))
        .all(),
      db
        .select({
          id: personalCategories.id,
          type: personalCategories.type,
          name: personalCategories.name,
        })
        .from(personalCategories)
        .where(and(eq(personalCategories.userId, user.id), eq(personalCategories.hidden, 0)))
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
        })
        .from(personalAssets)
        .where(and(eq(personalAssets.userId, user.id), eq(personalAssets.hidden, 0)))
        .all(),
      allowanceLeft(db, user.id, now),
      db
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
            eq(personalTransactions.userId, user.id),
            gte(personalTransactions.date, fromDate),
            lte(personalTransactions.date, toDate),
          ),
        )
        .all(),
      nonVndCurrencies.size > 0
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
                eq(personalTransactionFx.userId, user.id),
                inArray(personalTransactionFx.currency, [...nonVndCurrencies]),
                gte(personalTransactions.date, fromDate),
                lte(personalTransactions.date, toDate),
              ),
            )
            .all()
        : Promise.resolve([] as TxRow[]),
      loadGroupRows(db, user.id, { from: fromDate, to: toDate }),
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

    // Active wallets & suggestion lookup tables
    const activeWalletById = new Map(walletRows.map((w) => [w.id, w]));
    const walletsByBankCode = new Map<string, typeof walletRows>();
    const walletsByNameKey = new Map<string, typeof walletRows>();
    for (const w of walletRows) {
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
    for (const acc of captureAccountRows) {
      if (!activeWalletById.has(acc.walletId)) continue;
      const list = captureAccountsByLast4.get(acc.last4) ?? [];
      list.push({ source: acc.source, walletId: acc.walletId });
      captureAccountsByLast4.set(acc.last4, list);
    }

    const activeCategoryById = new Map(categoryRows.map((cat) => [cat.id, cat]));
    const categoryByTypeAndFolded = new Map<string, string>();
    for (const cat of categoryRows) {
      const key = `${cat.type}:${foldVi(cat.name).toLowerCase()}`;
      if (!categoryByTypeAndFolded.has(key)) {
        categoryByTypeAndFolded.set(key, cat.id);
      }
    }

    const assetByLowerName = new Map(
      assetRows.map((a) => [a.name.trim().toLowerCase(), a]),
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

    const suggestWalletId = (wk: string): string | null => {
      const bankCode = wk.split(' ')[0] ?? '';
      const last4Match = /\b(\d{4})$/.exec(wk);
      if (last4Match) {
        const accounts = captureAccountsByLast4.get(last4Match[1]!) ?? [];
        if (accounts.length > 0) {
          const matchingBank = bankCode
            ? accounts.filter((acc) => {
                const w = activeWalletById.get(acc.walletId);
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
      return rememberedWallets.get(wk) ?? suggestWalletId(wk);
    };

    // Pre-index transfer_in legs by transferId so transfer-vs-transfer checks both wallets
    const transferInByTransferId = new Map<string, TxRow>();
    for (const tx of txRows) {
      if (tx.type === 'transfer_in' && tx.transferId) {
        transferInByTransferId.set(tx.transferId, tx);
      }
    }

    const allTxCandidates: TxRow[] = [...txRows, ...fxRows];

    const findDuplicate = (
      row: ImportRow,
      walletId: string | null,
      toWalletId: string | null,
      assetId: string | null,
    ): ImportCheckRowResult['duplicateOf'] | undefined => {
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

      // 1. Confirmed transactions: prefer non-conflict match over conflict match
      let conflictMatch: ImportCheckRowResult['duplicateOf'] | undefined;
      for (const tx of allTxCandidates) {
        if (row.type === 'expense') {
          if (tx.type !== 'expense') continue;
          if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
            return { kind: 'transaction', id: tx.id, conflict: false };
          }
        } else if (row.type === 'income') {
          if (tx.type !== 'income') continue;
          if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
            return { kind: 'transaction', id: tx.id, conflict: false };
          }
        } else if (row.type === 'transfer') {
          if (tx.type === 'transfer_out') {
            if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
              const pair = tx.transferId ? transferInByTransferId.get(tx.transferId) : undefined;
              if (toWalletId === null || !pair || pair.walletId === toWalletId) {
                return { kind: 'transaction', id: tx.id, conflict: false };
              }
            }
          } else if (tx.type === 'expense' && !conflictMatch) {
            if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
              conflictMatch = { kind: 'transaction', id: tx.id, conflict: true };
            }
          } else if (
            tx.type === 'income' &&
            !conflictMatch &&
            destItem !== null &&
            (toWalletId !== null || (row.toWallet !== null && row.toWallet.trim() !== ''))
          ) {
            if (isLikelyDuplicate(destItem, buildTxCand(tx, 'in'))) {
              conflictMatch = { kind: 'transaction', id: tx.id, conflict: true };
            }
          }
        } else if (row.type === 'buy') {
          if (tx.type === 'buy') {
            const assetMatches =
              assetId === null || tx.assetId === null || assetId === tx.assetId;
            if (assetMatches && isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
              return { kind: 'transaction', id: tx.id, conflict: false };
            }
          } else if (tx.type === 'expense' && !conflictMatch) {
            if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'out'))) {
              conflictMatch = { kind: 'transaction', id: tx.id, conflict: true };
            }
          }
        } else if (row.type === 'sell') {
          if (tx.type === 'sell') {
            const assetMatches =
              assetId === null || tx.assetId === null || assetId === tx.assetId;
            if (assetMatches && isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
              return { kind: 'transaction', id: tx.id, conflict: false };
            }
          } else if (tx.type === 'income' && !conflictMatch) {
            if (isLikelyDuplicate(primaryItem, buildTxCand(tx, 'in'))) {
              conflictMatch = { kind: 'transaction', id: tx.id, conflict: true };
            }
          }
        }
      }

      if (conflictMatch) {
        return conflictMatch;
      }

      // 2. Waiting capture items
      for (const w of waitingItems) {
        const wDir: 'out' | 'in' =
          w.draft.type === 'income' || w.draft.type === 'sell' ? 'in' : 'out';
        const cand: DupCandidate = {
          kind: 'item',
          id: w.id,
          amount: w.draft.amount!,
          currency: w.draft.currency ?? 'VND',
          walletId: w.draft.walletId,
          at: w.draft.occurredAt,
          hasTime: Boolean(w.draft.time) || w.draft.occurredAt.includes('T'),
          direction: wDir,
        };
        if (isLikelyDuplicate(primaryItem, cand)) {
          return { kind: 'item', id: w.id, conflict: false };
        }
      }

      // 3. Group expenses and group payments (received and made)
      for (const g of groupRows) {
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
            return { kind: 'group_expense', id: g.rootId, conflict: false };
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
          if (isLikelyDuplicate(primaryItem, cand)) {
            return { kind: 'group_payment', id: g.rootId, conflict: false };
          }
          if (destItem !== null && !g.iPaid && isLikelyDuplicate(destItem, cand)) {
            return { kind: 'group_payment', id: g.rootId, conflict: false };
          }
        }
      }

      return undefined;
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

      if (existingRefKeys.has(refKey)) {
        rowResults.push({ line: row.line, status: 'seen', refKey });
        continue;
      }

      // Collect unknowns for rows that will be imported
      const trimmedWallet = row.wallet?.trim() ?? '';
      let walletKey: string | null = null;
      if (!trimmedWallet) {
        noWalletCount++;
      } else {
        walletKey = nameKey(trimmedWallet);
        if (!rememberedWallets.has(walletKey)) {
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
          if (!rememberedWallets.has(toKey) && toKey !== walletKey) {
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
          if (!rememberedToWalletDefaults.has(walletKey)) {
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
        const rememberedTyped = rememberedCategories.get(typedKey);
        const rememberedPlain = rememberedCategories.get(ck);
        const plainMatchesType =
          rememberedPlain !== undefined &&
          activeCategoryById.get(rememberedPlain)?.type === row.type;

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
        if (!assetByLowerName.has(lowerAsset)) {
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
              ? (rememberedToWalletDefaults.get(walletKey) ?? null)
              : null
          : null;
      const assetId =
        (row.type === 'buy' || row.type === 'sell') && row.asset?.trim()
          ? (assetByLowerName.get(row.asset.trim().toLowerCase())?.id ?? null)
          : null;

      const dup = findDuplicate(row, walletId, toWalletId, assetId);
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

  return app;
}
