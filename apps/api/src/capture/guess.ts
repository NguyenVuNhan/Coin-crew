import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalCaptureAccounts,
  personalCaptureFlags,
  personalMerchantMemory,
  personalPlannedItems,
  personalTransactionFx,
  personalTransactions,
  personalWalletOptions,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import {
  BANK_APPS,
  BANKS,
  foldVi,
  guessFromMemory,
  isLikelyDuplicate,
  timeBucket,
  vnDate,
  type CaptureDraft,
  type CaptureMeta,
  type DupCandidate,
  type GroupRow,
  type MemoryRow,
  type TimeBucket,
} from '@cc/core';
import { loadGroupRows } from '../personal/groupShares';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface ActiveWalletRow {
  id: string;
  name: string;
  currency: string;
  linkedBankCode: string | null;
}

export interface GuessCaptureFieldsArgs {
  userId: string;
  source: string;
  accountLast4: string | null;
  merchantKey: string | null;
  bucket: TimeBucket | null;
  wallets: ActiveWalletRow[];
  walletHint?: string | null;
}

export interface CaptureGuessResult {
  walletId: string | null;
  categoryId: string | null;
  clue: CaptureMeta['clue'];
}

export interface MatchedDuplicateFlag {
  matchKind: DupCandidate['kind'];
  matchId: string;
}

export interface WaitingCaptureRow {
  id: string;
  status: string;
  dueOn?: string;
  draft: string | null;
}

export interface FindCaptureDuplicatesArgs {
  userId: string;
  amount: number | null;
  currency: string | null;
  direction: 'out' | 'in' | null;
  notPayment: boolean;
  walletId: string | null;
  occurredAtIso: string;
  dueOn: string;
  itemVnTime: string;
  hasTime: boolean;
  wallets: ActiveWalletRow[];
  /**
   * Pre-loaded waiting capture rows covering [from, to].
   * When provided and covering [dupFrom, dupTo], skips an extra query to personal_planned_items.
   */
  preloadedWaiting?: {
    from: string;
    to: string;
    rows: WaitingCaptureRow[];
  };
  /** Exclude this planned item ID from waiting-item duplicate checks (e.g. self when re-checking). */
  excludeItemId?: string;
}

interface TxDupRow {
  id: string;
  walletId: string;
  type?: string;
  amount: number;
  currency: string;
  date: string;
  time: string | null;
}

export function vnTimeHHMM(d: Date): string {
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${String(vn.getUTCHours()).padStart(2, '0')}:${String(vn.getUTCMinutes()).padStart(2, '0')}`;
}

export function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function bankCodeFromSource(source: string): string | null {
  const s = source.trim().toLowerCase();
  if (!s) return null;

  if (s.startsWith('android:')) {
    const pkg = s.slice('android:'.length);
    const appMatch = BANK_APPS.android.find(
      (a) => a.appId.toLowerCase() === pkg,
    );
    if (appMatch?.bankCode) {
      return appMatch.bankCode.toUpperCase();
    }
    const bankMatch = BANKS.find((b) => {
      const code = b.code.toLowerCase();
      return pkg === code || pkg.endsWith(`.${code}`);
    });
    if (bankMatch) {
      return bankMatch.code.toUpperCase();
    }
  }

  const direct = BANKS.find(
    (b) => b.code.toLowerCase() === s || b.shortName.toLowerCase() === s,
  );
  return direct ? direct.code.toUpperCase() : null;
}

function matchWalletHint(
  hint: string,
  wallets: { id: string; name: string }[],
): string | null {
  const foldedHint = foldVi(hint.trim());
  if (!foldedHint) return null;

  const exact = wallets.find((w) => foldVi(w.name) === foldedHint);
  if (exact) return exact.id;

  const partial = wallets.find((w) => {
    const fn = foldVi(w.name);
    return fn.includes(foldedHint) || foldedHint.includes(fn);
  });
  return partial ? partial.id : null;
}

export async function loadActiveWallets(
  db: Db,
  userId: string,
): Promise<ActiveWalletRow[]> {
  return db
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
    .all();
}

function resolveCaptureGuess(args: {
  source: string;
  merchantKey: string | null;
  bucket: TimeBucket | null;
  wallets: ActiveWalletRow[];
  walletHint?: string | null;
  accountWalletId: string | null;
  memoryRows: {
    bucket: TimeBucket;
    categoryId: string | null;
    walletId: string | null;
    count: number;
  }[];
}): CaptureGuessResult {
  const { source, merchantKey: mKey, bucket, wallets, walletHint, accountWalletId, memoryRows } = args;

  const memInput: MemoryRow[] = memoryRows.map((r) => ({
    bucket: r.bucket,
    categoryId: r.categoryId || null,
    walletId: r.walletId || null,
    count: r.count,
  }));
  const memGuess = mKey !== null ? guessFromMemory(memInput, bucket) : null;

  const activeWalletIds = new Set(wallets.map((w) => w.id));
  let guessedWalletId: string | null = null;

  if (typeof walletHint === 'string' && walletHint.trim().length > 0) {
    guessedWalletId = matchWalletHint(walletHint, wallets);
  }
  if (
    guessedWalletId === null &&
    accountWalletId !== null &&
    activeWalletIds.has(accountWalletId)
  ) {
    guessedWalletId = accountWalletId;
  }
  if (guessedWalletId === null) {
    const bankCode = bankCodeFromSource(source);
    if (bankCode) {
      const linked = wallets.find(
        (w) => w.linkedBankCode?.toUpperCase() === bankCode,
      );
      if (linked) {
        guessedWalletId = linked.id;
      }
    }
  }
  if (
    guessedWalletId === null &&
    memGuess?.walletId &&
    activeWalletIds.has(memGuess.walletId)
  ) {
    guessedWalletId = memGuess.walletId;
  }

  return {
    walletId: guessedWalletId,
    categoryId: memGuess?.categoryId ?? null,
    clue: memGuess?.clue ?? null,
  };
}

/**
 * Guess wallet (walletHint -> account hint -> linked bank -> merchant memory)
 * and category + clue (merchant memory) for a capture item.
 */
export async function guessCaptureFields(
  db: Db,
  args: GuessCaptureFieldsArgs,
): Promise<CaptureGuessResult> {
  const { userId, source, accountLast4, merchantKey: mKey, bucket, wallets, walletHint } = args;

  const [accountHintRow, memoryRows] = await Promise.all([
    accountLast4 !== null
      ? db
          .select({ walletId: personalCaptureAccounts.walletId })
          .from(personalCaptureAccounts)
          .where(
            and(
              eq(personalCaptureAccounts.userId, userId),
              eq(personalCaptureAccounts.source, source),
              eq(personalCaptureAccounts.last4, accountLast4),
            ),
          )
          .get()
      : Promise.resolve(undefined),
    mKey !== null
      ? db
          .select({
            bucket: personalMerchantMemory.bucket,
            categoryId: personalMerchantMemory.categoryId,
            walletId: personalMerchantMemory.walletId,
            count: personalMerchantMemory.count,
          })
          .from(personalMerchantMemory)
          .where(
            and(
              eq(personalMerchantMemory.userId, userId),
              eq(personalMerchantMemory.merchantKey, mKey),
            ),
          )
          .all()
      : Promise.resolve([]),
  ]);

  return resolveCaptureGuess({
    source,
    merchantKey: mKey,
    bucket,
    wallets,
    walletHint,
    accountWalletId: accountHintRow?.walletId ?? null,
    memoryRows,
  });
}

function matchCaptureDuplicates(args: {
  amount: number;
  captureCurrency: string;
  direction: 'out' | 'in';
  walletId: string | null;
  occurredAtIso: string;
  dupFrom: string;
  dupTo: string;
  itemVnTime: string;
  hasTime: boolean;
  txCandidates: TxDupRow[];
  fxCandidates: TxDupRow[];
  waitingRows: WaitingCaptureRow[];
  groupRows: GroupRow[];
  excludeItemId?: string;
}): MatchedDuplicateFlag[] {
  const {
    amount,
    captureCurrency,
    direction,
    walletId,
    occurredAtIso,
    dupFrom,
    dupTo,
    itemVnTime,
    hasTime,
    txCandidates,
    fxCandidates,
    waitingRows,
    groupRows,
    excludeItemId,
  } = args;

  const txType = direction === 'out' ? 'expense' : 'income';
  const matchedFlags: MatchedDuplicateFlag[] = [];
  const itemCandidate: Omit<DupCandidate, 'kind' | 'id'> = {
    amount,
    currency: captureCurrency,
    walletId,
    at: occurredAtIso,
    hasTime,
    direction,
  };

  const seenMatchedTxIds = new Set<string>();
  for (const tx of [...txCandidates, ...fxCandidates]) {
    if (seenMatchedTxIds.has(tx.id)) continue;
    if (tx.type !== undefined && tx.type !== txType) continue;
    if (tx.amount !== amount) continue;
    if (tx.date < dupFrom || tx.date > dupTo) continue;
    const txHasTime = tx.time !== null && tx.time.trim().length > 0;
    const timeStr = txHasTime
      ? tx.time!.trim().length === 5
        ? `${tx.time!.trim()}:00`
        : tx.time!.trim()
      : `${itemVnTime}:00`;
    const cand: DupCandidate = {
      kind: 'transaction',
      id: tx.id,
      amount: tx.amount,
      currency: tx.currency,
      walletId: tx.walletId,
      at: `${tx.date}T${timeStr}+07:00`,
      hasTime: txHasTime,
      direction,
    };
    if (isLikelyDuplicate(itemCandidate, cand)) {
      seenMatchedTxIds.add(tx.id);
      matchedFlags.push({ matchKind: 'transaction', matchId: tx.id });
    }
  }

  for (const w of waitingRows) {
    if (w.status !== 'waiting') continue;
    if (excludeItemId && w.id === excludeItemId) continue;
    if (w.dueOn !== undefined && (w.dueOn < dupFrom || w.dueOn > dupTo)) continue;
    if (!w.draft) continue;
    let wDraft: CaptureDraft;
    try {
      wDraft = JSON.parse(w.draft) as CaptureDraft;
    } catch {
      continue;
    }
    if (wDraft.amount === null || wDraft.type === null) continue;
    const cand: DupCandidate = {
      kind: 'item',
      id: w.id,
      amount: wDraft.amount,
      currency: wDraft.currency ?? 'VND',
      walletId: wDraft.walletId,
      at: wDraft.occurredAt,
      hasTime: true,
      direction: wDraft.type === 'expense' ? 'out' : 'in',
    };
    if (isLikelyDuplicate(itemCandidate, cand)) {
      matchedFlags.push({ matchKind: 'item', matchId: w.id });
    }
  }

  for (const g of groupRows) {
    if (g.date < dupFrom || g.date > dupTo) continue;
    if (g.source === 'expense' && g.iPaid) {
      const cand: DupCandidate = {
        kind: 'group_expense',
        id: g.rootId,
        amount: g.total,
        currency: 'VND',
        walletId: g.link?.walletId ?? null,
        at: `${g.date}T${itemVnTime}:00+07:00`,
        hasTime: false,
        direction: 'out',
      };
      if (isLikelyDuplicate(itemCandidate, cand)) {
        matchedFlags.push({ matchKind: 'group_expense', matchId: g.rootId });
      }
    } else if (g.source === 'payment') {
      const cand: DupCandidate = {
        kind: 'group_payment',
        id: g.rootId,
        amount: g.total,
        currency: 'VND',
        walletId: g.link?.walletId ?? null,
        at: `${g.date}T${itemVnTime}:00+07:00`,
        hasTime: false,
        direction: g.iPaid ? 'out' : 'in',
      };
      if (isLikelyDuplicate(itemCandidate, cand)) {
        matchedFlags.push({ matchKind: 'group_payment', matchId: g.rootId });
      }
    }
  }

  return matchedFlags;
}

/**
 * Find duplicate candidates across confirmed personal transactions (including FX),
 * waiting capture items, and group expenses/payments.
 */
export async function findCaptureDuplicates(
  db: Db,
  args: FindCaptureDuplicatesArgs,
): Promise<MatchedDuplicateFlag[]> {
  const {
    userId,
    amount,
    currency,
    direction,
    notPayment,
    walletId,
    occurredAtIso,
    dueOn,
    itemVnTime,
    hasTime,
    wallets,
    preloadedWaiting,
    excludeItemId,
  } = args;

  if (amount === null || direction === null || notPayment) {
    return [];
  }

  const dupFrom = addDaysYmd(dueOn, -2);
  const dupTo = addDaysYmd(dueOn, 2);
  const txType = direction === 'out' ? 'expense' : 'income';
  const needWaitingQuery =
    !preloadedWaiting || dupFrom < preloadedWaiting.from || dupTo > preloadedWaiting.to;
  const captureCurrency = currency ?? 'VND';
  const walletCurrency = walletId
    ? (wallets.find((w) => w.id === walletId)?.currency ?? null)
    : null;
  const needFxDupQuery =
    walletCurrency !== null
      ? captureCurrency !== walletCurrency
      : captureCurrency !== 'VND';

  const [txCandidates, fxCandidates, extraWaitingRows, groupRows] = await Promise.all([
    db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        amount: personalTransactions.amount,
        date: personalTransactions.date,
        time: personalTransactions.time,
        currency: personalWallets.currency,
      })
      .from(personalTransactions)
      .innerJoin(
        personalWallets,
        eq(personalWallets.id, personalTransactions.walletId),
      )
      .where(
        and(
          eq(personalTransactions.userId, userId),
          eq(personalTransactions.type, txType),
          eq(personalTransactions.amount, amount),
          gte(personalTransactions.date, dupFrom),
          lte(personalTransactions.date, dupTo),
        ),
      )
      .all(),
    needFxDupQuery
      ? db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            amount: personalTransactionFx.amount,
            currency: personalTransactionFx.currency,
            date: personalTransactions.date,
            time: personalTransactions.time,
          })
          .from(personalTransactionFx)
          .innerJoin(
            personalTransactions,
            eq(personalTransactions.id, personalTransactionFx.transactionId),
          )
          .where(
            and(
              eq(personalTransactionFx.userId, userId),
              eq(personalTransactionFx.currency, captureCurrency),
              eq(personalTransactionFx.amount, amount),
              eq(personalTransactions.type, txType),
              gte(personalTransactions.date, dupFrom),
              lte(personalTransactions.date, dupTo),
            ),
          )
          .all()
      : Promise.resolve([]),
    needWaitingQuery
      ? db
          .select({
            id: personalPlannedItems.id,
            status: personalPlannedItems.status,
            draft: personalPlannedItems.draft,
          })
          .from(personalPlannedItems)
          .where(
            and(
              eq(personalPlannedItems.userId, userId),
              eq(personalPlannedItems.kind, 'capture'),
              eq(personalPlannedItems.status, 'waiting'),
              gte(personalPlannedItems.dueOn, dupFrom),
              lte(personalPlannedItems.dueOn, dupTo),
            ),
          )
          .all()
      : Promise.resolve(null),
    loadGroupRows(db, userId, { from: dupFrom, to: dupTo }),
  ]);

  return matchCaptureDuplicates({
    amount,
    captureCurrency,
    direction,
    walletId,
    occurredAtIso,
    dupFrom,
    dupTo,
    itemVnTime,
    hasTime,
    txCandidates,
    fxCandidates,
    waitingRows: extraWaitingRows ?? preloadedWaiting!.rows,
    groupRows,
    excludeItemId,
  });
}

export interface BatchEnrichItem<TMeta extends CaptureMeta = CaptureMeta> {
  itemId: string;
  draft: CaptureDraft;
  meta: TMeta;
}

export interface BatchEnrichedItem<TMeta extends CaptureMeta = CaptureMeta> {
  itemId: string;
  draft: CaptureDraft;
  meta: TMeta;
  dueOn: string;
  matchedFlags: MatchedDuplicateFlag[];
}

/**
 * Re-guess missing wallet/category/clue and compute duplicate flags for a batch of
 * capture items belonging to the same user (used after AI enrichment).
 * Batches D1 lookups per user to stay fast and within Workers subrequest limits.
 * Never overwrites a walletId or categoryId that is already set on the draft.
 */
export async function reguessAndFlagCaptureBatch<TMeta extends CaptureMeta>(
  db: Db,
  userId: string,
  items: BatchEnrichItem<TMeta>[],
  now: Date,
): Promise<BatchEnrichedItem<TMeta>[]> {
  if (items.length === 0) return [];

  const prepared = items.map((item) => {
    const occurredDate = new Date(item.draft.occurredAt);
    const validOccurred = !Number.isNaN(occurredDate.getTime());
    const effectiveDate = validOccurred ? occurredDate : now;
    const dueOn = vnDate(effectiveDate);
    const itemVnTime = vnTimeHHMM(effectiveDate);
    const hasTime =
      item.draft.time !== undefined
        ? Boolean(item.draft.time && item.draft.time.trim().length > 0)
        : validOccurred;
    const bucket = hasTime ? timeBucket(itemVnTime) : null;
    return {
      itemId: item.itemId,
      draft: { ...item.draft },
      meta: { ...item.meta },
      dueOn,
      itemVnTime,
      hasTime,
      bucket,
    };
  });

  const last4s = [
    ...new Set(
      prepared
        .filter((p) => p.draft.walletId === null && p.meta.accountLast4 !== null)
        .map((p) => p.meta.accountLast4!),
    ),
  ];
  const mKeys = [
    ...new Set(
      prepared
        .filter((p) => (p.draft.walletId === null || p.draft.categoryId === null) && p.meta.merchantKey !== null)
        .map((p) => p.meta.merchantKey!),
    ),
  ];

  const [wallets, accountRows, memoryRows] = await Promise.all([
    loadActiveWallets(db, userId),
    last4s.length > 0
      ? db
          .select({
            source: personalCaptureAccounts.source,
            last4: personalCaptureAccounts.last4,
            walletId: personalCaptureAccounts.walletId,
          })
          .from(personalCaptureAccounts)
          .where(
            and(
              eq(personalCaptureAccounts.userId, userId),
              inArray(personalCaptureAccounts.last4, last4s),
            ),
          )
          .all()
      : Promise.resolve([]),
    mKeys.length > 0
      ? db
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
              inArray(personalMerchantMemory.merchantKey, mKeys),
            ),
          )
          .all()
      : Promise.resolve([]),
  ]);

  const accountByKey = new Map<string, string>();
  for (const a of accountRows) {
    accountByKey.set(`${a.source}\0${a.last4}`, a.walletId);
  }
  const memoryByKey = new Map<string, typeof memoryRows>();
  for (const m of memoryRows) {
    const list = memoryByKey.get(m.merchantKey) ?? [];
    list.push(m);
    memoryByKey.set(m.merchantKey, list);
  }

  for (const p of prepared) {
    if (p.draft.walletId === null || p.draft.categoryId === null) {
      const accountWalletId =
        p.meta.accountLast4 !== null
          ? (accountByKey.get(`${p.meta.source}\0${p.meta.accountLast4}`) ?? null)
          : null;
      const itemMemory = p.meta.merchantKey !== null ? (memoryByKey.get(p.meta.merchantKey) ?? []) : [];
      const guess = resolveCaptureGuess({
        source: p.meta.source,
        merchantKey: p.meta.merchantKey,
        bucket: p.bucket,
        wallets,
        accountWalletId,
        memoryRows: itemMemory,
      });
      if (p.draft.walletId === null && guess.walletId !== null) {
        p.draft.walletId = guess.walletId;
      }
      if (p.draft.categoryId === null && guess.categoryId !== null) {
        p.draft.categoryId = guess.categoryId;
        if (p.meta.clue === null) {
          p.meta.clue = guess.clue;
        }
      }
    }
  }

  const walletCurrencyById = new Map(wallets.map((w) => [w.id, w.currency]));
  const dupEligible = prepared.filter(
    (p) =>
      p.draft.amount !== null &&
      (p.draft.type === 'expense' || p.draft.type === 'income') &&
      !p.meta.notPayment,
  );

  if (dupEligible.length === 0) {
    return prepared.map((p) => ({
      itemId: p.itemId,
      draft: p.draft,
      meta: p.meta,
      dueOn: p.dueOn,
      matchedFlags: [],
    }));
  }

  let minDupFrom = addDaysYmd(dupEligible[0]!.dueOn, -2);
  let maxDupTo = addDaysYmd(dupEligible[0]!.dueOn, 2);
  const amountSet = new Set<number>();
  const fxCurrencies = new Set<string>();

  for (const p of dupEligible) {
    const from = addDaysYmd(p.dueOn, -2);
    const to = addDaysYmd(p.dueOn, 2);
    if (from < minDupFrom) minDupFrom = from;
    if (to > maxDupTo) maxDupTo = to;
    amountSet.add(p.draft.amount!);
    const captureCurrency = p.draft.currency ?? 'VND';
    const walletCurrency = p.draft.walletId ? (walletCurrencyById.get(p.draft.walletId) ?? null) : null;
    const needFx = walletCurrency !== null ? captureCurrency !== walletCurrency : captureCurrency !== 'VND';
    if (needFx) {
      fxCurrencies.add(captureCurrency);
    }
  }

  const amounts = [...amountSet];
  const [txCandidates, fxCandidates, waitingRows, groupRows] = await Promise.all([
    db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
        amount: personalTransactions.amount,
        date: personalTransactions.date,
        time: personalTransactions.time,
        currency: personalWallets.currency,
      })
      .from(personalTransactions)
      .innerJoin(
        personalWallets,
        eq(personalWallets.id, personalTransactions.walletId),
      )
      .where(
        and(
          eq(personalTransactions.userId, userId),
          inArray(personalTransactions.amount, amounts),
          gte(personalTransactions.date, minDupFrom),
          lte(personalTransactions.date, maxDupTo),
        ),
      )
      .all(),
    fxCurrencies.size > 0
      ? db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            type: personalTransactions.type,
            amount: personalTransactionFx.amount,
            currency: personalTransactionFx.currency,
            date: personalTransactions.date,
            time: personalTransactions.time,
          })
          .from(personalTransactionFx)
          .innerJoin(
            personalTransactions,
            eq(personalTransactions.id, personalTransactionFx.transactionId),
          )
          .where(
            and(
              eq(personalTransactionFx.userId, userId),
              inArray(personalTransactionFx.currency, [...fxCurrencies]),
              inArray(personalTransactionFx.amount, amounts),
              gte(personalTransactions.date, minDupFrom),
              lte(personalTransactions.date, maxDupTo),
            ),
          )
          .all()
      : Promise.resolve([]),
    db
      .select({
        id: personalPlannedItems.id,
        status: personalPlannedItems.status,
        dueOn: personalPlannedItems.dueOn,
        draft: personalPlannedItems.draft,
      })
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, userId),
          eq(personalPlannedItems.kind, 'capture'),
          eq(personalPlannedItems.status, 'waiting'),
          gte(personalPlannedItems.dueOn, minDupFrom),
          lte(personalPlannedItems.dueOn, maxDupTo),
        ),
      )
      .all(),
    loadGroupRows(db, userId, { from: minDupFrom, to: maxDupTo }),
  ]);

  return prepared.map((p) => {
    const direction: 'out' | 'in' | null =
      p.draft.type === 'expense' ? 'out' : p.draft.type === 'income' ? 'in' : null;
    if (p.draft.amount === null || direction === null || p.meta.notPayment) {
      return {
        itemId: p.itemId,
        draft: p.draft,
        meta: p.meta,
        dueOn: p.dueOn,
        matchedFlags: [],
      };
    }
    const captureCurrency = p.draft.currency ?? 'VND';
    const walletCurrency = p.draft.walletId ? (walletCurrencyById.get(p.draft.walletId) ?? null) : null;
    const needFx = walletCurrency !== null ? captureCurrency !== walletCurrency : captureCurrency !== 'VND';
    const matchedFlags = matchCaptureDuplicates({
      amount: p.draft.amount,
      captureCurrency,
      direction,
      walletId: p.draft.walletId,
      occurredAtIso: p.draft.occurredAt,
      dupFrom: addDaysYmd(p.dueOn, -2),
      dupTo: addDaysYmd(p.dueOn, 2),
      itemVnTime: p.itemVnTime,
      hasTime: p.hasTime,
      txCandidates,
      fxCandidates: needFx ? fxCandidates.filter((fx) => fx.currency === captureCurrency) : [],
      waitingRows,
      groupRows,
      excludeItemId: p.itemId,
    });
    return {
      itemId: p.itemId,
      draft: p.draft,
      meta: p.meta,
      dueOn: p.dueOn,
      matchedFlags,
    };
  });
}

export function duplicateFlagInsertStmt(
  db: Db,
  itemId: string,
  flags: MatchedDuplicateFlag[],
  nowIso: string,
): BatchItem<'sqlite'> | null {
  if (flags.length === 0) return null;
  return db
    .insert(personalCaptureFlags)
    .values(
      flags.map((f) => ({
        itemId,
        matchKind: f.matchKind,
        matchId: f.matchId,
        createdAt: nowIso,
      })),
    )
    .onConflictDoNothing() as unknown as BatchItem<'sqlite'>;
}
