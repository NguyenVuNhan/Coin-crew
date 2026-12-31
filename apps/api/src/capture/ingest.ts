import { effectiveAnswer } from '@cc/api-db/sharing';
import { and, desc, eq, gte, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalCaptureAiQueue,
  personalCaptureConsent,
  personalCaptureCounters,
  personalCaptureKeys,
  personalCaptureRaw,
  personalCaptureTemplates,
  personalPlannedItems,
  personalWalletCredit,
} from '@cc/api-db/schema';
import { isPersonalAreaOn } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, sha256Hex } from '@cc/api-util/ids';
import { CAPTURE_TEST_SOURCE } from '@cc/core-capture';
import { timeBucket, vnDate, type CaptureDraft, type CaptureMeta } from '@cc/core';
import {
  isOneTimeCode,
  isProblemItem,
  merchantKey,
  normaliseCaptureText,
  parseAmountField,
  parseWithBuiltins,
  type CaptureItemInput,
  type CaptureItemResponse,
  type CaptureSlot,
  type CaptureTemplate,
  type ParsedCapture,
} from '@cc/api-domain';
import {
  duplicateFlagInsertStmt,
  findCaptureDuplicates,
  guessCaptureFields,
  loadActiveWallets,
  vnTimeHHMM,
} from './guess';
import { addDaysUtc } from '@cc/core';
import { sampleInsertStmt } from './samples';

const KEY_MIN_LIMIT = 30;
const KEY_DAY_LIMIT = 300;
const USER_DAY_LIMIT = 1000;
const RAW_RETENTION_DAYS = 60;
const MAX_TEMPLATES_LOADED = 20;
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
  const initialFrom = addDaysUtc(initialDueOn, -2);
  const initialTo = addDaysUtc(initialDueOn, 2);

  // 4. Load idempotency state + consent (one statement on the key row), waiting items,
  //    templates (if rawText), and active wallets in parallel
  const [stateRow, plannedRows, templateRows, walletRows] = await Promise.all([
    db
      .select({
        seenRef: sql<string | null>`(select ref_key from personal_capture_seen where user_id = ${owner.userId} and ref_key = ${refKey})`,
        consent: sql<string | null>`(select choice from personal_capture_consent where user_id = ${owner.userId})`,
        messagesVersion: sql<number | null>`(select messages_text_version from personal_capture_consent where user_id = ${owner.userId})`,
        samplesVersion: sql<number | null>`(select samples_text_version from personal_capture_consent where user_id = ${owner.userId})`,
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
    loadActiveWallets(db, owner.userId),
  ]);
  const seenRow = stateRow?.seenRef ?? null;
  const consent = effectiveAnswer('messages', stateRow?.consent ?? null, stateRow?.messagesVersion ?? null);
  const shareSamples = effectiveAnswer(
    'samples', stateRow?.samplesConsent ?? null, stateRow?.samplesVersion ?? null,
  ) === 'yes';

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

  // 6 & 7. Guess wallet (walletHint -> account hint -> linked bank -> merchant memory) and category (memory)
  const {
    walletId: guessedWalletId,
    categoryId: guessedCategoryId,
    clue: guessedClue,
  } = await guessCaptureFields(db, {
    userId: owner.userId,
    source,
    accountLast4,
    merchantKey: mKey,
    bucket,
    wallets: walletRows,
    walletHint: input.walletHint,
  });

  // 8. Duplicate candidates (confirmed personal transactions, waiting capture items, group rows)
  const matchedFlags = await findCaptureDuplicates(db, {
    userId: owner.userId,
    amount: finalAmount,
    currency: finalCurrency,
    direction: finalDirection,
    notPayment,
    walletId: guessedWalletId,
    occurredAtIso,
    dueOn,
    itemVnTime,
    hasTime,
    wallets: walletRows,
    preloadedWaiting: {
      from: initialFrom,
      to: initialTo,
      rows: plannedRows,
    },
  });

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
    clue: guessedClue,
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

  const flagStmt = duplicateFlagInsertStmt(db, itemId, matchedFlags, nowIsoStr);
  if (flagStmt) {
    sideEffects.push(flagStmt);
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
        ownerUserId: owner.userId,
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
