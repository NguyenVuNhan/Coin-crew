import { Hono, type Context } from 'hono';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  participants,
  personalCaptureAccounts,
  personalCaptureFlags,
  personalCaptureRaw,
  personalCaptureTemplates,
  personalCategories,
  personalGroupLinks,
  personalMerchantMemory,
  personalPlannedItems,
  personalTransactionFx,
  personalTransactions,
  personalWalletCredit,
  personalWalletSettings,
  personalWallets,
  transactions,
  trips,
} from '@cc/api-db/schema';
import { commitPersonalWrite, personalBumpStatement, personalVersionExpr } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import {
  TRUST_STREAK,
  fingerprintOf,
  isLikelyDuplicate,
  isValidAmount,
  learnCapture,
  learnNotPayment,
  looksFine,
  merchantKey,
  normaliseCaptureText,
  skeletonOf,
  timeBucket,
  tokenizeCapture,
  vnDate,
  type BatchConfirmInput,
  type BatchConfirmResult,
  type CaptureDraft,
  type CaptureMeta,
  type CaptureSlot,
  type CaptureTemplate,
  type CurrencyCode,
  type DupCandidate,
  type EntryInput,
  type InboxFlagSummary,
  type InboxFlagView,
  type InboxItemView,
  type InboxResponse,
  type LearnedResponse,
  type PersonalEntryType,
  type PlannedItemView,
  type RecurringDraft,
  type TimeBucket,
  type WalletKind,
} from '@cc/core';
import { parseOccurredAt } from '../capture/ingest';
import { signedPersonalAmount, walletBalanceDeltaStmts } from './balanceCache';
import { prepareEntryWrite, walletNeedsReplay } from './entryWrite';
import { loadGroupRows } from './groupShares';
import { plannedKinds, type PlannedItemRow, type PlannedKindHandler } from './planned';
import { parseJson } from './validate';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const DISMISSED_RETENTION_DAYS = 30;
const MAX_BATCH_IDS = 15;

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

function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const fromMs = Date.parse(`${fromYmd}T00:00:00Z`);
  const toMs = Date.parse(`${toYmd}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 0;
  return Math.max(0, Math.floor((toMs - fromMs) / DAY_MS));
}

function parseTemplateRow(
  row: typeof personalCaptureTemplates.$inferSelect,
): CaptureTemplate {
  return {
    id: row.id,
    source: row.source,
    fingerprint: row.fingerprint,
    slots: JSON.parse(row.slots) as CaptureSlot[],
    kind: row.kind,
    uses: row.uses,
    corrections: row.corrections,
    streak: row.streak,
  };
}

function buildEntryInputFromCaptureDraft(
  draft: CaptureDraft | null,
  dueOn: string,
): Extract<EntryInput, { type: 'expense' | 'income' }> {
  if (!draft || draft.amount === null || draft.amount <= 0) {
    throw new ApiError('NEEDS_AMOUNT', 422, 'Missing amount');
  }
  if (draft.type !== 'expense' && draft.type !== 'income') {
    throw new ApiError('VALIDATION', 422, 'Missing entry type');
  }
  if (!draft.walletId) {
    throw new ApiError('VALIDATION', 422, 'Missing wallet');
  }
  if (!draft.categoryId) {
    throw new ApiError('VALIDATION', 422, 'Missing category');
  }

  const occurred = new Date(draft.occurredAt);
  const validDate = !Number.isNaN(occurred.getTime());
  const date = validDate ? vnDate(occurred) : dueOn;
  const time = validDate ? vnTimeHHMM(occurred) : null;

  return {
    type: draft.type,
    walletId: draft.walletId,
    categoryId: draft.categoryId,
    amount: draft.amount,
    date,
    time,
    note: draft.note ?? draft.merchant ?? null,
    tags: draft.tags ?? [],
  };
}

function extractConfirmedForLearning(
  entryInput: EntryInput,
  currency: string,
  draft: CaptureDraft | null,
): {
  walletId: string;
  categoryId: string | null;
  amount: number;
  currency: string;
  direction: 'out' | 'in';
  merchant: string | null;
  time: string | null;
} {
  if (entryInput.type === 'transfer') {
    return {
      walletId: entryInput.fromWalletId,
      categoryId: null,
      amount: entryInput.amountSent,
      currency,
      direction: 'out',
      merchant: draft?.merchant ?? null,
      time: entryInput.time ?? null,
    };
  }
  if (entryInput.type === 'expense' || entryInput.type === 'income') {
    return {
      walletId: entryInput.walletId,
      categoryId: entryInput.categoryId,
      amount: entryInput.amount,
      currency,
      direction: entryInput.type === 'expense' ? 'out' : 'in',
      merchant: draft?.merchant ?? null,
      time: entryInput.time ?? null,
    };
  }
  return {
    walletId: entryInput.walletId,
    categoryId: null,
    amount: entryInput.amount,
    currency,
    direction: entryInput.type === 'buy' ? 'out' : 'in',
    merchant: draft?.merchant ?? null,
    time: entryInput.time ?? null,
  };
}

function buildLearningAndCleanupStmts(args: {
  db: Db;
  userId: string;
  itemId: string;
  meta: CaptureMeta | null;
  draft: CaptureDraft | null;
  rawText: string | null;
  existingTemplate: CaptureTemplate | null;
  walletHasLimit: boolean;
  confirmed: {
    walletId: string;
    categoryId: string | null;
    amount: number;
    currency: string;
    direction: 'out' | 'in';
    merchant: string | null;
    time: string | null;
  };
  now: string;
}): {
  stmts: BatchItem<'sqlite'>[];
  learnedTemplate: CaptureTemplate | null;
} {
  const {
    db,
    userId,
    itemId,
    meta,
    draft,
    rawText,
    existingTemplate,
    walletHasLimit,
    confirmed,
    now,
  } = args;

  const stmts: BatchItem<'sqlite'>[] = [];
  let learnedTemplate: CaptureTemplate | null = null;

  // 1. Template upsert from learnCapture (when raw text exists)
  if (rawText !== null && meta?.source) {
    const normText = normaliseCaptureText(null, rawText);
    const { template } = learnCapture({
      source: meta.source,
      text: normText,
      existing: existingTemplate,
      confirmed: {
        amount: confirmed.amount,
        currency: confirmed.currency,
        direction: confirmed.direction,
        merchant: confirmed.merchant,
      },
      walletHasLimit,
    });

    if (existingTemplate !== null) {
      learnedTemplate = { id: existingTemplate.id, ...template };
      stmts.push(
        db
          .update(personalCaptureTemplates)
          .set({
            fingerprint: template.fingerprint,
            slots: JSON.stringify(template.slots),
            kind: template.kind,
            uses: template.uses,
            corrections: template.corrections,
            streak: template.streak,
            lastUsedAt: now,
          })
          .where(
            and(
              eq(personalCaptureTemplates.id, existingTemplate.id),
              eq(personalCaptureTemplates.userId, userId),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
    } else {
      const tplId = newId();
      learnedTemplate = { id: tplId, ...template };
      stmts.push(
        db
          .insert(personalCaptureTemplates)
          .values({
            id: tplId,
            userId,
            source: template.source,
            fingerprint: template.fingerprint,
            slots: JSON.stringify(template.slots),
            kind: template.kind,
            uses: template.uses,
            corrections: template.corrections,
            streak: template.streak,
            lastUsedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              personalCaptureTemplates.userId,
              personalCaptureTemplates.source,
              personalCaptureTemplates.fingerprint,
            ],
            set: {
              slots: JSON.stringify(template.slots),
              kind: template.kind,
              uses: sql`${personalCaptureTemplates.uses} + 1`,
              streak: sql`${personalCaptureTemplates.streak} + 1`,
              lastUsedAt: now,
            },
          }) as unknown as BatchItem<'sqlite'>,
      );
    }
  }

  // 2. Account hint upsert
  if (meta?.source && meta.accountLast4 && confirmed.walletId) {
    stmts.push(
      db
        .insert(personalCaptureAccounts)
        .values({
          userId,
          source: meta.source,
          last4: meta.accountLast4,
          walletId: confirmed.walletId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            personalCaptureAccounts.userId,
            personalCaptureAccounts.source,
            personalCaptureAccounts.last4,
          ],
          set: {
            walletId: confirmed.walletId,
            updatedAt: now,
          },
        }) as unknown as BatchItem<'sqlite'>,
    );
  }

  // 3. Merchant memory upsert ('' for null category/wallet)
  const mKey =
    meta?.merchantKey ||
    (confirmed.merchant ? merchantKey(confirmed.merchant) || null : null);
  if (mKey) {
    let timeStr = confirmed.time;
    if (!timeStr && draft?.occurredAt) {
      const dt = new Date(draft.occurredAt);
      if (!Number.isNaN(dt.getTime())) {
        timeStr = vnTimeHHMM(dt);
      }
    }
    const bucket: TimeBucket =
      timeBucket(timeStr) ?? timeBucket(vnTimeHHMM(new Date(now))) ?? 'midday';
    const catKey = confirmed.categoryId ?? '';
    const walletKey = confirmed.walletId ?? '';

    stmts.push(
      db
        .insert(personalMerchantMemory)
        .values({
          userId,
          merchantKey: mKey,
          bucket,
          categoryId: catKey,
          walletId: walletKey,
          count: 1,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            personalMerchantMemory.userId,
            personalMerchantMemory.merchantKey,
            personalMerchantMemory.bucket,
            personalMerchantMemory.categoryId,
            personalMerchantMemory.walletId,
          ],
          set: {
            count: sql`${personalMerchantMemory.count} + 1`,
            updatedAt: now,
          },
        }) as unknown as BatchItem<'sqlite'>,
    );
  }

  // 4. Raw row delete & flags delete
  stmts.push(
    db
      .delete(personalCaptureRaw)
      .where(
        and(
          eq(personalCaptureRaw.itemId, itemId),
          eq(personalCaptureRaw.userId, userId),
        ),
      ) as unknown as BatchItem<'sqlite'>,
    db
      .delete(personalCaptureFlags)
      .where(eq(personalCaptureFlags.itemId, itemId)) as unknown as BatchItem<'sqlite'>,
  );

  return { stmts, learnedTemplate };
}

/**
 * PlannedKindHandler for `kind = 'capture'` items.
 * Registered in `plannedKinds` so `POST /me/personal/planned/:id/confirm` confirms capture items.
 */
export const captureKindHandler: PlannedKindHandler = {
  async confirm(db, userId, item, body, now) {
    const draft = item.draft ? (JSON.parse(item.draft) as CaptureDraft) : null;
    const meta = item.meta ? (JSON.parse(item.meta) as CaptureMeta) : null;

    const entryInput: EntryInput =
      body.entry ?? buildEntryInputFromCaptureDraft(draft, item.dueOn);

    const prepared = await prepareEntryWrite(db, userId, entryInput, {
      source: 'capture',
      externalRef: item.refKey,
      now,
    });

    const primaryEntry = prepared.entries[0]!;
    if (!body.entry && draft?.currency && draft.currency !== primaryEntry.currency) {
      throw new ApiError('NEEDS_AMOUNT', 422, 'Cần nhập số tiền theo tiền của ví');
    }
    const confirmed = extractConfirmedForLearning(
      entryInput,
      primaryEntry.currency,
      draft,
    );

    const [rawRow, creditRow, tplById] = await Promise.all([
      db
        .select({ rawText: personalCaptureRaw.rawText })
        .from(personalCaptureRaw)
        .where(
          and(
            eq(personalCaptureRaw.itemId, item.id),
            eq(personalCaptureRaw.userId, userId),
          ),
        )
        .get(),
      db
        .select({ creditLimit: personalWalletCredit.creditLimit })
        .from(personalWalletCredit)
        .where(
          and(
            eq(personalWalletCredit.walletId, confirmed.walletId),
            eq(personalWalletCredit.userId, userId),
          ),
        )
        .get(),
      meta?.templateId
        ? db
            .select()
            .from(personalCaptureTemplates)
            .where(
              and(
                eq(personalCaptureTemplates.id, meta.templateId),
                eq(personalCaptureTemplates.userId, userId),
              ),
            )
            .get()
        : Promise.resolve(undefined),
    ]);

    let existingTemplate: CaptureTemplate | null = tplById
      ? parseTemplateRow(tplById)
      : null;

    if (existingTemplate === null && rawRow && meta?.source) {
      const normText = normaliseCaptureText(null, rawRow.rawText);
      const rawFp = fingerprintOf(
        meta.source,
        skeletonOf(tokenizeCapture(normText)),
      );
      const tplByFp = await db
        .select()
        .from(personalCaptureTemplates)
        .where(
          and(
            eq(personalCaptureTemplates.userId, userId),
            eq(personalCaptureTemplates.source, meta.source),
            eq(personalCaptureTemplates.fingerprint, rawFp),
          ),
        )
        .get();
      if (tplByFp) {
        existingTemplate = parseTemplateRow(tplByFp);
      }
    }

    const walletHasLimit =
      creditRow?.creditLimit !== null && creditRow?.creditLimit !== undefined;

    const { stmts: learningStmts } = buildLearningAndCleanupStmts({
      db,
      userId,
      itemId: item.id,
      meta,
      draft,
      rawText: rawRow?.rawText ?? null,
      existingTemplate,
      walletHasLimit,
      confirmed,
      now,
    });

    const extra: BatchItem<'sqlite'>[] = [
      personalBumpStatement(db, userId),
      ...prepared.items(personalVersionExpr(userId)),
      ...learningStmts,
    ];

    // C2: remember the bank's reported balance / available credit for the wallet the owner confirmed onto.
    if (meta?.balance !== null && meta?.balance !== undefined && !meta.notPayment) {
      const reportedAt = draft?.occurredAt ?? now;
      extra.push(
        db
          .insert(personalWalletCredit)
          .values({
            walletId: confirmed.walletId,
            userId,
            creditLimit: null,
            reportedValue: meta.balance,
            reportedAt,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: personalWalletCredit.walletId,
            set: { reportedValue: meta.balance, reportedAt, updatedAt: now },
          }) as unknown as BatchItem<'sqlite'>,
      );
    }

    return { transactionId: primaryEntry.id, extra };
  },
};

function isRecurringItemFine(
  item: PlannedItemRow,
  activeWalletIds: Set<string>,
): boolean {
  if (item.kind !== 'recurring_occurrence' || !item.draft) return false;
  let draft: RecurringDraft;
  try {
    draft = JSON.parse(item.draft) as RecurringDraft;
  } catch {
    return false;
  }
  if (draft.type === 'expense' || draft.type === 'income') {
    return (
      draft.amount > 0 &&
      Boolean(draft.walletId) &&
      activeWalletIds.has(draft.walletId) &&
      Boolean(draft.categoryId)
    );
  }
  if (draft.type === 'transfer') {
    return (
      draft.amount > 0 &&
      Boolean(draft.walletId) &&
      activeWalletIds.has(draft.walletId) &&
      typeof draft.toWalletId === 'string' &&
      draft.toWalletId.length > 0 &&
      activeWalletIds.has(draft.toWalletId)
    );
  }
  if (draft.type === 'buy') {
    return (
      draft.amount > 0 &&
      Boolean(draft.walletId) &&
      activeWalletIds.has(draft.walletId) &&
      Boolean(draft.assetId)
    );
  }
  return false;
}

function sortKeyForItem(item: InboxItemView): string {
  if (item.capture?.draft.occurredAt) {
    return item.capture.draft.occurredAt;
  }
  return `${item.createdOn}T00:00:00.000Z`;
}

type StoredCaptureMeta = CaptureMeta & {
  ignoredFlags?: string[];
  alreadyInGroup?: boolean;
  dismissReason?: string;
};

function getIgnoredFlags(meta: CaptureMeta | null): Set<string> {
  const list = (meta as StoredCaptureMeta | null)?.ignoredFlags;
  return Array.isArray(list) ? new Set(list) : new Set();
}

async function parseOptionalJson(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

export function inboxRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: <= 7
  app.get('/me/personal/inbox', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const now = new Date();
    const nowIso = now.toISOString();
    const todayVn = vnDate(now);
    const thirtyDaysAgoIso = new Date(
      now.getTime() - DISMISSED_RETENTION_DAYS * DAY_MS,
    ).toISOString();

    const rows = await db
      .select()
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, user.id),
          or(
            eq(personalPlannedItems.status, 'waiting'),
            and(
              eq(personalPlannedItems.kind, 'capture'),
              eq(personalPlannedItems.status, 'dismissed'),
              gte(personalPlannedItems.resolvedAt, thirtyDaysAgoIso),
            ),
          ),
        ),
      )
      .all();

    if (rows.length === 0) {
      const empty: InboxResponse = {
        days: [],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
      };
      return c.json(empty, 200);
    }

    const captureRows = rows.filter((r) => r.kind === 'capture');
    const waitingCaptureRows = captureRows.filter((r) => r.status === 'waiting');
    const allCaptureIds = captureRows.map((r) => r.id);
    const waitingCaptureIds = waitingCaptureRows.map((r) => r.id);

    // Pre-parse capture drafts & metas
    const parsedCapture = new Map<
      string,
      { draft: CaptureDraft; meta: CaptureMeta }
    >();
    let minDueOn: string | null = null;
    let maxDueOn: string | null = null;
    const foreignCurrencies = new Set<string>();

    for (const r of captureRows) {
      if (!r.draft || !r.meta) continue;
      const draft = JSON.parse(r.draft) as CaptureDraft;
      const meta = JSON.parse(r.meta) as CaptureMeta;
      parsedCapture.set(r.id, { draft, meta });

      if (
        r.status === 'waiting' &&
        !meta.notPayment &&
        draft.amount !== null &&
        draft.type !== null
      ) {
        if (minDueOn === null || r.dueOn < minDueOn) minDueOn = r.dueOn;
        if (maxDueOn === null || r.dueOn > maxDueOn) maxDueOn = r.dueOn;
        const draftCur = draft.currency ?? 'VND';
        if (draftCur !== 'VND') {
          foreignCurrencies.add(draftCur);
        }
      }
    }

    const d3From = minDueOn !== null ? addDaysYmd(minDueOn, -2) : null;
    const d3To = maxDueOn !== null ? addDaysYmd(maxDueOn, 2) : null;

    const [walletRows, rawRows, flagRows, txCandidates, fxCandidates, groupRows] =
      await Promise.all([
        db
          .select({
            id: personalWallets.id,
            name: personalWallets.name,
            currency: personalWallets.currency,
          })
          .from(personalWallets)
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
          .all(),
        allCaptureIds.length > 0
          ? db
              .select({
                itemId: personalCaptureRaw.itemId,
                expiresAt: personalCaptureRaw.expiresAt,
              })
              .from(personalCaptureRaw)
              .where(
                and(
                  eq(personalCaptureRaw.userId, user.id),
                  inArray(personalCaptureRaw.itemId, allCaptureIds),
                ),
              )
              .all()
          : Promise.resolve([]),
        waitingCaptureIds.length > 0
          ? db
              .select({
                itemId: personalCaptureFlags.itemId,
                matchKind: personalCaptureFlags.matchKind,
                matchId: personalCaptureFlags.matchId,
              })
              .from(personalCaptureFlags)
              .where(inArray(personalCaptureFlags.itemId, waitingCaptureIds))
              .all()
          : Promise.resolve([]),
        d3From !== null && d3To !== null
          ? db
              .select({
                id: personalTransactions.id,
                walletId: personalTransactions.walletId,
                walletName: personalWallets.name,
                type: personalTransactions.type,
                amount: personalTransactions.amount,
                note: personalTransactions.note,
                date: personalTransactions.date,
                time: personalTransactions.time,
                createdAt: personalTransactions.createdAt,
                currency: personalWallets.currency,
              })
              .from(personalTransactions)
              .innerJoin(
                personalWallets,
                eq(personalWallets.id, personalTransactions.walletId),
              )
              .where(
                and(
                  eq(personalTransactions.userId, user.id),
                  inArray(personalTransactions.type, ['expense', 'income']),
                  gte(personalTransactions.date, d3From),
                  lte(personalTransactions.date, d3To),
                ),
              )
              .all()
          : Promise.resolve([]),
        d3From !== null && d3To !== null && foreignCurrencies.size > 0
          ? db
              .select({
                id: personalTransactions.id,
                walletId: personalTransactions.walletId,
                type: personalTransactions.type,
                amount: personalTransactionFx.amount,
                currency: personalTransactionFx.currency,
                date: personalTransactions.date,
                time: personalTransactions.time,
                createdAt: personalTransactions.createdAt,
              })
              .from(personalTransactionFx)
              .innerJoin(
                personalTransactions,
                eq(personalTransactions.id, personalTransactionFx.transactionId),
              )
              .where(
                and(
                  eq(personalTransactionFx.userId, user.id),
                  inArray(personalTransactionFx.currency, [...foreignCurrencies]),
                  inArray(personalTransactions.type, ['expense', 'income']),
                  gte(personalTransactions.date, d3From),
                  lte(personalTransactions.date, d3To),
                ),
              )
              .all()
          : Promise.resolve([]),
        d3From !== null && d3To !== null
          ? loadGroupRows(db, user.id, { from: d3From, to: d3To })
          : Promise.resolve([]),
      ]);

    const walletCurrencyById = new Map<string, string>();
    const walletNameById = new Map<string, string>();
    const activeWalletIds = new Set<string>();
    for (const w of walletRows) {
      walletCurrencyById.set(w.id, w.currency);
      walletNameById.set(w.id, w.name);
      activeWalletIds.add(w.id);
    }

    const rawSet = new Set<string>();
    for (const r of rawRows) {
      if (r.expiresAt > nowIso) {
        rawSet.add(r.itemId);
      }
    }

    const flagsByItem = new Map<
      string,
      { kind: DupCandidate['kind']; id: string }[]
    >();
    const existingFlagKeys = new Set<string>();
    for (const f of flagRows) {
      const key = `${f.itemId}:${f.matchKind}:${f.matchId}`;
      existingFlagKeys.add(key);
      const list = flagsByItem.get(f.itemId) ?? [];
      list.push({ kind: f.matchKind, id: f.matchId });
      flagsByItem.set(f.itemId, list);
    }

    // D3: recompute flags against transactions and group rows created since the item
    const newD3Flags: {
      itemId: string;
      matchKind: DupCandidate['kind'];
      matchId: string;
    }[] = [];

    for (const r of waitingCaptureRows) {
      const parsed = parsedCapture.get(r.id);
      if (!parsed) continue;
      const { draft, meta } = parsed;
      if (meta.notPayment || draft.amount === null || draft.type === null) {
        continue;
      }
      const ignored = getIgnoredFlags(meta);

      const occurredDate = new Date(draft.occurredAt);
      const itemVnTime = !Number.isNaN(occurredDate.getTime())
        ? vnTimeHHMM(occurredDate)
        : '00:00';
      const itemCandidate: Omit<DupCandidate, 'kind' | 'id'> = {
        amount: draft.amount,
        currency: draft.currency ?? 'VND',
        walletId: draft.walletId,
        at: draft.occurredAt,
        hasTime: true,
        direction: draft.type === 'expense' ? 'out' : 'in',
      };

      for (const tx of [...txCandidates, ...fxCandidates]) {
        if (ignored.has(`transaction:${tx.id}`)) continue;
        const txCreatedVn = vnDate(new Date(tx.createdAt));
        if (txCreatedVn < r.createdOn) continue;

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
          direction: tx.type === 'expense' ? 'out' : 'in',
        };
        if (isLikelyDuplicate(itemCandidate, cand)) {
          const key = `${r.id}:transaction:${tx.id}`;
          if (!existingFlagKeys.has(key)) {
            existingFlagKeys.add(key);
            const list = flagsByItem.get(r.id) ?? [];
            list.push({ kind: 'transaction', id: tx.id });
            flagsByItem.set(r.id, list);
            newD3Flags.push({
              itemId: r.id,
              matchKind: 'transaction',
              matchId: tx.id,
            });
          }
        }
      }

      for (const g of groupRows) {
        if (g.createdAt && vnDate(new Date(g.createdAt)) < r.createdOn) continue;

        if (g.source === 'expense' && g.iPaid) {
          if (ignored.has(`group_expense:${g.rootId}`)) continue;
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
            const key = `${r.id}:group_expense:${g.rootId}`;
            if (!existingFlagKeys.has(key)) {
              existingFlagKeys.add(key);
              const list = flagsByItem.get(r.id) ?? [];
              list.push({ kind: 'group_expense', id: g.rootId });
              flagsByItem.set(r.id, list);
              newD3Flags.push({
                itemId: r.id,
                matchKind: 'group_expense',
                matchId: g.rootId,
              });
            }
          }
        } else if (g.source === 'payment' && !g.iPaid) {
          if (ignored.has(`group_payment:${g.rootId}`)) continue;
          const cand: DupCandidate = {
            kind: 'group_payment',
            id: g.rootId,
            amount: g.total,
            currency: 'VND',
            walletId: g.link?.walletId ?? null,
            at: `${g.date}T${itemVnTime}:00+07:00`,
            hasTime: false,
            direction: 'in',
          };
          if (isLikelyDuplicate(itemCandidate, cand)) {
            const key = `${r.id}:group_payment:${g.rootId}`;
            if (!existingFlagKeys.has(key)) {
              existingFlagKeys.add(key);
              const list = flagsByItem.get(r.id) ?? [];
              list.push({ kind: 'group_payment', id: g.rootId });
              flagsByItem.set(r.id, list);
              newD3Flags.push({
                itemId: r.id,
                matchKind: 'group_payment',
                matchId: g.rootId,
              });
            }
          }
        }
      }
    }

    if (newD3Flags.length > 0) {
      await db
        .insert(personalCaptureFlags)
        .values(
          newD3Flags.map((f) => ({
            itemId: f.itemId,
            matchKind: f.matchKind,
            matchId: f.matchId,
            createdAt: nowIso,
          })),
        )
        .onConflictDoNothing()
        .run();
    }

    // Load summaries for every flag in at most 3 extra batched queries.
    const txSummaryById = new Map<string, InboxFlagSummary>();
    for (const tx of txCandidates) {
      const trimmedTime = tx.time?.trim() || null;
      const at = trimmedTime
        ? `${tx.date}T${trimmedTime.length === 5 ? `${trimmedTime}:00` : trimmedTime}+07:00`
        : tx.date;
      txSummaryById.set(tx.id, {
        amount: tx.amount,
        currency: tx.currency,
        title: tx.note?.trim() || null,
        at,
        walletName: tx.walletName,
        groupName: null,
      });
    }

    const itemSummaryById = new Map<string, InboxFlagSummary>();
    for (const r of captureRows) {
      const cap = parsedCapture.get(r.id);
      if (!cap || cap.draft.amount === null) continue;
      const cur =
        cap.draft.currency ??
        (cap.draft.walletId ? walletCurrencyById.get(cap.draft.walletId) : null) ??
        'VND';
      itemSummaryById.set(r.id, {
        amount: cap.draft.amount,
        currency: cur,
        title: cap.draft.merchant?.trim() || null,
        at: cap.draft.occurredAt || r.dueOn,
        walletName: cap.draft.walletId
          ? (walletNameById.get(cap.draft.walletId) ?? null)
          : null,
        groupName: null,
      });
    }

    const groupSummaryById = new Map<string, InboxFlagSummary>();
    for (const g of groupRows) {
      groupSummaryById.set(g.rootId, {
        amount: g.total,
        currency: 'VND',
        title: g.title?.trim() || null,
        at: g.date,
        walletName: g.link?.walletId ? (walletNameById.get(g.link.walletId) ?? null) : null,
        groupName: g.tripName,
      });
    }

    const missingTxIds = new Set<string>();
    const missingItemIds = new Set<string>();
    const missingGroupIds = new Set<string>();
    for (const flagList of flagsByItem.values()) {
      for (const f of flagList) {
        if (f.kind === 'transaction' && !txSummaryById.has(f.id)) {
          missingTxIds.add(f.id);
        } else if (f.kind === 'item' && !itemSummaryById.has(f.id)) {
          missingItemIds.add(f.id);
        } else if (
          (f.kind === 'group_expense' || f.kind === 'group_payment') &&
          !groupSummaryById.has(f.id)
        ) {
          missingGroupIds.add(f.id);
        }
      }
    }

    const [extraTxs, extraItems, extraGroups] = await Promise.all([
      missingTxIds.size > 0
        ? db
            .select({
              id: personalTransactions.id,
              amount: personalTransactions.amount,
              currency: personalWallets.currency,
              note: personalTransactions.note,
              date: personalTransactions.date,
              time: personalTransactions.time,
              walletName: personalWallets.name,
            })
            .from(personalTransactions)
            .innerJoin(
              personalWallets,
              eq(personalWallets.id, personalTransactions.walletId),
            )
            .where(
              and(
                eq(personalTransactions.userId, user.id),
                inArray(personalTransactions.id, [...missingTxIds]),
              ),
            )
            .all()
        : Promise.resolve([]),
      missingItemIds.size > 0
        ? db
            .select({
              id: personalPlannedItems.id,
              dueOn: personalPlannedItems.dueOn,
              draft: personalPlannedItems.draft,
            })
            .from(personalPlannedItems)
            .where(
              and(
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.kind, 'capture'),
                inArray(personalPlannedItems.id, [...missingItemIds]),
              ),
            )
            .all()
        : Promise.resolve([]),
      missingGroupIds.size > 0
        ? db
            .select({
              rootId: transactions.rootId,
              type: transactions.type,
              amount: transactions.amount,
              amountConfirmed: transactions.amountConfirmed,
              currency: transactions.currency,
              description: transactions.description,
              note: transactions.note,
              spentOn: transactions.spentOn,
              groupName: trips.name,
            })
            .from(transactions)
            .innerJoin(trips, eq(trips.id, transactions.tripId))
            .innerJoin(
              participants,
              and(
                eq(participants.tripId, trips.id),
                eq(participants.userId, user.id),
                eq(participants.status, 'active'),
              ),
            )
            .where(
              and(
                inArray(transactions.rootId, [...missingGroupIds]),
                eq(transactions.isLatest, 1),
              ),
            )
            .all()
        : Promise.resolve([]),
    ]);

    for (const tx of extraTxs) {
      const trimmedTime = tx.time?.trim() || null;
      const at = trimmedTime
        ? `${tx.date}T${trimmedTime.length === 5 ? `${trimmedTime}:00` : trimmedTime}+07:00`
        : tx.date;
      txSummaryById.set(tx.id, {
        amount: tx.amount,
        currency: tx.currency,
        title: tx.note?.trim() || null,
        at,
        walletName: tx.walletName,
        groupName: null,
      });
    }

    for (const row of extraItems) {
      if (!row.draft) continue;
      const draft = JSON.parse(row.draft) as CaptureDraft;
      if (draft.amount === null) continue;
      const cur =
        draft.currency ??
        (draft.walletId ? walletCurrencyById.get(draft.walletId) : null) ??
        'VND';
      itemSummaryById.set(row.id, {
        amount: draft.amount,
        currency: cur,
        title: draft.merchant?.trim() || null,
        at: draft.occurredAt || row.dueOn,
        walletName: draft.walletId ? (walletNameById.get(draft.walletId) ?? null) : null,
        groupName: null,
      });
    }

    for (const g of extraGroups) {
      const amt = g.type === 'payment' ? (g.amountConfirmed ?? g.amount) : g.amount;
      groupSummaryById.set(g.rootId, {
        amount: amt,
        currency: g.currency || 'VND',
        title: g.description?.trim() || g.note?.trim() || null,
        at: g.spentOn,
        walletName: null,
        groupName: g.groupName,
      });
    }

    const toInboxItemView = (row: PlannedItemRow): InboxItemView => {
      const waitingDays = daysBetweenYmd(row.createdOn, todayVn);
      const base: PlannedItemView = {
        id: row.id,
        kind: row.kind as PlannedItemView['kind'],
        ruleId: row.ruleId ?? null,
        dueOn: row.dueOn,
        draft: row.draft ? (JSON.parse(row.draft) as RecurringDraft) : null,
        status: row.status as PlannedItemView['status'],
        meta: row.meta ? (JSON.parse(row.meta) as Record<string, unknown>) : null,
        createdOn: row.createdOn,
      };

      if (row.kind !== 'capture') {
        return { ...base, capture: null, waitingDays };
      }

      const cap = parsedCapture.get(row.id);
      if (!cap) {
        return { ...base, capture: null, waitingDays };
      }

      const rawFlags = flagsByItem.get(row.id) ?? [];
      const flags: InboxFlagView[] = rawFlags.map((f) => ({
        kind: f.kind,
        id: f.id,
        summary:
          f.kind === 'transaction'
            ? (txSummaryById.get(f.id) ?? null)
            : f.kind === 'item'
              ? (itemSummaryById.get(f.id) ?? null)
              : (groupSummaryById.get(f.id) ?? null),
      }));
      const walletCurrency = cap.draft.walletId
        ? (walletCurrencyById.get(cap.draft.walletId) ?? null)
        : null;
      const fine =
        row.status === 'waiting' &&
        !cap.meta.notPayment &&
        cap.draft.type !== null &&
        looksFine({
          trusted: cap.meta.trusted,
          explicitFields: cap.meta.explicitFields,
          walletId: cap.draft.walletId,
          categoryId: cap.draft.categoryId,
          flagged: flags.length > 0,
          currency: cap.draft.currency ?? '',
          walletCurrency,
          amount: cap.draft.amount,
        });

      return {
        ...base,
        capture: {
          draft: cap.draft,
          meta: cap.meta,
          hasRaw: rawSet.has(row.id),
          flags,
          looksFine: fine,
        },
        waitingDays,
      };
    };

    const daysMap = new Map<
      string,
      { items: InboxItemView[]; fineCount: number }
    >();
    const notPayment: InboxItemView[] = [];
    const dismissedRows: { row: PlannedItemRow; view: InboxItemView }[] = [];
    let oldestWaitingDays = 0;

    for (const row of rows) {
      const view = toInboxItemView(row);
      if (row.status === 'dismissed') {
        if (row.kind === 'capture') {
          dismissedRows.push({ row, view });
        }
        continue;
      }

      if (row.kind === 'capture' && view.capture?.meta.notPayment) {
        notPayment.push(view);
        continue;
      }

      if (view.waitingDays > oldestWaitingDays) {
        oldestWaitingDays = view.waitingDays;
      }

      const group = daysMap.get(row.dueOn) ?? { items: [], fineCount: 0 };
      group.items.push(view);
      const isFine =
        row.kind === 'capture'
          ? Boolean(view.capture?.looksFine)
          : isRecurringItemFine(row, activeWalletIds);
      if (isFine) {
        group.fineCount += 1;
      }
      daysMap.set(row.dueOn, group);
    }

    const days = [...daysMap.entries()]
      .sort(([a], [b]) => (a > b ? -1 : a < b ? 1 : 0))
      .map(([date, group]) => {
        group.items.sort((a, b) => {
          const ka = sortKeyForItem(a);
          const kb = sortKeyForItem(b);
          if (ka !== kb) return ka > kb ? -1 : 1;
          return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
        });
        return { date, items: group.items, fineCount: group.fineCount };
      });

    notPayment.sort((a, b) => {
      const ka = sortKeyForItem(a);
      const kb = sortKeyForItem(b);
      if (ka !== kb) return ka > kb ? -1 : 1;
      return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
    });

    dismissedRows.sort((a, b) => {
      const ra = a.row.resolvedAt ?? '';
      const rb = b.row.resolvedAt ?? '';
      if (ra !== rb) return ra > rb ? -1 : 1;
      return a.row.dueOn > b.row.dueOn ? -1 : a.row.dueOn < b.row.dueOn ? 1 : 0;
    });

    const response: InboxResponse = {
      days,
      dismissed: dismissedRows.map((d) => d.view),
      notPayment,
      oldestWaitingDays,
    };

    return c.json(response, 200);
  });

  // Query cost: 1
  app.get('/me/personal/inbox/:id/raw', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const nowIso = new Date().toISOString();

    const row = await db
      .select({
        rawText: personalCaptureRaw.rawText,
        expiresAt: personalCaptureRaw.expiresAt,
      })
      .from(personalCaptureRaw)
      .where(
        and(
          eq(personalCaptureRaw.itemId, id),
          eq(personalCaptureRaw.userId, user.id),
        ),
      )
      .get();

    if (!row || row.expiresAt <= nowIso) {
      throw new ApiError('NOT_FOUND', 404, 'Raw text not found');
    }

    return c.json({ text: row.rawText }, 200);
  });

  // Query cost: <= 21 (6 pre-fetch queries + at most 15 per-item batches)
  app.post('/me/personal/inbox/confirm-batch', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<BatchConfirmInput>(c);

    if (
      !body ||
      typeof body !== 'object' ||
      !Array.isArray(body.ids) ||
      body.ids.length > MAX_BATCH_IDS ||
      body.ids.some((id) => typeof id !== 'string' || id.trim().length === 0)
    ) {
      throw new ApiError(
        'VALIDATION',
        422,
        `ids must be an array of at most ${MAX_BATCH_IDS} non-empty strings`,
      );
    }

    if (body.ids.length === 0) {
      const empty: BatchConfirmResult = { results: [] };
      return c.json(empty, 200);
    }

    const db = getDb(c.env);
    const now = new Date().toISOString();
    const uniqueIds = [...new Set(body.ids)];

    const [
      itemRows,
      walletRows,
      categoryRows,
      creditRows,
      rawRows,
      templateRows,
      flagRows,
    ] = await Promise.all([
      db
        .select()
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.userId, user.id),
            inArray(personalPlannedItems.id, uniqueIds),
          ),
        )
        .all(),
      db
        .select({
          id: personalWallets.id,
          currency: personalWallets.currency,
          kind: personalWalletSettings.kind,
          archivedAt: personalWalletSettings.archivedAt,
        })
        .from(personalWallets)
        .leftJoin(
          personalWalletSettings,
          eq(personalWalletSettings.walletId, personalWallets.id),
        )
        .where(eq(personalWallets.userId, user.id))
        .all(),
      db
        .select({
          id: personalCategories.id,
          type: personalCategories.type,
          hidden: personalCategories.hidden,
        })
        .from(personalCategories)
        .where(eq(personalCategories.userId, user.id))
        .all(),
      db
        .select({
          walletId: personalWalletCredit.walletId,
          creditLimit: personalWalletCredit.creditLimit,
        })
        .from(personalWalletCredit)
        .where(eq(personalWalletCredit.userId, user.id))
        .all(),
      db
        .select({
          itemId: personalCaptureRaw.itemId,
          rawText: personalCaptureRaw.rawText,
        })
        .from(personalCaptureRaw)
        .where(
          and(
            eq(personalCaptureRaw.userId, user.id),
            inArray(personalCaptureRaw.itemId, uniqueIds),
          ),
        )
        .all(),
      db
        .select()
        .from(personalCaptureTemplates)
        .where(eq(personalCaptureTemplates.userId, user.id))
        .orderBy(desc(personalCaptureTemplates.lastUsedAt))
        .all(),
      db
        .select({ itemId: personalCaptureFlags.itemId })
        .from(personalCaptureFlags)
        .where(inArray(personalCaptureFlags.itemId, uniqueIds))
        .all(),
    ]);

    const itemsById = new Map<string, PlannedItemRow>();
    for (const r of itemRows) {
      itemsById.set(r.id, r);
    }

    const walletsById = new Map<
      string,
      { id: string; currency: CurrencyCode; kind: WalletKind; archived: boolean }
    >();
    for (const w of walletRows) {
      walletsById.set(w.id, {
        id: w.id,
        currency: w.currency as CurrencyCode,
        kind: (w.kind ?? 'everyday') as WalletKind,
        archived: w.archivedAt !== null && w.archivedAt !== undefined,
      });
    }

    const categoriesById = new Map<
      string,
      { id: string; type: string; hidden: boolean }
    >();
    for (const cat of categoryRows) {
      categoriesById.set(cat.id, {
        id: cat.id,
        type: cat.type,
        hidden: Boolean(cat.hidden),
      });
    }

    const walletLimitSet = new Set<string>();
    for (const cr of creditRows) {
      if (cr.creditLimit !== null && cr.creditLimit !== undefined) {
        walletLimitSet.add(cr.walletId);
      }
    }

    const rawByItemId = new Map<string, string>();
    for (const r of rawRows) {
      rawByItemId.set(r.itemId, r.rawText);
    }

    const templatesById = new Map<string, CaptureTemplate>();
    const templatesBySourceFp = new Map<string, CaptureTemplate>();
    for (const tr of templateRows) {
      const parsed = parseTemplateRow(tr);
      templatesById.set(parsed.id, parsed);
      templatesBySourceFp.set(`${parsed.source}\0${parsed.fingerprint}`, parsed);
    }

    const flaggedItemIds = new Set<string>();
    for (const f of flagRows) {
      flaggedItemIds.add(f.itemId);
    }

    const results: BatchConfirmResult['results'] = [];

    for (const id of body.ids) {
      const item = itemsById.get(id);
      if (!item) {
        results.push({ id, ok: false, code: 'NOT_FOUND' });
        continue;
      }
      if (item.status !== 'waiting') {
        results.push({ id, ok: false, code: 'ALREADY_RESOLVED' });
        continue;
      }

      if (item.kind === 'capture') {
        try {
          if (flaggedItemIds.has(item.id)) {
            throw new ApiError('NEEDS_REVIEW', 422, 'Item needs review');
          }
          const draft = item.draft
            ? (JSON.parse(item.draft) as CaptureDraft)
            : null;
          const meta = item.meta ? (JSON.parse(item.meta) as CaptureMeta) : null;
          const entryInput = buildEntryInputFromCaptureDraft(draft, item.dueOn);

          const wallet = walletsById.get(entryInput.walletId);
          if (!wallet) {
            throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
          }
          if (wallet.archived) {
            throw new ApiError('VALIDATION', 422, 'Wallet is archived');
          }
          if (draft?.currency && draft.currency !== wallet.currency) {
            throw new ApiError('NEEDS_AMOUNT', 422, 'Cần nhập số tiền theo tiền của ví');
          }
          if (!isValidAmount(entryInput.amount, wallet.currency)) {
            throw new ApiError('VALIDATION', 422, 'Invalid amount');
          }

          const category = categoriesById.get(entryInput.categoryId);
          if (!category) {
            throw new ApiError('NOT_FOUND', 404, 'Category not found');
          }
          if (category.type !== entryInput.type || category.hidden) {
            throw new ApiError('VALIDATION', 422, 'Invalid category');
          }

          const rawText = rawByItemId.get(item.id) ?? null;
          let existingTemplate: CaptureTemplate | null = null;
          if (meta?.templateId) {
            existingTemplate = templatesById.get(meta.templateId) ?? null;
          }
          if (existingTemplate === null && rawText !== null && meta?.source) {
            const normText = normaliseCaptureText(null, rawText);
            const rawFp = fingerprintOf(
              meta.source,
              skeletonOf(tokenizeCapture(normText)),
            );
            existingTemplate =
              templatesBySourceFp.get(`${meta.source}\0${rawFp}`) ?? null;
          }

          const txId = newId();
          const v = personalVersionExpr(user.id);
          const confirmed = extractConfirmedForLearning(
            entryInput,
            wallet.currency,
            draft,
          );
          const { stmts: learningStmts, learnedTemplate } =
            buildLearningAndCleanupStmts({
              db,
              userId: user.id,
              itemId: item.id,
              meta,
              draft,
              rawText,
              existingTemplate,
              walletHasLimit: walletLimitSet.has(wallet.id),
              confirmed,
              now,
            });

          const updateItemStmt = db
            .update(personalPlannedItems)
            .set({
              status: 'confirmed',
              transactionId: txId,
              resolvedAt: now,
            })
            .where(
              and(
                eq(personalPlannedItems.id, item.id),
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.status, 'waiting'),
              ),
            ) as unknown as BatchItem<'sqlite'>;

          const insertTxStmt = db.insert(personalTransactions).values({
            id: txId,
            userId: user.id,
            walletId: wallet.id,
            type: entryInput.type,
            amount: entryInput.amount,
            categoryId: entryInput.categoryId,
            transferId: null,
            date: entryInput.date,
            time: entryInput.time ?? null,
            note: entryInput.note ?? null,
            excludeFromReports: entryInput.excludeFromReports ? 1 : 0,
            source: 'capture',
            externalRef: item.refKey,
            createdAt: now,
            updatedAt: now,
            syncVersion: v,
          }) as unknown as BatchItem<'sqlite'>;

          const balanceStmts = walletBalanceDeltaStmts(
            db,
            user.id,
            [
              {
                walletId: wallet.id,
                netDelta: signedPersonalAmount(
                  entryInput.type,
                  entryInput.amount,
                ),
                countDelta: 1,
                needsReplay: walletNeedsReplay(wallet),
              },
            ],
            now,
          );

          await commitPersonalWrite(db, user.id, () => [
            updateItemStmt,
            insertTxStmt,
            ...balanceStmts,
            ...learningStmts,
          ]);

          item.status = 'confirmed';
          if (learnedTemplate) {
            if (existingTemplate) {
              templatesBySourceFp.delete(
                `${existingTemplate.source}\0${existingTemplate.fingerprint}`,
              );
            }
            templatesById.set(learnedTemplate.id, learnedTemplate);
            templatesBySourceFp.set(
              `${learnedTemplate.source}\0${learnedTemplate.fingerprint}`,
              learnedTemplate,
            );
          }

          results.push({ id, ok: true });
        } catch (err) {
          if (err instanceof ApiError) {
            results.push({ id, ok: false, code: err.code });
          } else if (isDbError(err, 'UNIQUE')) {
            results.push({ id, ok: false, code: 'ALREADY_RESOLVED' });
          } else {
            results.push({ id, ok: false, code: 'INTERNAL' });
          }
        }
        continue;
      }

      // Non-capture planned item (#117)
      const handler = plannedKinds[item.kind];
      if (!handler) {
        results.push({ id, ok: false, code: 'VALIDATION' });
        continue;
      }

      try {
        const { transactionId, extra } = await handler.confirm(
          db,
          user.id,
          item,
          {},
          now,
        );
        const updateItemStmt = db
          .update(personalPlannedItems)
          .set({
            status: 'confirmed',
            transactionId,
            resolvedAt: now,
          })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>;

        await db.batch([updateItemStmt, ...extra] as [
          BatchItem<'sqlite'>,
          ...BatchItem<'sqlite'>[],
        ]);
        item.status = 'confirmed';
        results.push({ id, ok: true });
      } catch (err) {
        if (err instanceof ApiError) {
          results.push({ id, ok: false, code: err.code });
        } else if (isDbError(err, 'UNIQUE')) {
          results.push({ id, ok: false, code: 'ALREADY_RESOLVED' });
        } else {
          results.push({ id, ok: false, code: 'INTERNAL' });
        }
      }
    }

    const response: BatchConfirmResult = { results };
    return c.json(response, 200);
  });

  // Query cost: 3
  app.get('/me/personal/inbox/learned', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const [templateRows, accountRows, memoryRows] = await Promise.all([
      db
        .select({
          id: personalCaptureTemplates.id,
          source: personalCaptureTemplates.source,
          kind: personalCaptureTemplates.kind,
          uses: personalCaptureTemplates.uses,
          streak: personalCaptureTemplates.streak,
          lastUsedAt: personalCaptureTemplates.lastUsedAt,
        })
        .from(personalCaptureTemplates)
        .where(eq(personalCaptureTemplates.userId, user.id))
        .orderBy(desc(personalCaptureTemplates.lastUsedAt))
        .all(),
      db
        .select({
          source: personalCaptureAccounts.source,
          last4: personalCaptureAccounts.last4,
          walletId: personalCaptureAccounts.walletId,
        })
        .from(personalCaptureAccounts)
        .where(eq(personalCaptureAccounts.userId, user.id))
        .orderBy(
          asc(personalCaptureAccounts.source),
          asc(personalCaptureAccounts.last4),
        )
        .all(),
      db
        .select({
          merchantKey: personalMerchantMemory.merchantKey,
          categoryId: personalMerchantMemory.categoryId,
          walletId: personalMerchantMemory.walletId,
          count: personalMerchantMemory.count,
        })
        .from(personalMerchantMemory)
        .where(eq(personalMerchantMemory.userId, user.id))
        .all(),
    ]);

    const merchantTotals = new Map<
      string,
      {
        merchantKey: string;
        categoryId: string | null;
        walletId: string | null;
        count: number;
      }
    >();
    for (const r of memoryRows) {
      const cat = r.categoryId || null;
      const wal = r.walletId || null;
      const mapKey = `${r.merchantKey}\0${cat ?? ''}\0${wal ?? ''}`;
      const existing = merchantTotals.get(mapKey);
      if (existing) {
        existing.count += r.count;
      } else {
        merchantTotals.set(mapKey, {
          merchantKey: r.merchantKey,
          categoryId: cat,
          walletId: wal,
          count: r.count,
        });
      }
    }

    const merchants = [...merchantTotals.values()].sort((a, b) => {
      if (a.count !== b.count) return b.count - a.count;
      return a.merchantKey.localeCompare(b.merchantKey);
    });

    const response: LearnedResponse = {
      templates: templateRows.map((r) => ({
        id: r.id,
        source: r.source,
        kind: r.kind,
        uses: r.uses,
        trusted: r.streak >= TRUST_STREAK,
        lastUsedAt: r.lastUsedAt,
      })),
      accounts: accountRows,
      merchants,
    };

    return c.json(response, 200);
  });

  // Query cost: 1
  app.delete('/me/personal/inbox/learned/templates/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);

    const deleted = await db
      .delete(personalCaptureTemplates)
      .where(
        and(
          eq(personalCaptureTemplates.id, id),
          eq(personalCaptureTemplates.userId, user.id),
        ),
      )
      .returning({ id: personalCaptureTemplates.id })
      .get();

    if (!deleted) {
      throw new ApiError('NOT_FOUND', 404, 'Template not found');
    }

    return c.body(null, 204);
  });

  // Query cost: 1
  app.delete(
    '/me/personal/inbox/learned/accounts/:source/:last4',
    requirePersonal,
    async (c) => {
      const user = (await getSessionUser(c))!;
      const source = c.req.param('source');
      const last4 = c.req.param('last4');
      const db = getDb(c.env);

      const deleted = await db
        .delete(personalCaptureAccounts)
        .where(
          and(
            eq(personalCaptureAccounts.userId, user.id),
            eq(personalCaptureAccounts.source, source),
            eq(personalCaptureAccounts.last4, last4),
          ),
        )
        .returning({ last4: personalCaptureAccounts.last4 })
        .get();

      if (!deleted) {
        throw new ApiError('NOT_FOUND', 404, 'Account hint not found');
      }

      return c.body(null, 204);
    },
  );

  // Query cost: 1
  app.delete(
    '/me/personal/inbox/learned/merchants/:merchantKey',
    requirePersonal,
    async (c) => {
      const user = (await getSessionUser(c))!;
      const mKey = c.req.param('merchantKey');
      const db = getDb(c.env);

      const deleted = await db
        .delete(personalMerchantMemory)
        .where(
          and(
            eq(personalMerchantMemory.userId, user.id),
            eq(personalMerchantMemory.merchantKey, mKey),
          ),
        )
        .returning({ merchantKey: personalMerchantMemory.merchantKey })
        .all();

      if (deleted.length === 0) {
        throw new ApiError('NOT_FOUND', 404, 'Merchant memory not found');
      }

      return c.body(null, 204);
    },
  );

  // Query cost: 1
  app.get('/me/personal/inbox/dismissed-match', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const amountParam = c.req.query('amount');
    const currencyParam = c.req.query('currency');
    const atParam = c.req.query('at');

    if (!amountParam || !/^\d+$/.test(amountParam.trim())) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }
    const amount = Number(amountParam.trim());
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }

    if (!atParam || atParam.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid at');
    }
    const parsedAt = parseOccurredAt(atParam);
    if (!parsedAt) {
      throw new ApiError('VALIDATION', 422, 'Invalid at');
    }

    const currency = (currencyParam?.trim() || 'VND').toUpperCase();
    const db = getDb(c.env);
    const now = new Date();
    const todayVn = vnDate(now);
    const thirtyDaysAgoIso = new Date(
      now.getTime() - DISMISSED_RETENTION_DAYS * DAY_MS,
    ).toISOString();

    const targetDate = vnDate(parsedAt.date);
    const sqlFrom = addDaysYmd(targetDate, -2);
    const sqlTo = addDaysYmd(targetDate, 2);
    const dayFrom = addDaysYmd(targetDate, -1);
    const dayTo = addDaysYmd(targetDate, 1);
    const atMs = parsedAt.date.getTime();

    const rows = await db
      .select()
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, user.id),
          eq(personalPlannedItems.kind, 'capture'),
          eq(personalPlannedItems.status, 'dismissed'),
          gte(personalPlannedItems.resolvedAt, thirtyDaysAgoIso),
          gte(personalPlannedItems.dueOn, sqlFrom),
          lte(personalPlannedItems.dueOn, sqlTo),
        ),
      )
      .orderBy(desc(personalPlannedItems.resolvedAt))
      .all();

    for (const row of rows) {
      if (!row.draft || !row.meta) continue;
      const draft = JSON.parse(row.draft) as CaptureDraft;
      const meta = JSON.parse(row.meta) as CaptureMeta;

      if (draft.amount !== amount) continue;
      if ((draft.currency ?? 'VND').toUpperCase() !== currency) continue;

      let withinWindow: boolean;
      if (parsedAt.hasTime) {
        const itemMs = Date.parse(draft.occurredAt);
        withinWindow = !Number.isNaN(itemMs) && Math.abs(atMs - itemMs) <= DAY_MS;
      } else {
        withinWindow = row.dueOn >= dayFrom && row.dueOn <= dayTo;
      }

      if (!withinWindow) continue;

      const item: InboxItemView = {
        id: row.id,
        kind: row.kind as PlannedItemView['kind'],
        ruleId: row.ruleId ?? null,
        dueOn: row.dueOn,
        draft: JSON.parse(row.draft) as RecurringDraft,
        status: row.status as PlannedItemView['status'],
        meta: JSON.parse(row.meta) as Record<string, unknown>,
        createdOn: row.createdOn,
        capture: {
          draft,
          meta,
          hasRaw: false,
          flags: [],
          looksFine: false,
        },
        waitingDays: daysBetweenYmd(row.createdOn, todayVn),
      };
      return c.json({ item }, 200);
    }

    return c.json({ item: null }, 200);
  });

  // Query cost: <= 5
  app.post('/me/personal/inbox/:id/dismiss', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const body = await parseOptionalJson(c);

    let reason: 'not_payment' | 'duplicate' | undefined;
    if (body.reason !== undefined && body.reason !== null) {
      if (body.reason !== 'not_payment' && body.reason !== 'duplicate') {
        throw new ApiError('VALIDATION', 422, 'Invalid reason');
      }
      reason = body.reason;
    }

    const db = getDb(c.env);
    const item = await db
      .select()
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.id, id),
          eq(personalPlannedItems.userId, user.id),
        ),
      )
      .get();

    if (!item) {
      throw new ApiError('NOT_FOUND', 404, 'Inbox item not found');
    }
    if (item.kind !== 'capture') {
      throw new ApiError('VALIDATION', 422, 'Only capture items can be dismissed here');
    }
    if (item.status !== 'waiting') {
      throw new ApiError('ALREADY_RESOLVED', 409, 'Inbox item already resolved');
    }

    const now = new Date().toISOString();
    const meta = item.meta ? (JSON.parse(item.meta) as StoredCaptureMeta) : null;
    const stmts: BatchItem<'sqlite'>[] = [];

    if (reason === 'not_payment' && meta?.source) {
      const [rawRow, tplById] = await Promise.all([
        db
          .select({ rawText: personalCaptureRaw.rawText })
          .from(personalCaptureRaw)
          .where(
            and(
              eq(personalCaptureRaw.itemId, item.id),
              eq(personalCaptureRaw.userId, user.id),
            ),
          )
          .get(),
        meta.templateId
          ? db
              .select()
              .from(personalCaptureTemplates)
              .where(
                and(
                  eq(personalCaptureTemplates.id, meta.templateId),
                  eq(personalCaptureTemplates.userId, user.id),
                ),
              )
              .get()
          : Promise.resolve(undefined),
      ]);

      if (rawRow) {
        const normText = normaliseCaptureText(null, rawRow.rawText);
        let existingTemplate: CaptureTemplate | null = tplById
          ? parseTemplateRow(tplById)
          : null;

        if (existingTemplate === null) {
          const rawFp = fingerprintOf(
            meta.source,
            skeletonOf(tokenizeCapture(normText)),
          );
          const tplByFp = await db
            .select()
            .from(personalCaptureTemplates)
            .where(
              and(
                eq(personalCaptureTemplates.userId, user.id),
                eq(personalCaptureTemplates.source, meta.source),
                eq(personalCaptureTemplates.fingerprint, rawFp),
              ),
            )
            .get();
          if (tplByFp) {
            existingTemplate = parseTemplateRow(tplByFp);
          }
        }

        const tpl = learnNotPayment(meta.source, normText, existingTemplate);

        if (existingTemplate !== null) {
          stmts.push(
            db
              .update(personalCaptureTemplates)
              .set({
                fingerprint: tpl.fingerprint,
                slots: JSON.stringify(tpl.slots),
                kind: tpl.kind,
                uses: tpl.uses,
                corrections: tpl.corrections,
                streak: tpl.streak,
                lastUsedAt: now,
              })
              .where(
                and(
                  eq(personalCaptureTemplates.id, existingTemplate.id),
                  eq(personalCaptureTemplates.userId, user.id),
                ),
              ) as unknown as BatchItem<'sqlite'>,
          );
        } else {
          stmts.push(
            db
              .insert(personalCaptureTemplates)
              .values({
                id: newId(),
                userId: user.id,
                source: tpl.source,
                fingerprint: tpl.fingerprint,
                slots: JSON.stringify(tpl.slots),
                kind: tpl.kind,
                uses: tpl.uses,
                corrections: tpl.corrections,
                streak: tpl.streak,
                lastUsedAt: now,
              })
              .onConflictDoUpdate({
                target: [
                  personalCaptureTemplates.userId,
                  personalCaptureTemplates.source,
                  personalCaptureTemplates.fingerprint,
                ],
                set: {
                  slots: JSON.stringify(tpl.slots),
                  kind: 'not_payment',
                  uses: sql`${personalCaptureTemplates.uses} + 1`,
                  streak: sql`${personalCaptureTemplates.streak} + 1`,
                  lastUsedAt: now,
                },
              }) as unknown as BatchItem<'sqlite'>,
          );
        }
      }
    }

    const nextMeta =
      meta && reason ? JSON.stringify({ ...meta, dismissReason: reason }) : item.meta;

    stmts.push(
      db
        .update(personalPlannedItems)
        .set({
          status: 'dismissed',
          resolvedAt: now,
          meta: nextMeta,
        })
        .where(
          and(
            eq(personalPlannedItems.id, item.id),
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        ) as unknown as BatchItem<'sqlite'>,
      db
        .delete(personalCaptureRaw)
        .where(
          and(
            eq(personalCaptureRaw.itemId, item.id),
            eq(personalCaptureRaw.userId, user.id),
          ),
        ) as unknown as BatchItem<'sqlite'>,
      db
        .delete(personalCaptureFlags)
        .where(eq(personalCaptureFlags.itemId, item.id)) as unknown as BatchItem<'sqlite'>,
    );

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    return c.json({ ok: true }, 200);
  });

  // Query cost: 2
  app.post('/me/personal/inbox/:id/restore', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);

    const item = await db
      .select()
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.id, id),
          eq(personalPlannedItems.userId, user.id),
        ),
      )
      .get();

    if (!item) {
      throw new ApiError('NOT_FOUND', 404, 'Inbox item not found');
    }
    if (item.kind !== 'capture') {
      throw new ApiError('VALIDATION', 422, 'Only capture items can be restored');
    }
    const parsedMeta = item.meta ? (JSON.parse(item.meta) as StoredCaptureMeta) : null;
    const isNotPaymentWaiting = item.status === 'waiting' && Boolean(parsedMeta?.notPayment);

    if (item.status !== 'dismissed' && !isNotPaymentWaiting) {
      throw new ApiError('ALREADY_RESOLVED', 409, 'Inbox item is not dismissed');
    }

    if (item.status === 'dismissed') {
      const thirtyDaysAgoIso = new Date(
        Date.now() - DISMISSED_RETENTION_DAYS * DAY_MS,
      ).toISOString();
      if (!item.resolvedAt || item.resolvedAt < thirtyDaysAgoIso) {
        throw new ApiError(
          'VALIDATION',
          422,
          'Dismissed item can no longer be restored',
        );
      }
    }

    let nextMeta = item.meta;
    if (parsedMeta) {
      if (
        parsedMeta.alreadyInGroup !== undefined ||
        parsedMeta.dismissReason !== undefined ||
        parsedMeta.notPayment
      ) {
        const cleaned: StoredCaptureMeta = { ...parsedMeta, notPayment: false };
        delete cleaned.alreadyInGroup;
        delete cleaned.dismissReason;
        nextMeta = JSON.stringify(cleaned);
      }
    }

    await db
      .update(personalPlannedItems)
      .set({
        status: 'waiting',
        resolvedAt: null,
        meta: nextMeta,
      })
      .where(
        and(
          eq(personalPlannedItems.id, item.id),
          eq(personalPlannedItems.userId, user.id),
          eq(personalPlannedItems.status, item.status),
        ),
      )
      .run();

    return c.json({ ok: true }, 200);
  });

  // Query cost: <= 7
  app.post('/me/personal/inbox/:id/resolve', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const matchKind = body.matchKind;
    if (
      matchKind !== 'transaction' &&
      matchKind !== 'item' &&
      matchKind !== 'group_expense' &&
      matchKind !== 'group_payment'
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid matchKind');
    }

    const matchId = body.matchId;
    if (typeof matchId !== 'string' || matchId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid matchId');
    }

    if (typeof body.same !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'same must be a boolean');
    }
    const same = body.same;

    const db = getDb(c.env);
    const item = await db
      .select()
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.id, id),
          eq(personalPlannedItems.userId, user.id),
        ),
      )
      .get();

    if (!item) {
      throw new ApiError('NOT_FOUND', 404, 'Inbox item not found');
    }
    if (item.kind !== 'capture') {
      throw new ApiError('VALIDATION', 422, 'Only capture items can be resolved');
    }
    if (item.status !== 'waiting') {
      throw new ApiError('ALREADY_RESOLVED', 409, 'Inbox item already resolved');
    }

    const itemDraft = item.draft ? (JSON.parse(item.draft) as CaptureDraft) : null;
    const itemMeta = item.meta ? (JSON.parse(item.meta) as StoredCaptureMeta) : null;
    const now = new Date().toISOString();

    // "Different": delete that flag only (and remember it so D3 does not re-add it)
    if (!same) {
      const flagKey = `${matchKind}:${matchId}`;
      const ignoredSet = getIgnoredFlags(itemMeta);
      ignoredSet.add(flagKey);
      const nextMeta = itemMeta
        ? JSON.stringify({ ...itemMeta, ignoredFlags: [...ignoredSet] })
        : item.meta;

      const stmts: BatchItem<'sqlite'>[] = [
        db
          .delete(personalCaptureFlags)
          .where(
            and(
              eq(personalCaptureFlags.itemId, item.id),
              eq(personalCaptureFlags.matchKind, matchKind),
              eq(personalCaptureFlags.matchId, matchId),
            ),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .update(personalPlannedItems)
          .set({ meta: nextMeta })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      ];

      if (matchKind === 'item') {
        stmts.push(
          db
            .delete(personalCaptureFlags)
            .where(
              and(
                eq(personalCaptureFlags.itemId, matchId),
                eq(personalCaptureFlags.matchKind, 'item'),
                eq(personalCaptureFlags.matchId, item.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );
      }

      await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      return c.json({ ok: true }, 200);
    }

    // "Same" — D4 / D5
    if (matchKind === 'transaction') {
      const tx = await db
        .select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          time: personalTransactions.time,
          note: personalTransactions.note,
        })
        .from(personalTransactions)
        .where(
          and(
            eq(personalTransactions.id, matchId),
            eq(personalTransactions.userId, user.id),
          ),
        )
        .get();

      if (!tx) {
        throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
      }

      const walletIdsToLoad = [tx.walletId];
      if (itemDraft?.walletId && itemDraft.walletId !== tx.walletId) {
        walletIdsToLoad.push(itemDraft.walletId);
      }

      const walletRows = await db
        .select({
          id: personalWallets.id,
          currency: personalWallets.currency,
          isDefault: personalWallets.isDefault,
          kind: personalWalletSettings.kind,
          archivedAt: personalWalletSettings.archivedAt,
        })
        .from(personalWallets)
        .leftJoin(
          personalWalletSettings,
          eq(personalWalletSettings.walletId, personalWallets.id),
        )
        .where(
          and(
            eq(personalWallets.userId, user.id),
            inArray(personalWallets.id, walletIdsToLoad),
          ),
        )
        .all();

      const walletById = new Map(walletRows.map((w) => [w.id, w]));
      const oldWallet = walletById.get(tx.walletId);

      let nextTime = tx.time;
      if ((!tx.time || tx.time.trim().length === 0) && itemDraft?.occurredAt) {
        const dt = new Date(itemDraft.occurredAt);
        if (!Number.isNaN(dt.getTime())) {
          nextTime = vnTimeHHMM(dt);
        }
      }

      let nextNote = tx.note;
      if (
        (!tx.note || tx.note.trim().length === 0) &&
        itemDraft?.merchant &&
        itemDraft.merchant.trim().length > 0
      ) {
        nextNote = itemDraft.merchant.trim();
      }

      let nextWalletId = tx.walletId;
      let moveWallet = false;
      const targetWallet =
        itemDraft?.walletId && itemDraft.walletId !== tx.walletId
          ? walletById.get(itemDraft.walletId)
          : undefined;
      if (
        oldWallet?.isDefault === 1 &&
        targetWallet &&
        !targetWallet.archivedAt &&
        targetWallet.currency === oldWallet.currency
      ) {
        nextWalletId = targetWallet.id;
        moveWallet = true;
      }

      const txChanged =
        nextTime !== tx.time ||
        nextNote !== tx.note ||
        nextWalletId !== tx.walletId;

      const stmts: BatchItem<'sqlite'>[] = [];
      if (txChanged) {
        const v = personalVersionExpr(user.id);
        stmts.push(
          db
            .update(personalTransactions)
            .set({
              time: nextTime,
              note: nextNote,
              walletId: nextWalletId,
              updatedAt: now,
              syncVersion: v,
            })
            .where(
              and(
                eq(personalTransactions.id, tx.id),
                eq(personalTransactions.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );

        if (moveWallet && oldWallet && targetWallet) {
          stmts.push(
            ...walletBalanceDeltaStmts(
              db,
              user.id,
              [
                {
                  walletId: oldWallet.id,
                  netDelta: -signedPersonalAmount(
                    tx.type as PersonalEntryType,
                    tx.amount,
                  ),
                  countDelta: -1,
                  needsReplay: walletNeedsReplay({
                    currency: oldWallet.currency as CurrencyCode,
                    kind: (oldWallet.kind ?? 'everyday') as WalletKind,
                  }),
                },
                {
                  walletId: targetWallet.id,
                  netDelta: signedPersonalAmount(
                    tx.type as PersonalEntryType,
                    tx.amount,
                  ),
                  countDelta: 1,
                  needsReplay: walletNeedsReplay({
                    currency: targetWallet.currency as CurrencyCode,
                    kind: (targetWallet.kind ?? 'everyday') as WalletKind,
                  }),
                },
              ],
              now,
            ),
          );
        }
      }

      const nextMeta = itemMeta
        ? JSON.stringify({ ...itemMeta, dismissReason: 'same' })
        : item.meta;
      stmts.push(
        db
          .update(personalPlannedItems)
          .set({
            status: 'dismissed',
            resolvedAt: now,
            meta: nextMeta,
          })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .delete(personalCaptureRaw)
          .where(
            and(
              eq(personalCaptureRaw.itemId, item.id),
              eq(personalCaptureRaw.userId, user.id),
            ),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .delete(personalCaptureFlags)
          .where(eq(personalCaptureFlags.itemId, item.id)) as unknown as BatchItem<'sqlite'>,
      );

      await commitPersonalWrite(db, user.id, () => stmts);
      return c.json({ ok: true }, 200);
    }

    if (matchKind === 'item') {
      if (matchId === item.id) {
        throw new ApiError('VALIDATION', 422, 'Cannot resolve an item against itself');
      }

      const other = await db
        .select()
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.id, matchId),
            eq(personalPlannedItems.userId, user.id),
          ),
        )
        .get();

      if (!other) {
        throw new ApiError('NOT_FOUND', 404, 'Matched item not found');
      }
      if (other.kind !== 'capture') {
        throw new ApiError('VALIDATION', 422, 'Matched item is not a capture item');
      }
      if (other.status !== 'waiting') {
        throw new ApiError('ALREADY_RESOLVED', 409, 'Matched item already resolved');
      }

      const otherDraft = other.draft
        ? (JSON.parse(other.draft) as CaptureDraft)
        : null;
      const itemTs = itemDraft?.occurredAt ? Date.parse(itemDraft.occurredAt) : NaN;
      const otherTs = otherDraft?.occurredAt
        ? Date.parse(otherDraft.occurredAt)
        : NaN;

      let keeper = other;
      let dismissed = item;
      if (!Number.isNaN(itemTs) && !Number.isNaN(otherTs)) {
        if (itemTs < otherTs) {
          keeper = item;
          dismissed = other;
        }
      } else if (item.createdOn < other.createdOn) {
        keeper = item;
        dismissed = other;
      }

      const keeperDraft = keeper.draft
        ? (JSON.parse(keeper.draft) as CaptureDraft)
        : null;
      const dismissedDraft = dismissed.draft
        ? (JSON.parse(dismissed.draft) as CaptureDraft)
        : null;
      const dismissedMeta = dismissed.meta
        ? (JSON.parse(dismissed.meta) as StoredCaptureMeta)
        : null;

      let keeperDraftChanged = false;
      if (keeperDraft && dismissedDraft) {
        if (!keeperDraft.merchant && dismissedDraft.merchant) {
          keeperDraft.merchant = dismissedDraft.merchant;
          keeperDraftChanged = true;
        }
        if (!keeperDraft.categoryId && dismissedDraft.categoryId) {
          keeperDraft.categoryId = dismissedDraft.categoryId;
          keeperDraftChanged = true;
        }
        if (dismissedDraft.walletId && dismissedDraft.walletId !== keeperDraft.walletId) {
          if (!keeperDraft.walletId) {
            keeperDraft.walletId = dismissedDraft.walletId;
            keeperDraftChanged = true;
          } else {
            const kw = await db
              .select({ isDefault: personalWallets.isDefault })
              .from(personalWallets)
              .where(
                and(
                  eq(personalWallets.id, keeperDraft.walletId),
                  eq(personalWallets.userId, user.id),
                ),
              )
              .get();
            if (kw?.isDefault === 1) {
              keeperDraft.walletId = dismissedDraft.walletId;
              keeperDraftChanged = true;
            }
          }
        }
      }

      const nextDismissedMeta = dismissedMeta
        ? JSON.stringify({ ...dismissedMeta, dismissReason: 'same' })
        : dismissed.meta;

      const stmts: BatchItem<'sqlite'>[] = [];
      if (keeperDraftChanged && keeperDraft) {
        stmts.push(
          db
            .update(personalPlannedItems)
            .set({ draft: JSON.stringify(keeperDraft) })
            .where(
              and(
                eq(personalPlannedItems.id, keeper.id),
                eq(personalPlannedItems.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );
      }

      stmts.push(
        db
          .update(personalPlannedItems)
          .set({
            status: 'dismissed',
            resolvedAt: now,
            meta: nextDismissedMeta,
          })
          .where(
            and(
              eq(personalPlannedItems.id, dismissed.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .delete(personalCaptureRaw)
          .where(
            and(
              eq(personalCaptureRaw.itemId, dismissed.id),
              eq(personalCaptureRaw.userId, user.id),
            ),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .delete(personalCaptureFlags)
          .where(
            eq(personalCaptureFlags.itemId, dismissed.id),
          ) as unknown as BatchItem<'sqlite'>,
        db
          .delete(personalCaptureFlags)
          .where(
            and(
              eq(personalCaptureFlags.itemId, keeper.id),
              eq(personalCaptureFlags.matchKind, 'item'),
              eq(personalCaptureFlags.matchId, dismissed.id),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );

      await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      return c.json({ ok: true }, 200);
    }

    // matchKind === 'group_expense' | 'group_payment' (D5)
    const ownedTx = await db
      .select({ tripId: transactions.tripId })
      .from(transactions)
      .innerJoin(participants, eq(participants.tripId, transactions.tripId))
      .innerJoin(trips, eq(trips.id, transactions.tripId))
      .where(
        and(
          eq(transactions.rootId, matchId),
          eq(participants.userId, user.id),
          eq(participants.status, 'active'),
          isNull(trips.deleteAfter),
        ),
      )
      .orderBy(desc(transactions.isLatest))
      .limit(1)
      .get();

    if (!ownedTx) {
      throw new ApiError('NOT_FOUND', 404, 'Group transaction not found');
    }

    const stmts: BatchItem<'sqlite'>[] = [];
    if (itemDraft?.walletId) {
      const [wallet, existingLink] = await Promise.all([
        db
          .select({
            id: personalWallets.id,
            currency: personalWallets.currency,
          })
          .from(personalWallets)
          .where(
            and(
              eq(personalWallets.id, itemDraft.walletId),
              eq(personalWallets.userId, user.id),
            ),
          )
          .get(),
        db
          .select({
            categoryId: personalGroupLinks.categoryId,
            intent: personalGroupLinks.intent,
            excludeFromReports: personalGroupLinks.excludeFromReports,
          })
          .from(personalGroupLinks)
          .where(
            and(
              eq(personalGroupLinks.userId, user.id),
              eq(personalGroupLinks.rootId, matchId),
            ),
          )
          .get(),
      ]);

      if (wallet && wallet.currency === 'VND') {
        const v = personalVersionExpr(user.id);
        stmts.push(
          personalBumpStatement(db, user.id),
          db
            .insert(personalGroupLinks)
            .values({
              userId: user.id,
              rootId: matchId,
              tripId: ownedTx.tripId,
              walletId: wallet.id,
              categoryId: existingLink?.categoryId ?? null,
              intent:
                existingLink?.intent === 'shared' || existingLink?.intent === 'loan'
                  ? existingLink.intent
                  : null,
              excludeFromReports: existingLink?.excludeFromReports ?? 0,
              createdAt: now,
              updatedAt: now,
              syncVersion: v as unknown as number,
            })
            .onConflictDoUpdate({
              target: [personalGroupLinks.userId, personalGroupLinks.rootId],
              set: {
                tripId: ownedTx.tripId,
                walletId: wallet.id,
                updatedAt: now,
                syncVersion: v as unknown as number,
              },
            }) as unknown as BatchItem<'sqlite'>,
        );
      }
    }

    const nextMeta = JSON.stringify({
      ...(itemMeta ?? {}),
      alreadyInGroup: true,
    });
    stmts.push(
      db
        .update(personalPlannedItems)
        .set({
          status: 'dismissed',
          resolvedAt: now,
          meta: nextMeta,
        })
        .where(
          and(
            eq(personalPlannedItems.id, item.id),
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        ) as unknown as BatchItem<'sqlite'>,
      db
        .delete(personalCaptureRaw)
        .where(
          and(
            eq(personalCaptureRaw.itemId, item.id),
            eq(personalCaptureRaw.userId, user.id),
          ),
        ) as unknown as BatchItem<'sqlite'>,
      db
        .delete(personalCaptureFlags)
        .where(eq(personalCaptureFlags.itemId, item.id)) as unknown as BatchItem<'sqlite'>,
    );

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    return c.json({ ok: true }, 200);
  });

  return app;
}
