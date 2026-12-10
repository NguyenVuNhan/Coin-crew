import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalCaptureAccounts,
  personalCaptureAiQueue,
  personalCaptureConsent,
  personalCaptureCounters,
  personalCaptureFlags,
  personalCaptureKeys,
  personalCaptureRaw,
  personalCaptureTemplates,
  personalMerchantMemory,
  personalPlannedItems,
  personalTransactionFx,
  personalTransactions,
  personalWalletCredit,
  personalWalletOptions,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import { isPersonalAreaOn } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, sha256Hex } from '@cc/api-util/ids';
import {
  BANK_APPS,
  BANKS,
  CAPTURE_TEST_SOURCE,
  foldVi,
  guessFromMemory,
  isLikelyDuplicate,
  isOneTimeCode,
  isProblemItem,
  merchantKey,
  normaliseCaptureText,
  parseAmountField,
  parseWithBuiltins,
  timeBucket,
  vnDate,
  type CaptureDraft,
  type CaptureItemInput,
  type CaptureItemResponse,
  type CaptureMeta,
  type CaptureSlot,
  type CaptureTemplate,
  type DupCandidate,
  type MemoryRow,
  type ParsedCapture,
} from '@cc/core';
import { loadGroupRows } from '../personal/groupShares';
import { sampleInsertStmt } from './samples';

const KEY_MIN_LIMIT = 30;
const KEY_DAY_LIMIT = 300;
const USER_DAY_LIMIT = 1000;
const RAW_RETENTION_DAYS = 60;
const MAX_TEMPLATES_LOADED = 20;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|z|[+-]\d{2}:?\d{2})?$/;

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Parse an ISO 8601 date or datetime string.
 * When no timezone offset is present, interpret as Vietnam time (UTC+7).
 */
export function parseOccurredAt(
  raw: string,
): { date: Date; hasTime: boolean } | null {
  const s = raw.trim();
  const dateOnly = DATE_ONLY_RE.exec(s);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    if (!isValidCalendarDate(y, m, d)) return null;
    const dt = new Date(`${s}T00:00:00+07:00`);
    return Number.isNaN(dt.getTime()) ? null : { date: dt, hasTime: false };
  }

  const m = DATETIME_RE.exec(s);
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = m[6] !== undefined ? Number(m[6]) : 0;
  if (!isValidCalendarDate(year, month, day)) return null;
  if (hh > 23 || mm > 59 || ss > 59) return null;

  const frac = m[7] !== undefined ? `.${m[7]}` : '';
  const tz = m[8] ? m[8].toUpperCase() : '+07:00';
  const secStr = m[6] !== undefined ? m[6] : '00';
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${secStr}${frac}${tz}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : { date: dt, hasTime: true };
}

function vnTimeHHMM(d: Date): string {
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${String(vn.getUTCHours()).padStart(2, '0')}:${String(vn.getUTCMinutes()).padStart(2, '0')}`;
}

function addDaysYmd(ymd: string, delta: number): string {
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

/**
 * Ingest a single captured item into `personal_planned_items` (`kind = 'capture'`),
 * enforcing personal-area toggle, rate limits, idempotency, parsing, guessing, and duplicate flagging.
 */
export async function ingestCapture(
  db: Db,
  owner: { userId: string; keyId: string },
  input: CaptureItemInput,
  now: Date,
): Promise<CaptureItemResponse> {
  // 1. Owner personal area must be enabled (no caching)
  const personalOn = await isPersonalAreaOn(db, owner.userId);
  if (!personalOn) {
    throw new ApiError('PERSONAL_OFF', 403, 'Sổ chi tiêu cá nhân đang tắt.');
  }

  // 2. Rate limits: 30/min per key, 300/day per key, 1000/day per user (1 multi-row upsert)
  const nowIsoStr = now.toISOString();
  const minWindow = `m:${nowIsoStr.slice(0, 16)}`;
  const dayWindow = `d:${nowIsoStr.slice(0, 10)}`;
  const keyScope = `key:${owner.keyId}`;
  const userScope = `user:${owner.userId}`;

  const counterRows = await db
    .insert(personalCaptureCounters)
    .values([
      { scope: keyScope, window: minWindow, count: 1 },
      { scope: keyScope, window: dayWindow, count: 1 },
      { scope: userScope, window: dayWindow, count: 1 },
    ])
    .onConflictDoUpdate({
      target: [personalCaptureCounters.scope, personalCaptureCounters.window],
      set: { count: sql`${personalCaptureCounters.count} + 1` },
    })
    .returning({
      scope: personalCaptureCounters.scope,
      window: personalCaptureCounters.window,
      count: personalCaptureCounters.count,
    })
    .all();

  let keyMinCount = 0;
  let keyDayCount = 0;
  let userDayCount = 0;
  for (const row of counterRows) {
    if (row.scope === keyScope && row.window === minWindow) keyMinCount = row.count;
    else if (row.scope === keyScope && row.window === dayWindow) keyDayCount = row.count;
    else if (row.scope === userScope && row.window === dayWindow) userDayCount = row.count;
  }

  if (keyMinCount > KEY_MIN_LIMIT) {
    const retryAfter = Math.max(1, 60 - now.getUTCSeconds());
    throw new ApiError(
      'RATE_LIMITED',
      429,
      'Quá nhiều yêu cầu trong một phút, vui lòng thử lại sau.',
      { retry_after: retryAfter },
    );
  }
  if (keyDayCount > KEY_DAY_LIMIT || userDayCount > USER_DAY_LIMIT) {
    const secondsIntoDay =
      now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds();
    const retryAfter = Math.max(1, 86_400 - secondsIntoDay);
    throw new ApiError(
      'RATE_LIMITED',
      429,
      'Đã đạt giới hạn trong ngày, vui lòng thử lại vào ngày mai.',
      { retry_after: retryAfter },
    );
  }

  // 2b. Drop one-time codes before any item, raw, or template storage
  const rawText =
    typeof input.rawText === 'string' && input.rawText.trim().length > 0
      ? input.rawText
      : null;
  if (rawText !== null && isOneTimeCode(rawText)) {
    return { id: null, duplicate: false, ignored: true };
  }

  // 3. Normalise raw text & compute idempotency ref_key
  const source = input.source.trim();
  const normalisedText = rawText !== null ? normaliseCaptureText(null, rawText) : null;

  const explicitOccurred =
    input.occurredAt !== undefined ? parseOccurredAt(input.occurredAt) : null;
  if (input.occurredAt !== undefined && explicitOccurred === null) {
    throw new ApiError('BAD_INPUT', 400, 'Trường occurredAt không hợp lệ.');
  }

  const refDateForHash = explicitOccurred?.date ?? now;
  const refMinute = refDateForHash.toISOString().slice(0, 16);
  const trimmedExtRef = input.externalRef?.trim();
  let refKey: string;
  if (trimmedExtRef && trimmedExtRef.length > 0) {
    refKey = `${source}:${trimmedExtRef}`;
  } else {
    const hashSeed =
      normalisedText !== null
        ? `${source}\n${normalisedText}\n${refMinute}`
        : `${source}\n${String(input.amount ?? '')}\n${input.currency ?? ''}\n${input.merchant ?? ''}\n${refMinute}`;
    refKey = `h:${(await sha256Hex(hashSeed)).slice(0, 32)}`;
  }

  const initialDueOn = vnDate(refDateForHash);
  const initialFrom = addDaysYmd(initialDueOn, -2);
  const initialTo = addDaysYmd(initialDueOn, 2);

  // 4. Load idempotency state + consent (one statement on the key row), waiting items,
  //    templates (if rawText), and active wallets in parallel
  const [stateRow, plannedRows, templateRows, walletRows] = await Promise.all([
    db
      .select({
        seenRef: sql<string | null>`(select ref_key from personal_capture_seen where user_id = ${owner.userId} and ref_key = ${refKey})`,
        consent: sql<string | null>`(select choice from personal_capture_consent where user_id = ${owner.userId})`,
        samplesConsent: sql<string | null>`(select samples_choice from personal_capture_consent where user_id = ${owner.userId})`,
      })
      .from(personalCaptureKeys)
      .where(eq(personalCaptureKeys.id, owner.keyId))
      .get(),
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
          eq(personalPlannedItems.userId, owner.userId),
          eq(personalPlannedItems.kind, 'capture'),
          or(
            eq(personalPlannedItems.refKey, refKey),
            and(
              eq(personalPlannedItems.status, 'waiting'),
              gte(personalPlannedItems.dueOn, initialFrom),
              lte(personalPlannedItems.dueOn, initialTo),
            ),
          ),
        ),
      )
      .all(),
    normalisedText !== null
      ? db
          .select({
            id: personalCaptureTemplates.id,
            source: personalCaptureTemplates.source,
            fingerprint: personalCaptureTemplates.fingerprint,
            slots: personalCaptureTemplates.slots,
            kind: personalCaptureTemplates.kind,
            uses: personalCaptureTemplates.uses,
            corrections: personalCaptureTemplates.corrections,
            streak: personalCaptureTemplates.streak,
          })
          .from(personalCaptureTemplates)
          .where(
            and(
              eq(personalCaptureTemplates.userId, owner.userId),
              eq(personalCaptureTemplates.source, source),
            ),
          )
          .orderBy(desc(personalCaptureTemplates.lastUsedAt))
          .limit(MAX_TEMPLATES_LOADED)
          .all()
      : Promise.resolve([]),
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
          eq(personalWallets.userId, owner.userId),
          isNull(personalWalletSettings.archivedAt),
        ),
      )
      .orderBy(sql`coalesce(${personalWalletSettings.sortOrder}, 0) asc`, asc(personalWallets.createdAt))
      .all(),
  ]);
  const seenRow = stateRow?.seenRef ?? null;
  const consent: 'yes' | 'no' | null =
    stateRow?.consent === 'yes' || stateRow?.consent === 'no' ? stateRow.consent : null;
  /** Sharing masked samples is its own answer (0048). */
  const shareSamples = stateRow?.samplesConsent === 'yes';

  const existingItem = plannedRows.find((r) => r.refKey === refKey);
  if (existingItem) {
    return { id: existingItem.id, duplicate: true };
  }
  if (seenRow) {
    return { id: refKey, duplicate: true };
  }

  // 5. Parse rawText with learned templates (or first guess), then apply explicit field overrides
  let parsed: ParsedCapture | null = null;
  if (normalisedText !== null) {
    const templates: CaptureTemplate[] = templateRows.map((r) => ({
      id: r.id,
      source: r.source,
      fingerprint: r.fingerprint,
      slots: JSON.parse(r.slots) as CaptureSlot[],
      kind: r.kind,
      uses: r.uses,
      corrections: r.corrections,
      streak: r.streak,
    }));
    parsed = parseWithBuiltins(source, normalisedText, templates);
  }

  const explicitFields = input.amount !== undefined && input.amount !== null;
  const explicitCurrency =
    input.currency !== undefined && input.currency.trim().length > 0
      ? input.currency.trim().toUpperCase()
      : null;

  let finalAmount: number | null;
  if (explicitFields) {
    finalAmount = parseAmountField(
      input.amount!,
      explicitCurrency ?? parsed?.currency ?? 'VND',
    );
    if (finalAmount === null || finalAmount <= 0) {
      throw new ApiError('BAD_INPUT', 400, 'Trường amount phải là số dương.');
    }
  } else {
    finalAmount = parsed?.amount ?? null;
  }

  const finalCurrency: string | null =
    explicitCurrency ?? parsed?.currency ?? (finalAmount !== null ? 'VND' : null);

  const finalDirection: 'out' | 'in' | null =
    input.direction ?? parsed?.direction ?? (explicitFields ? 'out' : null);

  const finalMerchant: string | null =
    (typeof input.merchant === 'string' && input.merchant.trim().length > 0
      ? input.merchant.trim()
      : null) ??
    parsed?.merchant ??
    null;

  const notPayment = explicitFields ? false : (parsed?.notPayment ?? false);
  const needsAmount = finalAmount === null && !notPayment;

  let occurredDate: Date;
  let hasTime: boolean;
  if (explicitOccurred !== null) {
    occurredDate = explicitOccurred.date;
    hasTime = explicitOccurred.hasTime;
  } else if (parsed?.date) {
    const timePart = parsed.time ? `${parsed.time}:00` : '00:00:00';
    const dt = new Date(`${parsed.date}T${timePart}+07:00`);
    if (!Number.isNaN(dt.getTime())) {
      occurredDate = dt;
      hasTime = parsed.time !== null;
    } else {
      occurredDate = now;
      hasTime = true;
    }
  } else {
    occurredDate = now;
    hasTime = true;
  }

  const occurredAtIso = occurredDate.toISOString();
  const dueOn = vnDate(occurredDate);
  const itemVnTime = vnTimeHHMM(occurredDate);
  const bucket = hasTime ? timeBucket(itemVnTime) : null;

  const mKey = finalMerchant ? merchantKey(finalMerchant) || null : null;
  const accountLast4 = parsed?.accountLast4 ?? null;

  // 6. Load account hint (if last4) and merchant memory (if merchantKey) in parallel
  const [accountHintRow, memoryRows] = await Promise.all([
    accountLast4 !== null
      ? db
          .select({ walletId: personalCaptureAccounts.walletId })
          .from(personalCaptureAccounts)
          .where(
            and(
              eq(personalCaptureAccounts.userId, owner.userId),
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
              eq(personalMerchantMemory.userId, owner.userId),
              eq(personalMerchantMemory.merchantKey, mKey),
            ),
          )
          .all()
      : Promise.resolve([]),
  ]);

  const memInput: MemoryRow[] = memoryRows.map((r) => ({
    bucket: r.bucket,
    categoryId: r.categoryId || null,
    walletId: r.walletId || null,
    count: r.count,
  }));
  const memGuess = mKey !== null ? guessFromMemory(memInput, bucket) : null;

  // 7. Guess wallet (walletHint -> account hint -> linked bank -> merchant memory) and category (memory)
  const activeWalletIds = new Set(walletRows.map((w) => w.id));
  let guessedWalletId: string | null = null;

  if (typeof input.walletHint === 'string' && input.walletHint.trim().length > 0) {
    guessedWalletId = matchWalletHint(input.walletHint, walletRows);
  }
  if (
    guessedWalletId === null &&
    accountHintRow &&
    activeWalletIds.has(accountHintRow.walletId)
  ) {
    guessedWalletId = accountHintRow.walletId;
  }
  if (guessedWalletId === null) {
    const bankCode = bankCodeFromSource(source);
    if (bankCode) {
      const linked = walletRows.find(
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

  const guessedCategoryId = memGuess?.categoryId ?? null;

  // 8. Duplicate candidates (confirmed personal transactions, waiting capture items, group rows)
  const matchedFlags: {
    matchKind: DupCandidate['kind'];
    matchId: string;
  }[] = [];

  if (finalAmount !== null && finalDirection !== null && !notPayment) {
    const dupFrom = addDaysYmd(dueOn, -2);
    const dupTo = addDaysYmd(dueOn, 2);
    const txType = finalDirection === 'out' ? 'expense' : 'income';
    const needExtraWaitingQuery = dupFrom < initialFrom || dupTo > initialTo;
    const captureCurrency = finalCurrency ?? 'VND';
    const guessedWalletCurrency = guessedWalletId
      ? (walletRows.find((w) => w.id === guessedWalletId)?.currency ?? null)
      : null;
    const needFxDupQuery =
      guessedWalletCurrency !== null
        ? captureCurrency !== guessedWalletCurrency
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
            eq(personalTransactions.userId, owner.userId),
            eq(personalTransactions.type, txType),
            eq(personalTransactions.amount, finalAmount),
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
                eq(personalTransactionFx.userId, owner.userId),
                eq(personalTransactionFx.currency, captureCurrency),
                eq(personalTransactionFx.amount, finalAmount),
                eq(personalTransactions.type, txType),
                gte(personalTransactions.date, dupFrom),
                lte(personalTransactions.date, dupTo),
              ),
            )
            .all()
        : Promise.resolve([]),
      needExtraWaitingQuery
        ? db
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
                eq(personalPlannedItems.userId, owner.userId),
                eq(personalPlannedItems.kind, 'capture'),
                eq(personalPlannedItems.status, 'waiting'),
                gte(personalPlannedItems.dueOn, dupFrom),
                lte(personalPlannedItems.dueOn, dupTo),
              ),
            )
            .all()
        : Promise.resolve(null),
      loadGroupRows(db, owner.userId, { from: dupFrom, to: dupTo }),
    ]);

    const itemCandidate: Omit<DupCandidate, 'kind' | 'id'> = {
      amount: finalAmount,
      currency: finalCurrency ?? 'VND',
      walletId: guessedWalletId,
      at: occurredAtIso,
      hasTime,
      direction: finalDirection,
    };

    const seenMatchedTxIds = new Set<string>();
    for (const tx of [...txCandidates, ...fxCandidates]) {
      if (seenMatchedTxIds.has(tx.id)) continue;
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
        direction: finalDirection,
      };
      if (isLikelyDuplicate(itemCandidate, cand)) {
        seenMatchedTxIds.add(tx.id);
        matchedFlags.push({ matchKind: 'transaction', matchId: tx.id });
      }
    }

    const waitingItems = (extraWaitingRows ?? plannedRows).filter(
      (r) => r.status === 'waiting',
    );
    for (const w of waitingItems) {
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
  }

  // 9. Build draft & meta, insert planned row (race-safe ON CONFLICT DO NOTHING)
  const draft: CaptureDraft = {
    type:
      finalDirection === 'out'
        ? 'expense'
        : finalDirection === 'in'
          ? 'income'
          : null,
    amount: finalAmount,
    currency: finalCurrency,
    walletId: guessedWalletId,
    categoryId: guessedCategoryId,
    merchant: finalMerchant,
    occurredAt: occurredAtIso,
    note: null,
    tags: [],
  };

  const meta: CaptureMeta = {
    source,
    templateId: parsed?.templateId ?? null,
    trusted: parsed?.trusted ?? false,
    explicitFields,
    notPayment,
    accountLast4,
    balance: parsed?.balance ?? null,
    merchantKey: mKey,
    clue: memGuess?.clue ?? null,
    needsAmount,
    ...(source === CAPTURE_TEST_SOURCE ? { test: true as const } : {}),
    read: {
      amount: finalAmount,
      direction: finalDirection,
      merchant: finalMerchant,
      occurredAt: occurredAtIso,
    },
  };

  const itemId = newId();
  const inserted = await db
    .insert(personalPlannedItems)
    .values({
      id: itemId,
      userId: owner.userId,
      kind: 'capture',
      refKey,
      ruleId: null,
      dueOn,
      draft: JSON.stringify(draft),
      meta: JSON.stringify(meta),
      status: 'waiting',
      transactionId: null,
      createdOn: vnDate(now),
      resolvedAt: null,
    })
    .onConflictDoNothing({
      target: [
        personalPlannedItems.userId,
        personalPlannedItems.kind,
        personalPlannedItems.refKey,
      ],
    })
    .returning({ id: personalPlannedItems.id })
    .get();

  if (!inserted) {
    const winner = await db
      .select({ id: personalPlannedItems.id })
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, owner.userId),
          eq(personalPlannedItems.kind, 'capture'),
          eq(personalPlannedItems.refKey, refKey),
        ),
      )
      .get();
    return { id: winner?.id ?? refKey, duplicate: true };
  }

  // 10. Batch: raw text (60-day expiry), duplicate flags, and key last_used_at
  const sideEffects: BatchItem<'sqlite'>[] = [];

  if (rawText !== null) {
    const expiresAt = new Date(
      now.getTime() + RAW_RETENTION_DAYS * DAY_MS,
    ).toISOString();
    sideEffects.push(
      db.insert(personalCaptureRaw).values({
        itemId,
        userId: owner.userId,
        rawText,
        expiresAt,
      }) as unknown as BatchItem<'sqlite'>,
    );
  }

  if (matchedFlags.length > 0) {
    sideEffects.push(
      db
        .insert(personalCaptureFlags)
        .values(
          matchedFlags.map((f) => ({
            itemId,
            matchKind: f.matchKind,
            matchId: f.matchId,
            createdAt: nowIsoStr,
          })),
        )
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }

  if (parsed?.balance !== null && parsed?.balance !== undefined && guessedWalletId !== null && !notPayment) {
    sideEffects.push(
      db
        .insert(personalWalletCredit)
        .values({
          walletId: guessedWalletId,
          userId: owner.userId,
          creditLimit: null,
          reportedValue: parsed.balance,
          reportedAt: occurredAtIso,
          updatedAt: nowIsoStr,
        })
        .onConflictDoUpdate({
          target: personalWalletCredit.walletId,
          set: {
            reportedValue: parsed.balance,
            reportedAt: occurredAtIso,
            updatedAt: nowIsoStr,
          },
        }) as unknown as BatchItem<'sqlite'>,
    );
  }

  if (consent === 'yes' && isProblemItem(meta) && rawText !== null) {
    sideEffects.push(
      db
        .insert(personalCaptureAiQueue)
        .values({
          itemId,
          userId: owner.userId,
          attempts: 0,
          lastError: null,
          nextRunAt: nowIsoStr,
          createdAt: nowIsoStr,
        })
        .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
    );
  }
  if (shareSamples && isProblemItem(meta) && rawText !== null) {
    sideEffects.push(
      sampleInsertStmt(db, {
        source,
        text: rawText,
        reason: 'unknown',
        now: nowIsoStr,
      }),
    );
  }

  if (meta.test) {
    sideEffects.push(
      db
        .insert(personalCaptureConsent)
        .values({
          userId: owner.userId,
          choice: null,
          decidedAt: null,
          appsJson: null,
          lastTestAt: nowIsoStr,
        })
        .onConflictDoUpdate({
          target: personalCaptureConsent.userId,
          set: {
            lastTestAt: nowIsoStr,
          },
        }) as unknown as BatchItem<'sqlite'>,
    );
  }

  sideEffects.push(
    db
      .update(personalCaptureKeys)
      .set({ lastUsedAt: nowIsoStr })
      .where(eq(personalCaptureKeys.id, owner.keyId)) as unknown as BatchItem<'sqlite'>,
  );

  await db.batch(sideEffects as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

  return { id: itemId, duplicate: false };
}
