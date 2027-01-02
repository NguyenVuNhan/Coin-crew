import { inboxColumns } from './bankChecks';
import { Hono, type Context } from 'hono';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { pictureImportFor } from '@cc/api-auth/me';
import {
  participants,
  personalAssets,
  personalCaptureAccounts,
  personalCaptureFlags,
  personalCaptureRaw,
  personalEntriesToUpdate,
  personalCaptureTemplates,
  personalCategories,
  personalGroupLinks,
  personalImportDetails,
  personalImportItems,
  personalImportReplaced,
  personalImports,
  personalMerchantMemory,
  personalPlannedItems,
  personalTags,
  personalTermDeposits,
  personalTransactionFx,
  personalTransactions,
  personalTransactionTags,
  personalWalletCredit,
  personalWalletSettings,
  personalWallets,
  transactions,
  trips,
} from '@cc/api-db/schema';
import { markReachedGoals } from '@cc/api-db/savingGoals';
import { personalActivityStmt, personalBatchActivityStmt } from '@cc/api-db/personalActivity';
import { commitPersonalWrite, personalBumpStatement, personalVersionExpr } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import {
  TRUST_STREAK,
  entryChanges,
  fingerprintOf,
  isLikelyDuplicate,
  learnCapture,
  learnNotPayment,
  looksFine,
  correctedFields,
  merchantKey,
  normaliseCaptureText,
  skeletonOf,
  tokenizeCapture,
  type CaptureSlot,
  type CaptureTemplate,
} from '@cc/api-domain';
import {
  isValidAmount,
  timeBucket,
  vnDate,
  type BatchConfirmInput,
  type BatchConfirmResult,
  type BatchDismissInput,
  type BatchDismissResult,
  type CalcEntry,
  type CaptureDraft,
  type CaptureMeta,
  type CaptureRead,
  type CurrencyCode,
  type DupCandidate,
  type EntryInput,
  type EntrySnapshot,
  type InboxFlagSummary,
  type InboxFlagView,
  type InboxImportGroup,
  type InboxItemView,
  type InboxResponse,
  type LearnedResponse,
  type PersonalEntryType,
  type PlannedItemView,
  type RecurringDraft,
  type TimeBucket,
  type WalletKind,
  addDaysUtc,
} from '@cc/core';
import { isValidQuantity } from '@cc/core-capture';
import { parseOccurredAt } from '../capture/ingest';
import { readSharing } from '@cc/api-db/sharing';
import { sampleInsertStmt } from '../capture/samples';
import {
  buildBatchSnapshot,
  snapshotWithDbTags,
  type BatchPreviewItem,
} from './activityLog';
import {
  assetCountDeltaStmts,
  markAllNonVndOrInvestmentReplayStmt,
  signedPersonalAmount,
  walletBalanceDeltaStmts,
} from './balanceCache';
import { deleteTransactionStmts } from './entryDelete';
import { loadEntryFxMap } from './entryFx';
import { parseEntryInput } from './entryInput';
import {
  assertNoOversell,
  loadWalletTrades,
  prepareEntryWrite,
  walletNeedsReplay,
  type EntryWriteOptions,
} from './entryWrite';
import { loadGroupRows } from './groupShares';
import { chunk } from './importWrite';
import { alreadyResolved, confirmWaiting, plannedKinds, type PlannedItemRow, type PlannedKindHandler } from './planned';
import { commitGuardedWrite, personalWriteVersion, requireWriteVersion } from './writeGuards';
import { parseJson } from './validate';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const DISMISSED_RETENTION_DAYS = 30;
const MAX_BATCH_IDS = 15;
const MAX_DISMISS_BATCH_IDS = 200;
const DISMISS_STMT_BATCH_SIZE = 50;

function vnTimeHHMM(d: Date): string {
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${String(vn.getUTCHours()).padStart(2, '0')}:${String(vn.getUTCMinutes()).padStart(2, '0')}`;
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
): EntryInput {
  if (!draft || draft.amount === null || draft.amount <= 0) {
    throw new ApiError('NEEDS_AMOUNT', 422, 'Missing amount');
  }
  if (
    draft.type !== 'expense' &&
    draft.type !== 'income' &&
    draft.type !== 'transfer' &&
    draft.type !== 'buy' &&
    draft.type !== 'sell'
  ) {
    throw new ApiError('VALIDATION', 422, 'Missing entry type');
  }
  if (!draft.walletId) {
    throw new ApiError('VALIDATION', 422, 'Missing wallet');
  }

  const occurred = new Date(draft.occurredAt);
  const validDate = !Number.isNaN(occurred.getTime());
  const date = validDate ? vnDate(occurred) : dueOn;
  const time =
    draft.time !== undefined
      ? draft.time
      : validDate
        ? vnTimeHHMM(occurred)
        : null;
  const note = draft.note ?? draft.merchant ?? null;
  const tags = draft.tags ?? [];

  if (draft.type === 'transfer') {
    if (!draft.toWalletId) {
      throw new ApiError('VALIDATION', 422, 'Missing toWalletId');
    }
    return {
      type: 'transfer',
      fromWalletId: draft.walletId,
      toWalletId: draft.toWalletId,
      amountSent: draft.amount,
      date,
      time,
      note,
      tags,
    };
  }

  if (draft.type === 'buy' || draft.type === 'sell') {
    if (!draft.assetId) {
      throw new ApiError('VALIDATION', 422, 'Missing assetId');
    }
    if (draft.quantity === null || draft.quantity === undefined || draft.quantity <= 0) {
      throw new ApiError('VALIDATION', 422, 'Missing quantity');
    }
    return {
      type: draft.type,
      walletId: draft.walletId,
      assetId: draft.assetId,
      quantity: draft.quantity,
      amount: draft.amount,
      date,
      time,
      note,
      tags,
    };
  }

  if (!draft.categoryId) {
    throw new ApiError('VALIDATION', 422, 'Missing category');
  }

  return {
    type: draft.type,
    walletId: draft.walletId,
    categoryId: draft.categoryId,
    amount: draft.amount,
    date,
    time,
    note,
    tags,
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
  async confirm(db, userId, item, body, now, opts) {
    const draft = item.draft ? (JSON.parse(item.draft) as CaptureDraft) : null;
    const meta = item.meta ? (JSON.parse(item.meta) as CaptureMeta) : null;
    if (meta?.test) throw new ApiError('TEST_ITEM', 409, 'Khoản thử chỉ có thể bỏ qua.');

    const entryInput: EntryInput =
      body.entry ?? buildEntryInputFromCaptureDraft(draft, item.dueOn);

    const txSource = (
      meta?.source === 'sheet' ? 'import_sheet' : 'capture'
    ) as EntryWriteOptions['source'];

    const prepared = await prepareEntryWrite(db, userId, entryInput, {
      source: txSource,
      externalRef: item.refKey,
      now,
      activity: opts?.activity ?? { origin: 'inbox', device: opts?.device ?? null },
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

    const [rawRow, creditRow, tplById, consent] = await Promise.all([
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
      readSharing(db, userId),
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
      markReachedGoals(db, userId),
      ...learningStmts,
    ];

    if (meta?.toUpdate) {
      extra.push(db.insert(personalEntriesToUpdate).values({ userId, transactionId: primaryEntry.id, createdAt: now }));
    }

    // A4: a field read from the notification and then corrected → queue a masked layout sample
    // (same batch that deletes the raw text). Only when the owner shares samples (0048).
    if (consent.answers.samples === 'yes' && rawRow && meta?.source && meta.read) {
      const final: CaptureRead = {
        amount: confirmed.amount,
        direction: confirmed.direction,
        merchant: confirmed.merchant,
        occurredAt: entryInput.date ?? null,
      };
      // Compare dates by VN day: the snapshot keeps the UTC instant, the entry a VN date.
      const readAt = meta.read.occurredAt ? new Date(meta.read.occurredAt) : null;
      const read: CaptureRead = {
        ...meta.read,
        occurredAt:
          readAt && !Number.isNaN(readAt.getTime()) ? vnDate(readAt) : meta.read.occurredAt,
      };
      const fields = correctedFields(read, final);
      if (fields.length > 0) {
        extra.push(
          sampleInsertStmt(db, {
            ownerUserId: userId,
            source: meta.source,
            text: rawRow.rawText,
            reason: 'corrected',
            correctedFields: fields,
            now,
          }),
        );
      }
    }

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

    return { transactionId: primaryEntry.id, extra, entries: prepared.entries };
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

  // Query cost: <= 14 (even with 2,000 waiting sheet items)
  app.get('/me/personal/inbox', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const importFilter = c.req.query('import')?.trim() || null;
    const db = getDb(c.env);
    const now = new Date();
    const nowIso = now.toISOString();
    const todayVn = vnDate(now);
    const thirtyDaysAgoIso = new Date(
      now.getTime() - DISMISSED_RETENTION_DAYS * DAY_MS,
    ).toISOString();

    const rows = await db
      .select(inboxColumns(c.env, user.id, now.toISOString(), true))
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
        imports: [],
      };
      return c.json(empty, 200);
    }

    const captureRows = rows.filter((r) => r.kind === 'capture');
    const waitingCaptureRows = captureRows.filter((r) => r.status === 'waiting');

    // Pre-parse capture drafts & metas
    const parsedCapture = new Map<
      string,
      { draft: CaptureDraft; meta: CaptureMeta }
    >();
    let minDueOn: string | null = null;
    let maxDueOn: string | null = null;
    const foreignCurrencies = new Set<string>();
    const waitingImportIds = new Set<string>();

    for (const r of captureRows) {
      if (!r.draft || !r.meta) continue;
      const draft = JSON.parse(r.draft) as CaptureDraft;
      const meta = JSON.parse(r.meta) as CaptureMeta;
      parsedCapture.set(r.id, { draft, meta });

      if (r.status === 'waiting' && !meta.notPayment) {
        if (meta.importId) {
          waitingImportIds.add(meta.importId);
        }
        if (draft.amount !== null && draft.type !== null) {
          if (minDueOn === null || r.dueOn < minDueOn) minDueOn = r.dueOn;
          if (maxDueOn === null || r.dueOn > maxDueOn) maxDueOn = r.dueOn;
          const draftCur = draft.currency ?? 'VND';
          if (draftCur !== 'VND') {
            foreignCurrencies.add(draftCur);
          }
        }
      }
    }

    const d3From = minDueOn !== null ? addDaysUtc(minDueOn, -2) : null;
    const d3To = maxDueOn !== null ? addDaysUtc(maxDueOn, 2) : null;

    const [
      walletRows,
      rawRows,
      flagRows,
      txCandidates,
      fxCandidates,
      groupRows,
      importRows,
    ] = await Promise.all([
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
      captureRows.length > 0
        ? db
            .select({
              itemId: personalCaptureRaw.itemId,
              expiresAt: personalCaptureRaw.expiresAt,
            })
            .from(personalCaptureRaw)
            .where(
              and(
                eq(personalCaptureRaw.userId, user.id),
                gt(personalCaptureRaw.expiresAt, nowIso),
              ),
            )
            .all()
        : Promise.resolve([]),
      waitingCaptureRows.length > 0
        ? db
            .select({
              itemId: personalCaptureFlags.itemId,
              matchKind: personalCaptureFlags.matchKind,
              matchId: personalCaptureFlags.matchId,
            })
            .from(personalCaptureFlags)
            .innerJoin(
              personalPlannedItems,
              eq(personalPlannedItems.id, personalCaptureFlags.itemId),
            )
            .where(
              and(
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.status, 'waiting'),
              ),
            )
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
              transferId: personalTransactions.transferId,
              parentTxId: personalTransactions.parentTxId,
              assetId: personalTransactions.assetId,
              assetName: personalAssets.name,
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
            .leftJoin(
              personalAssets,
              eq(personalAssets.id, personalTransactions.assetId),
            )
            .where(
              and(
                eq(personalTransactions.userId, user.id),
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
              transferId: personalTransactions.transferId,
              parentTxId: personalTransactions.parentTxId,
              assetId: personalTransactions.assetId,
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
                gte(personalTransactions.date, d3From),
                lte(personalTransactions.date, d3To),
              ),
            )
            .all()
        : Promise.resolve([]),
      d3From !== null && d3To !== null
        ? loadGroupRows(db, user.id, { from: d3From, to: d3To })
        : Promise.resolve([]),
      waitingImportIds.size > 0
        ? db
            .select({
              id: personalImports.id,
              provider: personalImports.provider,
              firstDate: personalImports.firstDate,
              lastDate: personalImports.lastDate,
              createdAt: personalImports.createdAt,
              kind: personalImportDetails.kind,
              bank: personalImportDetails.bank,
            })
            .from(personalImports)
            .leftJoin(
              personalImportDetails,
              and(
                eq(personalImportDetails.importId, personalImports.id),
                eq(personalImportDetails.userId, user.id),
              ),
            )
            .where(eq(personalImports.userId, user.id))
            .orderBy(desc(personalImports.createdAt))
            .all()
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

    // Index D3 candidates by amount so 2,000 waiting items run in O(N + M)
    type D3TxCand = {
      id: string;
      walletId: string;
      type: string;
      amount: number;
      transferId: string | null;
      parentTxId: string | null;
      assetId: string | null;
      currency: string;
      date: string;
      time: string | null;
      createdAt: string;
      createdVn: string;
    };
    const txById = new Map<string, (typeof txCandidates)[number]>();
    const txByAmount = new Map<number, D3TxCand[]>();
    const transferInByTransferId = new Map<string, { walletId: string }>();
    for (const tx of txCandidates) {
      txById.set(tx.id, tx);
      if (tx.type === 'transfer_in' && tx.transferId && tx.parentTxId === null) {
        transferInByTransferId.set(tx.transferId, { walletId: tx.walletId });
      }
      const list = txByAmount.get(tx.amount) ?? [];
      list.push({ ...tx, createdVn: vnDate(new Date(tx.createdAt)) });
      txByAmount.set(tx.amount, list);
    }
    for (const fx of fxCandidates) {
      const list = txByAmount.get(fx.amount) ?? [];
      list.push({ ...fx, createdVn: vnDate(new Date(fx.createdAt)) });
      txByAmount.set(fx.amount, list);
    }

    const groupByAmount = new Map<number, typeof groupRows>();
    for (const g of groupRows) {
      const list = groupByAmount.get(g.total) ?? [];
      list.push(g);
      groupByAmount.set(g.total, list);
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

      const matchingTxs = txByAmount.get(draft.amount);
      const matchingGroups = groupByAmount.get(draft.amount);
      if (!matchingTxs && !matchingGroups) continue;

      const ignored = getIgnoredFlags(meta);

      const occurredDate = new Date(draft.occurredAt);
      const itemVnTime = !Number.isNaN(occurredDate.getTime())
        ? vnTimeHHMM(occurredDate)
        : '00:00';
      const primaryDirection: 'out' | 'in' =
        draft.type === 'income' || draft.type === 'sell' ? 'in' : 'out';
      const itemCandidate: Omit<DupCandidate, 'kind' | 'id'> = {
        amount: draft.amount,
        currency: draft.currency ?? 'VND',
        walletId: draft.walletId,
        at: draft.occurredAt,
        hasTime: true,
        direction: primaryDirection,
      };
      const destCandidate: Omit<DupCandidate, 'kind' | 'id'> | null =
        draft.type === 'transfer' && draft.toWalletId
          ? {
              amount: draft.amount,
              currency: draft.currency ?? 'VND',
              walletId: draft.toWalletId,
              at: draft.occurredAt,
              hasTime: true,
              direction: 'in',
            }
          : null;

      if (matchingTxs) {
        for (const tx of matchingTxs) {
          const parent = tx.parentTxId ? txById.get(tx.parentTxId) : undefined;
          // Skip the internal passthrough leg in the parent's own wallet.
          if (tx.parentTxId !== null && parent && tx.walletId === parent.walletId) continue;

          const matchId = tx.parentTxId ?? tx.id;
          if (ignored.has(`transaction:${matchId}`)) continue;
          if (tx.parentTxId === null && tx.createdVn < r.createdOn) continue;

          const rawTime = tx.parentTxId !== null ? (parent?.time ?? tx.time) : tx.time;
          const txHasTime = rawTime !== null && rawTime.trim().length > 0;
          const timeStr = txHasTime
            ? rawTime!.trim().length === 5
              ? `${rawTime!.trim()}:00`
              : rawTime!.trim()
            : `${itemVnTime}:00`;
          const buildCand = (direction: 'out' | 'in'): DupCandidate => ({
            kind: 'transaction',
            id: matchId,
            amount: tx.amount,
            currency: tx.currency,
            walletId: tx.walletId,
            at: `${tx.date}T${timeStr}+07:00`,
            hasTime: txHasTime,
            direction,
          });

          let matched = false;
          if (tx.parentTxId !== null) {
            if (draft.type === 'expense') {
              matched = tx.type === 'transfer_out' && isLikelyDuplicate(itemCandidate, buildCand('out'));
            } else if (draft.type === 'income') {
              matched = tx.type === 'transfer_in' && isLikelyDuplicate(itemCandidate, buildCand('in'));
            }
          } else if (draft.type === 'expense') {
            matched = tx.type === 'expense' && isLikelyDuplicate(itemCandidate, buildCand('out'));
          } else if (draft.type === 'income') {
            matched = tx.type === 'income' && isLikelyDuplicate(itemCandidate, buildCand('in'));
          } else if (draft.type === 'transfer') {
            if (tx.type === 'transfer_out') {
              if (isLikelyDuplicate(itemCandidate, buildCand('out'))) {
                const pair = tx.transferId ? transferInByTransferId.get(tx.transferId) : undefined;
                matched = !draft.toWalletId || !pair || pair.walletId === draft.toWalletId;
              }
            } else if (tx.type === 'expense') {
              matched = isLikelyDuplicate(itemCandidate, buildCand('out'));
            } else if (tx.type === 'income' && destCandidate) {
              matched = isLikelyDuplicate(destCandidate, buildCand('in'));
            }
          } else if (draft.type === 'buy') {
            if (tx.type === 'buy') {
              const assetOk = !draft.assetId || !tx.assetId || draft.assetId === tx.assetId;
              matched = assetOk && isLikelyDuplicate(itemCandidate, buildCand('out'));
            } else if (tx.type === 'expense') {
              matched = isLikelyDuplicate(itemCandidate, buildCand('out'));
            }
          } else if (draft.type === 'sell') {
            if (tx.type === 'sell') {
              const assetOk = !draft.assetId || !tx.assetId || draft.assetId === tx.assetId;
              matched = assetOk && isLikelyDuplicate(itemCandidate, buildCand('in'));
            } else if (tx.type === 'income') {
              matched = isLikelyDuplicate(itemCandidate, buildCand('in'));
            }
          }

          if (matched) {
            const key = `${r.id}:transaction:${matchId}`;
            if (!existingFlagKeys.has(key)) {
              existingFlagKeys.add(key);
              const list = flagsByItem.get(r.id) ?? [];
              list.push({ kind: 'transaction', id: matchId });
              flagsByItem.set(r.id, list);
              newD3Flags.push({
                itemId: r.id,
                matchKind: 'transaction',
                matchId,
              });
            }
          }
        }
      }

      if (matchingGroups) {
        for (const g of matchingGroups) {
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
          } else if (g.source === 'payment') {
            if (ignored.has(`group_payment:${g.rootId}`)) continue;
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
    }

    if (newD3Flags.length > 0) {
      const flagStmts = chunk(newD3Flags, 20).map(
        (part) =>
          db
            .insert(personalCaptureFlags)
            .values(
              part.map((f) => ({
                itemId: f.itemId,
                matchKind: f.matchKind,
                matchId: f.matchId,
                createdAt: nowIso,
              })),
            )
            .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
      );
      await db.batch(flagStmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    }

    // Load summaries for every flag in at most 3 extra batched queries (chunked for D1's 100-param limit).
    const txSummaryById = new Map<string, InboxFlagSummary>();
    const txTypeById = new Map<string, string>();
    for (const tx of txCandidates) {
      txTypeById.set(tx.id, tx.type);
      const trimmedTime = tx.time?.trim() || null;
      const at = trimmedTime
        ? `${tx.date}T${trimmedTime.length === 5 ? `${trimmedTime}:00` : trimmedTime}+07:00`
        : tx.date;
      txSummaryById.set(tx.id, {
        amount: tx.amount,
        currency: tx.currency,
        title: tx.note?.trim() || tx.assetName?.trim() || null,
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

    const [extraTxChunks, extraItemChunks, extraGroupChunks] = await Promise.all([
      missingTxIds.size > 0
        ? Promise.all(
            chunk([...missingTxIds], 85).map((ids) =>
              db
                .select({
                  id: personalTransactions.id,
                  type: personalTransactions.type,
                  amount: personalTransactions.amount,
                  currency: personalWallets.currency,
                  note: personalTransactions.note,
                  assetName: personalAssets.name,
                  date: personalTransactions.date,
                  time: personalTransactions.time,
                  walletName: personalWallets.name,
                })
                .from(personalTransactions)
                .innerJoin(
                  personalWallets,
                  eq(personalWallets.id, personalTransactions.walletId),
                )
                .leftJoin(
                  personalAssets,
                  eq(personalAssets.id, personalTransactions.assetId),
                )
                .where(
                  and(
                    eq(personalTransactions.userId, user.id),
                    inArray(personalTransactions.id, ids),
                  ),
                )
                .all(),
            ),
          )
        : Promise.resolve([]),
      missingItemIds.size > 0
        ? Promise.all(
            chunk([...missingItemIds], 85).map((ids) => {
              const cols = inboxColumns(c.env, user.id, nowIso);
              return db
                .select({
                  id: personalPlannedItems.id,
                  dueOn: personalPlannedItems.dueOn,
                  draft: cols.draft,
                })
                .from(personalPlannedItems)
                .where(
                  and(
                    eq(personalPlannedItems.userId, user.id),
                    eq(personalPlannedItems.kind, 'capture'),
                    inArray(personalPlannedItems.id, ids),
                  ),
                )
                .all();
            }),
          )
        : Promise.resolve([]),
      missingGroupIds.size > 0
        ? Promise.all(
            chunk([...missingGroupIds], 85).map((ids) =>
              db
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
                    inArray(transactions.rootId, ids),
                    eq(transactions.isLatest, 1),
                  ),
                )
                .all(),
            ),
          )
        : Promise.resolve([]),
    ]);

    for (const tx of extraTxChunks.flat()) {
      txTypeById.set(tx.id, tx.type);
      const trimmedTime = tx.time?.trim() || null;
      const at = trimmedTime
        ? `${tx.date}T${trimmedTime.length === 5 ? `${trimmedTime}:00` : trimmedTime}+07:00`
        : tx.date;
      txSummaryById.set(tx.id, {
        amount: tx.amount,
        currency: tx.currency,
        title: tx.note?.trim() || tx.assetName?.trim() || null,
        at,
        walletName: tx.walletName,
        groupName: null,
      });
    }

    for (const row of extraItemChunks.flat()) {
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

    for (const g of extraGroupChunks.flat()) {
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

      const isSpecialDraft =
        cap.draft.type === 'transfer' ||
        cap.draft.type === 'buy' ||
        cap.draft.type === 'sell';
      const rawFlags = flagsByItem.get(row.id) ?? [];
      const flags: InboxFlagView[] = rawFlags.map((f) => {
        const txType = f.kind === 'transaction' ? txTypeById.get(f.id) : undefined;
        const conflict =
          f.kind === 'transaction' &&
          isSpecialDraft &&
          (txType === 'expense' || txType === 'income');
        return {
          kind: f.kind,
          id: f.id,
          summary:
            f.kind === 'transaction'
              ? (txSummaryById.get(f.id) ?? null)
              : f.kind === 'item'
                ? (itemSummaryById.get(f.id) ?? null)
                : (groupSummaryById.get(f.id) ?? null),
          ...(conflict ? { conflict: true } : {}),
        };
      });
      const walletCurrency = cap.draft.walletId
        ? (walletCurrencyById.get(cap.draft.walletId) ?? null)
        : null;
      const activeToWalletId =
        cap.draft.toWalletId && activeWalletIds.has(cap.draft.toWalletId)
          ? cap.draft.toWalletId
          : null;
      const toWalletCurrency = activeToWalletId
        ? (walletCurrencyById.get(activeToWalletId) ?? null)
        : null;
      const crossCurrencyTransfer =
        cap.draft.type === 'transfer' &&
        walletCurrency !== null &&
        toWalletCurrency !== null &&
        walletCurrency !== toWalletCurrency;
      const fine =
        row.status === 'waiting' &&
        !cap.meta.test &&
        !cap.meta.notPayment &&
        cap.draft.type !== null &&
        !crossCurrencyTransfer &&
        looksFine({
          trusted: cap.meta.trusted,
          explicitFields: cap.meta.explicitFields,
          walletId: cap.draft.walletId,
          categoryId: cap.draft.categoryId,
          flagged: flags.length > 0,
          currency: cap.draft.currency ?? '',
          walletCurrency,
          amount: cap.draft.amount,
          source: cap.meta.source,
          type: cap.draft.type,
          toWalletId: activeToWalletId,
          assetId: cap.draft.assetId,
          quantity: cap.draft.quantity,
          warnings: cap.meta.warnings,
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
    const importStats = new Map<
      string,
      { waiting: number; fineCount: number; duplicateCount: number }
    >();
    let oldestWaitingDays = 0;

    for (const row of rows) {
      const view = toInboxItemView(row);

      if (
        row.status === 'waiting' &&
        row.kind === 'capture' &&
        view.capture &&
        !view.capture.meta.notPayment &&
        view.capture.meta.importId
      ) {
        const impId = view.capture.meta.importId;
        const stat = importStats.get(impId) ?? {
          waiting: 0,
          fineCount: 0,
          duplicateCount: 0,
        };
        stat.waiting += 1;
        if (view.capture.looksFine) stat.fineCount += 1;
        if (view.capture.flags.length > 0) stat.duplicateCount += 1;
        importStats.set(impId, stat);
      }

      if (importFilter !== null) {
        if (row.kind !== 'capture' || view.capture?.meta.importId !== importFilter) {
          continue;
        }
      }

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

    const pictureEnabled = Boolean(pictureImportFor(c.env.PICTURE_IMPORT_USERS, user.id).pictureImport);
    const imports: InboxImportGroup[] = [];
    for (const imp of importRows) {
      const stat = importStats.get(imp.id);
      if (!stat || stat.waiting === 0) continue;
      const showPicture = pictureEnabled && Boolean(imp.kind);
      imports.push({
        id: imp.id,
        provider: imp.provider,
        ...(showPicture && imp.kind ? { kind: imp.kind } : {}),
        ...(showPicture && imp.bank ? { bank: imp.bank } : {}),
        firstDate: imp.firstDate,
        lastDate: imp.lastDate,
        waiting: stat.waiting,
        fineCount: stat.fineCount,
        duplicateCount: stat.duplicateCount,
        tags: showPicture ? [] : imp.provider === 'gemini' ? ['import', 'gemini'] : ['import'],
      });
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
      imports,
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

    // All confirmations use these rows. Advance only for version bumps committed by this batch.
    let expectedVersion = await personalWriteVersion(db, user.id);
    const [
      itemRows,
      walletRows,
      categoryRows,
      assetRows,
      tagRows,
      creditRows,
      rawRows,
      templateRows,
      flagRows,
    ] = await Promise.all([
      db
        .select(inboxColumns(c.env, user.id, now))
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
          name: personalWallets.name,
          currency: personalWallets.currency,
          startAmount: personalWallets.startAmount,
          startDate: personalWallets.startDate,
          kind: personalWalletSettings.kind,
          startCostVnd: personalWalletSettings.startCostVnd,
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
          name: personalCategories.name,
          type: personalCategories.type,
          hidden: personalCategories.hidden,
        })
        .from(personalCategories)
        .where(eq(personalCategories.userId, user.id))
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
          hidden: personalAssets.hidden,
        })
        .from(personalAssets)
        .where(eq(personalAssets.userId, user.id))
        .all(),
      db
        .select({
          id: personalTags.id,
          name: personalTags.name,
        })
        .from(personalTags)
        .where(eq(personalTags.userId, user.id))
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
      {
        id: string;
        name: string;
        currency: CurrencyCode;
        kind: WalletKind;
        startAmount: number;
        startDate: string;
        startCostVnd: number | null;
        archived: boolean;
      }
    >();
    for (const w of walletRows) {
      walletsById.set(w.id, {
        id: w.id,
        name: w.name,
        currency: w.currency as CurrencyCode,
        kind: (w.kind ?? 'everyday') as WalletKind,
        startAmount: w.startAmount,
        startDate: w.startDate,
        startCostVnd: w.startCostVnd ?? null,
        archived: w.archivedAt !== null && w.archivedAt !== undefined,
      });
    }

    const categoriesById = new Map<
      string,
      { id: string; name: string; type: string; hidden: boolean }
    >();
    for (const cat of categoryRows) {
      categoriesById.set(cat.id, {
        id: cat.id,
        name: cat.name,
        type: cat.type,
        hidden: Boolean(cat.hidden),
      });
    }

    const assetsById = new Map<string, { id: string; name: string; hidden: boolean }>();
    for (const a of assetRows) {
      assetsById.set(a.id, { id: a.id, name: a.name, hidden: Boolean(a.hidden) });
    }

    const tagsByLower = new Map<string, { id: string; name: string }>();
    for (const t of tagRows) {
      tagsByLower.set(t.name.toLowerCase(), t);
    }

    const planBatchTags = (names: string[]) => {
      if (names.length === 0) {
        return {
          tags: [] as { id: string; name: string }[],
          missing: [] as { id: string; name: string }[],
          insertStmts: [] as BatchItem<'sqlite'>[],
        };
      }
      const seenLower = new Set<string>();
      const resolved: { id: string; name: string }[] = [];
      const missing: { id: string; name: string }[] = [];
      for (const rawName of names) {
        const lower = rawName.toLowerCase();
        if (seenLower.has(lower)) continue;
        seenLower.add(lower);
        const existing = tagsByLower.get(lower);
        if (existing) {
          resolved.push(existing);
        } else {
          const created = { id: newId(), name: rawName };
          missing.push(created);
          resolved.push(created);
        }
      }
      const insertStmts: BatchItem<'sqlite'>[] =
        missing.length > 0
          ? [
              db
                .insert(personalTags)
                .values(
                  missing.map((t) => ({
                    id: t.id,
                    userId: user.id,
                    name: t.name,
                    createdAt: now,
                  })),
                )
                .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
            ]
          : [];
      return { tags: resolved, missing, insertStmts };
    };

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
    const confirmedEntries: Array<{
      transactionId: string;
      snapshot: EntrySnapshot;
      preview: BatchPreviewItem;
    }> = [];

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
          if (meta?.test) {
            throw new ApiError('TEST_ITEM', 409, 'Khoản thử chỉ có thể bỏ qua.');
          }
          if (meta?.warnings && meta.warnings.length > 0) {
            throw new ApiError('NEEDS_REVIEW', 422, 'Item has warnings');
          }
          const entryInput = buildEntryInputFromCaptureDraft(draft, item.dueOn);
          const txSource = meta?.source === 'sheet' ? 'import_sheet' : 'capture';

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

          const tagPlan = planBatchTags(entryInput.tags ?? []);
          const v = personalVersionExpr(user.id);
          let primaryTxId: string;
          let primaryWalletCurrency: CurrencyCode;
          let primaryWalletId: string;
          let writeStmts: BatchItem<'sqlite'>[];
          let entrySnapshot: EntrySnapshot;
          let previewItem: BatchPreviewItem;

          if (entryInput.type === 'transfer') {
            if (entryInput.fromWalletId === entryInput.toWalletId) {
              throw new ApiError('VALIDATION', 422, 'Transfer wallets must differ');
            }
            const fromWallet = walletsById.get(entryInput.fromWalletId);
            const toWallet = walletsById.get(entryInput.toWalletId);
            if (!fromWallet || !toWallet) {
              throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
            }
            if (fromWallet.archived || toWallet.archived) {
              throw new ApiError('VALIDATION', 422, 'Wallet is archived');
            }
            if (draft?.currency && draft.currency !== fromWallet.currency) {
              throw new ApiError('NEEDS_AMOUNT', 422, 'Cần nhập số tiền theo tiền của ví');
            }
            if (fromWallet.currency !== toWallet.currency) {
              throw new ApiError('NEEDS_AMOUNT', 422, 'Cần nhập số tiền theo tiền của ví');
            }
            if (!isValidAmount(entryInput.amountSent, fromWallet.currency)) {
              throw new ApiError('VALIDATION', 422, 'Invalid amount');
            }

            const transferId = newId();
            const outId = newId();
            const inId = newId();
            primaryTxId = outId;
            primaryWalletCurrency = fromWallet.currency;
            primaryWalletId = fromWallet.id;
            const excludeInt = (entryInput.excludeFromReports ?? true) ? 1 : 0;
            entrySnapshot = {
              type: 'transfer_out',
              amount: entryInput.amountSent,
              currency: fromWallet.currency,
              note: entryInput.note ?? null,
              date: entryInput.date,
              time: entryInput.time ?? null,
              walletName: fromWallet.name,
              counterpartWalletName: toWallet.name,
              categoryName: null,
              tags: tagPlan.tags.map((t) => t.name),
              assetName: null,
              quantity: null,
            };
            previewItem = {
              transactionId: outId,
              note: entryInput.note ?? null,
              amount: entryInput.amountSent,
              currency: fromWallet.currency,
            };

            writeStmts = [
              ...tagPlan.insertStmts,
              db.insert(personalTransactions).values({
                id: outId,
                userId: user.id,
                walletId: fromWallet.id,
                type: 'transfer_out',
                amount: entryInput.amountSent,
                categoryId: null,
                transferId,
                date: entryInput.date,
                time: entryInput.time ?? null,
                note: entryInput.note ?? null,
                excludeFromReports: excludeInt,
                source: txSource,
                externalRef: item.refKey,
                createdAt: now,
                updatedAt: now,
                syncVersion: v,
              }) as unknown as BatchItem<'sqlite'>,
              db.insert(personalTransactions).values({
                id: inId,
                userId: user.id,
                walletId: toWallet.id,
                type: 'transfer_in',
                amount: entryInput.amountSent,
                categoryId: null,
                transferId,
                date: entryInput.date,
                time: entryInput.time ?? null,
                note: entryInput.note ?? null,
                excludeFromReports: excludeInt,
                source: txSource,
                externalRef: `${item.refKey}:in`,
                createdAt: now,
                updatedAt: now,
                syncVersion: v,
              }) as unknown as BatchItem<'sqlite'>,
              ...tagPlan.tags.map(
                (t) =>
                  db.insert(personalTransactionTags).values({
                    transactionId: outId,
                    tagId: t.id,
                  }) as unknown as BatchItem<'sqlite'>,
              ),
              ...tagPlan.tags.map(
                (t) =>
                  db.insert(personalTransactionTags).values({
                    transactionId: inId,
                    tagId: t.id,
                  }) as unknown as BatchItem<'sqlite'>,
              ),
              ...walletBalanceDeltaStmts(
                db,
                user.id,
                [
                  {
                    walletId: fromWallet.id,
                    netDelta: -entryInput.amountSent,
                    countDelta: 1,
                    needsReplay: walletNeedsReplay(fromWallet),
                  },
                  {
                    walletId: toWallet.id,
                    netDelta: entryInput.amountSent,
                    countDelta: 1,
                    needsReplay: walletNeedsReplay(toWallet),
                  },
                ],
                now,
              ),
              ...(fromWallet.currency !== 'VND' || toWallet.currency !== 'VND'
                ? [markAllNonVndOrInvestmentReplayStmt(db, user.id, now)]
                : []),
            ];
          } else if (entryInput.type === 'buy' || entryInput.type === 'sell') {
            if (!isValidQuantity(entryInput.quantity)) {
              throw new ApiError('VALIDATION', 422, 'Invalid quantity');
            }
            const wallet = walletsById.get(entryInput.walletId);
            if (!wallet) {
              throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
            }
            if (wallet.archived) {
              throw new ApiError('VALIDATION', 422, 'Wallet is archived');
            }
            if (wallet.kind !== 'investment') {
              throw new ApiError('VALIDATION', 422, 'Wallet must be an investment wallet');
            }
            if (draft?.currency && draft.currency !== wallet.currency) {
              throw new ApiError('NEEDS_AMOUNT', 422, 'Cần nhập số tiền theo tiền của ví');
            }
            if (!isValidAmount(entryInput.amount, wallet.currency)) {
              throw new ApiError('VALIDATION', 422, 'Invalid amount');
            }
            const asset = assetsById.get(entryInput.assetId);
            if (!asset) {
              throw new ApiError('NOT_FOUND', 404, 'Asset not found');
            }
            if (asset.hidden) {
              throw new ApiError('VALIDATION', 422, 'Asset is hidden');
            }

            const txId = newId();
            primaryTxId = txId;
            primaryWalletCurrency = wallet.currency;
            primaryWalletId = wallet.id;
            entrySnapshot = {
              type: entryInput.type,
              amount: entryInput.amount,
              currency: wallet.currency,
              note: entryInput.note ?? null,
              date: entryInput.date,
              time: entryInput.time ?? null,
              walletName: wallet.name,
              counterpartWalletName: null,
              categoryName: null,
              tags: tagPlan.tags.map((t) => t.name),
              assetName: asset.name,
              quantity: entryInput.quantity,
            };
            previewItem = {
              transactionId: txId,
              note: entryInput.note ?? null,
              amount: entryInput.amount,
              currency: wallet.currency,
            };

            const existingTrades = await loadWalletTrades(db, user.id, wallet.id);
            const nextTrades: CalcEntry[] = [
              ...existingTrades,
              {
                id: txId,
                walletId: wallet.id,
                type: entryInput.type,
                amount: entryInput.amount,
                date: entryInput.date,
                time: entryInput.time ?? null,
                createdAt: now,
                transferId: null,
                excludeFromReports: false,
                assetId: entryInput.assetId,
                quantity: entryInput.quantity,
              },
            ];
            assertNoOversell(wallet, nextTrades);

            writeStmts = [
              ...tagPlan.insertStmts,
              db.insert(personalTransactions).values({
                id: txId,
                userId: user.id,
                walletId: wallet.id,
                type: entryInput.type,
                amount: entryInput.amount,
                categoryId: null,
                transferId: null,
                assetId: entryInput.assetId,
                quantity: entryInput.quantity,
                date: entryInput.date,
                time: entryInput.time ?? null,
                note: entryInput.note ?? null,
                excludeFromReports: 0,
                source: txSource,
                externalRef: item.refKey,
                createdAt: now,
                updatedAt: now,
                syncVersion: v,
              }) as unknown as BatchItem<'sqlite'>,
              ...tagPlan.tags.map(
                (t) =>
                  db.insert(personalTransactionTags).values({
                    transactionId: txId,
                    tagId: t.id,
                  }) as unknown as BatchItem<'sqlite'>,
              ),
              ...walletBalanceDeltaStmts(
                db,
                user.id,
                [
                  {
                    walletId: wallet.id,
                    netDelta: signedPersonalAmount(entryInput.type, entryInput.amount),
                    countDelta: 1,
                    needsReplay: true,
                  },
                ],
                now,
              ),
              ...assetCountDeltaStmts(db, user.id, [
                { assetId: entryInput.assetId, delta: 1 },
              ]),
            ];
          } else if (entryInput.type === 'expense' || entryInput.type === 'income') {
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

            const txId = newId();
            primaryTxId = txId;
            primaryWalletCurrency = wallet.currency;
            primaryWalletId = wallet.id;
            entrySnapshot = {
              type: entryInput.type,
              amount: entryInput.amount,
              currency: wallet.currency,
              note: entryInput.note ?? null,
              date: entryInput.date,
              time: entryInput.time ?? null,
              walletName: wallet.name,
              counterpartWalletName: null,
              categoryName: category.name,
              tags: tagPlan.tags.map((t) => t.name),
              assetName: null,
              quantity: null,
            };
            previewItem = {
              transactionId: txId,
              note: entryInput.note ?? null,
              amount: entryInput.amount,
              currency: wallet.currency,
            };

            writeStmts = [
              ...tagPlan.insertStmts,
              db.insert(personalTransactions).values({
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
                source: txSource,
                externalRef: item.refKey,
                createdAt: now,
                updatedAt: now,
                syncVersion: v,
              }) as unknown as BatchItem<'sqlite'>,
              ...tagPlan.tags.map(
                (t) =>
                  db.insert(personalTransactionTags).values({
                    transactionId: txId,
                    tagId: t.id,
                  }) as unknown as BatchItem<'sqlite'>,
              ),
              ...walletBalanceDeltaStmts(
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
              ),
            ];
          } else {
            throw new ApiError('VALIDATION', 422, 'Missing entry type');
          }

          const confirmed = extractConfirmedForLearning(
            entryInput,
            primaryWalletCurrency,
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
              walletHasLimit: walletLimitSet.has(primaryWalletId),
              confirmed,
              now,
            });

          const updateItemStmt = confirmWaiting(db, item, primaryTxId, now);

          const spendsVnd = primaryWalletCurrency === 'VND' &&
            (entryInput.type === 'transfer' || entryInput.type === 'expense' || entryInput.type === 'buy');
          await commitGuardedWrite(db, user.id, () => [
            ...(spendsVnd ? [requireWriteVersion(db, user.id, expectedVersion)] : []),
            updateItemStmt,
            ...writeStmts,
            ...learningStmts,
          ]);
          expectedVersion += 1;

          for (const createdTag of tagPlan.missing) {
            tagsByLower.set(createdTag.name.toLowerCase(), createdTag);
          }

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

          confirmedEntries.push({
            transactionId: primaryTxId,
            snapshot: entrySnapshot,
            preview: previewItem,
          });
          results.push({ id, ok: true });
        } catch (err) {
          if (err instanceof ApiError) {
            results.push({ id, ok: false, code: err.code });
          } else if (alreadyResolved(err)) {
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
        const { transactionId, extra, entries } = await handler.confirm(
          db,
          user.id,
          item,
          {},
          now,
          { activity: false },
        );
        const updateItemStmt = confirmWaiting(db, item, transactionId, now);

        await db.batch([updateItemStmt, ...extra] as [
          BatchItem<'sqlite'>,
          ...BatchItem<'sqlite'>[],
        ]);
        item.status = 'confirmed';
        if (entries && entries.length > 0) {
          expectedVersion += 1;
          const primary =
            entries.find((e) => e.type === 'transfer_out') ?? entries[0]!;
          const other = entries.find((e) => e.id !== primary.id);
          const w = walletsById.get(primary.walletId);
          const cpWalletId = primary.counterpartWalletId ?? other?.walletId ?? null;
          const cpW = cpWalletId ? walletsById.get(cpWalletId) : undefined;
          const cat = primary.categoryId ? categoriesById.get(primary.categoryId) : undefined;
          const ast = primary.assetId ? assetsById.get(primary.assetId) : undefined;
          confirmedEntries.push({
            transactionId: primary.id,
            snapshot: {
              type: primary.type,
              amount: primary.amount,
              currency: primary.currency,
              note: primary.note,
              date: primary.date,
              time: primary.time,
              walletName: w?.name ?? '',
              counterpartWalletName: cpW?.name ?? null,
              categoryName: cat?.name ?? null,
              tags: [...primary.tags],
              assetName: ast?.name ?? null,
              quantity: primary.quantity ?? null,
            },
            preview: {
              transactionId: primary.id,
              note: primary.note,
              amount: primary.amount,
              currency: primary.currency,
            },
          });
        }
        results.push({ id, ok: true });
      } catch (err) {
        if (err instanceof ApiError) {
          results.push({ id, ok: false, code: err.code });
        } else if (alreadyResolved(err)) {
          results.push({ id, ok: false, code: 'ALREADY_RESOLVED' });
        } else {
          results.push({ id, ok: false, code: 'INTERNAL' });
        }
      }
    }

    const device = c.get('deviceHash') ?? null;
    if (confirmedEntries.length === 1) {
      const only = confirmedEntries[0]!;
      await db.batch([
        personalActivityStmt(db, {
          userId: user.id,
          action: 'entry_added',
          origin: 'inbox',
          transactionId: only.transactionId,
          details: { entry: only.snapshot },
          device,
          now,
        }),
      ]);
    } else if (confirmedEntries.length > 1) {
      await db.batch([
        personalBatchActivityStmt(db, {
          userId: user.id,
          action: 'batch_added',
          origin: 'inbox',
          batchRef: `inbox:${newId()}`,
          details: {
            batch: buildBatchSnapshot(
              confirmedEntries.map((e) => e.preview),
              null,
            ),
          },
          device,
          now,
        }),
      ]);
    }

    const response: BatchConfirmResult = { results };
    return c.json(response, 200);
  });

  // Query cost: 3
  app.get('/me/personal/inbox/learned', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const pictureEnabled = Boolean(pictureImportFor(c.env.PICTURE_IMPORT_USERS, user.id).pictureImport);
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
        .where(
          pictureEnabled
            ? eq(personalCaptureAccounts.userId, user.id)
            : and(
                eq(personalCaptureAccounts.userId, user.id),
                sql`${personalCaptureAccounts.source} NOT LIKE 'picture:%'`,
              ),
        )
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
    const sqlFrom = addDaysUtc(targetDate, -2);
    const sqlTo = addDaysUtc(targetDate, 2);
    const dayFrom = addDaysUtc(targetDate, -1);
    const dayTo = addDaysUtc(targetDate, 1);
    const atMs = parsedAt.date.getTime();

    const rows = await db
      .select(inboxColumns(c.env, user.id, now.toISOString(), true))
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

  // Query cost: <= 10 (chunked reads + batched writes for up to 200 ids)
  app.post('/me/personal/inbox/dismiss-batch', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<BatchDismissInput>(c);

    if (
      !body ||
      typeof body !== 'object' ||
      !Array.isArray(body.ids) ||
      body.ids.length > MAX_DISMISS_BATCH_IDS ||
      body.ids.some((id) => typeof id !== 'string' || id.trim().length === 0)
    ) {
      throw new ApiError(
        'VALIDATION',
        422,
        `ids must be an array of at most ${MAX_DISMISS_BATCH_IDS} non-empty strings`,
      );
    }

    // Only "skip duplicates" uses the batch. "Not a payment" teaches a template per item: it stays on the single route.
    let reason: 'duplicate' | undefined;
    if (body.reason !== undefined && body.reason !== null) {
      if (body.reason !== 'duplicate') {
        throw new ApiError('VALIDATION', 422, 'Invalid reason');
      }
      reason = body.reason;
    }

    if (body.ids.length === 0) {
      const empty: BatchDismissResult = { dismissed: [], failed: [] };
      return c.json(empty, 200);
    }

    const db = getDb(c.env);
    const now = new Date().toISOString();
    const uniqueIds = [...new Set(body.ids)];

    const itemChunks = await Promise.all(
      chunk(uniqueIds, 85).map((idsChunk) =>
        db
          .select()
          .from(personalPlannedItems)
          .where(
            and(
              eq(personalPlannedItems.userId, user.id),
              inArray(personalPlannedItems.id, idsChunk),
            ),
          )
          .all(),
      ),
    );

    const itemsById = new Map<string, PlannedItemRow>();
    for (const row of itemChunks.flat()) {
      itemsById.set(row.id, row);
    }

    const dismissed: string[] = [];
    const failed: string[] = [];
    const seen = new Set<string>();
    const stmts: BatchItem<'sqlite'>[] = [];

    for (const id of body.ids) {
      if (seen.has(id)) {
        failed.push(id);
        continue;
      }
      seen.add(id);

      const item = itemsById.get(id);
      if (!item || item.kind !== 'capture' || item.status !== 'waiting') {
        failed.push(id);
        continue;
      }

      stmts.push(
        db
          .update(personalPlannedItems)
          .set({
            status: 'dismissed',
            resolvedAt: now,
            ...(reason
              ? {
                  meta: sql<string | null>`CASE WHEN ${personalPlannedItems.meta} IS NOT NULL THEN json_set(${personalPlannedItems.meta}, '$.dismissReason', ${reason}) ELSE NULL END`,
                }
              : {}),
          })
          .where(
            and(
              eq(personalPlannedItems.id, item.id),
              eq(personalPlannedItems.userId, user.id),
              eq(personalPlannedItems.status, 'waiting'),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
      dismissed.push(item.id);
    }

    if (dismissed.length > 0) {
      for (const idsChunk of chunk(dismissed, 85)) {
        stmts.push(
          db
            .delete(personalCaptureRaw)
            .where(
              and(
                inArray(personalCaptureRaw.itemId, idsChunk),
                eq(personalCaptureRaw.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
          db
            .delete(personalCaptureFlags)
            .where(inArray(personalCaptureFlags.itemId, idsChunk)) as unknown as BatchItem<'sqlite'>,
        );
      }

      for (const batchChunk of chunk(stmts, DISMISS_STMT_BATCH_SIZE)) {
        await db.batch(batchChunk as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
      }
    }

    const resBody: BatchDismissResult = { dismissed, failed };
    return c.json(resBody, 200);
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

    if (reason === 'not_payment' && meta?.source && !meta.test) {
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

    stmts.push(
      db
        .update(personalPlannedItems)
        .set({
          status: 'dismissed',
          resolvedAt: now,
          ...(reason
            ? {
                meta: sql<string | null>`CASE WHEN ${personalPlannedItems.meta} IS NOT NULL THEN json_set(${personalPlannedItems.meta}, '$.dismissReason', ${reason}) ELSE NULL END`,
              }
            : {}),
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

    const cleanMeta = Boolean(
      parsedMeta &&
        (parsedMeta.alreadyInGroup !== undefined ||
          parsedMeta.dismissReason !== undefined ||
          parsedMeta.notPayment),
    );

    await db
      .update(personalPlannedItems)
      .set({
        status: 'waiting',
        resolvedAt: null,
        ...(cleanMeta
          ? {
              meta: sql<string | null>`CASE WHEN ${personalPlannedItems.meta} IS NOT NULL THEN json_remove(json_set(${personalPlannedItems.meta}, '$.notPayment', json('false')), '$.alreadyInGroup', '$.dismissReason') ELSE NULL END`,
            }
          : {}),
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

    if (body.replace !== undefined && typeof body.replace !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'replace must be a boolean');
    }
    const replace = body.replace === true;

    const rawMatchKind = body.matchKind;
    let matchKind: DupCandidate['kind'];
    if (replace && rawMatchKind === undefined) {
      matchKind = 'transaction';
    } else if (
      rawMatchKind === 'transaction' ||
      rawMatchKind === 'item' ||
      rawMatchKind === 'group_expense' ||
      rawMatchKind === 'group_payment'
    ) {
      matchKind = rawMatchKind;
    } else {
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

    if (replace) {
      if (!same) {
        throw new ApiError('VALIDATION', 422, 'replace requires same: true');
      }
      if (matchKind !== 'transaction') {
        throw new ApiError('VALIDATION', 422, 'replace only supports transaction conflicts');
      }
    }

    const db = getDb(c.env);
    const now = new Date().toISOString();
    const item = await db
      .select(inboxColumns(c.env, user.id, now))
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

    // "Different": delete that flag only (and remember it so D3 does not re-add it)
    if (!same) {
      const flagKey = `${matchKind}:${matchId}`;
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
        ...(itemMeta
          ? [
              db
                .update(personalPlannedItems)
                .set({
                  meta: sql<string | null>`CASE WHEN json_type(${personalPlannedItems.meta}) = 'object' THEN
                    json_set(
                      ${personalPlannedItems.meta},
                      '$.ignoredFlags',
                      CASE
                        WHEN json_type(${personalPlannedItems.meta}, '$.ignoredFlags') = 'array' THEN
                          CASE WHEN EXISTS (
                            SELECT 1 FROM json_each(${personalPlannedItems.meta}, '$.ignoredFlags') WHERE value = ${flagKey}
                          ) THEN json(json_extract(${personalPlannedItems.meta}, '$.ignoredFlags'))
                          ELSE json_insert(json(json_extract(${personalPlannedItems.meta}, '$.ignoredFlags')), '$[#]', ${flagKey})
                          END
                        ELSE json_array(${flagKey})
                      END
                    )
                  ELSE ${personalPlannedItems.meta} END`,
                })
                .where(
                  and(
                    eq(personalPlannedItems.id, item.id),
                    eq(personalPlannedItems.userId, user.id),
                  ),
                ) as unknown as BatchItem<'sqlite'>,
            ]
          : []),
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

    // "Same" — D4 / D5 / D-I4b (conflict replace)
    if (matchKind === 'transaction' && replace) {
      if (
        !itemDraft ||
        (itemDraft.type !== 'transfer' &&
          itemDraft.type !== 'buy' &&
          itemDraft.type !== 'sell')
      ) {
        throw new ApiError(
          'VALIDATION',
          422,
          'replace is only allowed for transfer, buy or sell conflicts',
        );
      }

      const tx = await db
        .select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          categoryId: personalTransactions.categoryId,
          date: personalTransactions.date,
          time: personalTransactions.time,
          note: personalTransactions.note,
          excludeFromReports: personalTransactions.excludeFromReports,
          source: personalTransactions.source,
          externalRef: personalTransactions.externalRef,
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
      if (tx.type !== 'expense' && tx.type !== 'income') {
        throw new ApiError(
          'VALIDATION',
          422,
          'replace is only allowed when matched transaction is expense or income',
        );
      }
      const linkedDeposit = await db
        .select({ id: personalTermDeposits.id })
        .from(personalTermDeposits)
        .where(
          and(
            eq(personalTermDeposits.userId, user.id),
            eq(personalTermDeposits.depositTxId, tx.id),
          ),
        )
        .get();
      if (linkedDeposit) {
        throw new ApiError('VALIDATION', 422, 'replace is not allowed for deposit transactions');
      }

      const [oldTagRows, oldFxMap, importLink] = await Promise.all([
        db
          .select({ name: personalTags.name })
          .from(personalTransactionTags)
          .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
          .where(eq(personalTransactionTags.transactionId, tx.id))
          .orderBy(sql`${personalTransactionTags}.rowid asc`)
          .all(),
        loadEntryFxMap(db, [tx.id]),
        itemMeta?.importId
          ? Promise.resolve({ importId: itemMeta.importId })
          : db
              .select({ importId: personalImportItems.importId })
              .from(personalImportItems)
              .where(
                and(
                  eq(personalImportItems.userId, user.id),
                  eq(personalImportItems.itemId, item.id),
                ),
              )
              .get(),
      ]);

      const oldTags = oldTagRows.map((r) => r.name);
      const oldFx = oldFxMap.get(tx.id);
      const snapshot = {
        entry: {
          type: tx.type as 'expense' | 'income',
          walletId: tx.walletId,
          amount: tx.amount,
          categoryId: tx.categoryId!,
          date: tx.date,
          time: tx.time ?? null,
          note: tx.note ?? null,
          tags: oldTags,
          excludeFromReports: Boolean(tx.excludeFromReports),
          ...(oldFx ? { fx: oldFx } : {}),
        },
        source: tx.source,
        externalRef: tx.externalRef ?? null,
      };

      const { stmts: deleteStmts } = await deleteTransactionStmts(db, user.id, tx.id, {
        now,
        activity: false,
      });

      const baseEntry: EntryInput =
        body.entry !== undefined
          ? parseEntryInput(body.entry)
          : buildEntryInputFromCaptureDraft(itemDraft, item.dueOn);

      // Merge old note and tags into the new entry
      const oldNote = tx.note?.trim() || null;
      const newNote = baseEntry.note?.trim() || null;
      let mergedNote: string | null = newNote;
      if (oldNote) {
        if (!newNote) {
          mergedNote = oldNote;
        } else if (newNote.toLowerCase().includes(oldNote.toLowerCase())) {
          mergedNote = newNote;
        } else {
          mergedNote = `${newNote} · ${oldNote}`.slice(0, 500);
        }
      }

      const mergedTags: string[] = [];
      const seenTagLower = new Set<string>();
      for (const t of [...(baseEntry.tags ?? []), ...oldTags]) {
        const lower = t.toLowerCase();
        if (!seenTagLower.has(lower)) {
          seenTagLower.add(lower);
          mergedTags.push(t);
        }
      }

      const mergedEntry: EntryInput = {
        ...baseEntry,
        note: mergedNote,
        tags: mergedTags,
      };

      const txSource = (
        itemMeta?.source === 'sheet' ? 'import_sheet' : 'capture'
      ) as EntryWriteOptions['source'];

      const prepared = await prepareEntryWrite(db, user.id, mergedEntry, {
        source: txSource,
        externalRef: item.refKey,
        now,
        activity: { origin: 'inbox', device: c.get('deviceHash') ?? null },
      });

      const primaryEntry = prepared.entries[0]!;
      const confirmed = extractConfirmedForLearning(
        mergedEntry,
        primaryEntry.currency,
        itemDraft,
      );
      const { stmts: learningStmts } = buildLearningAndCleanupStmts({
        db,
        userId: user.id,
        itemId: item.id,
        meta: itemMeta,
        draft: itemDraft,
        rawText: null,
        existingTemplate: null,
        walletHasLimit: false,
        confirmed,
        now,
      });

      const replaceSnapshotStmts: BatchItem<'sqlite'>[] = importLink?.importId
        ? [
            db
              .insert(personalImportReplaced)
              .values({
                importId: importLink.importId,
                itemId: item.id,
                userId: user.id,
                snapshot: JSON.stringify(snapshot),
                createdAt: now,
              })
              .onConflictDoUpdate({
                target: [
                  personalImportReplaced.importId,
                  personalImportReplaced.itemId,
                ],
                set: {
                  snapshot: JSON.stringify(snapshot),
                  createdAt: now,
                },
              }) as unknown as BatchItem<'sqlite'>,
          ]
        : [];

      const updateItemStmt = db
        .update(personalPlannedItems)
        .set({
          status: 'confirmed',
          transactionId: primaryEntry.id,
          resolvedAt: now,
        })
        .where(
          and(
            eq(personalPlannedItems.id, item.id),
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        ) as unknown as BatchItem<'sqlite'>;

      await commitPersonalWrite(db, user.id, (v) => [
        ...deleteStmts,
        ...replaceSnapshotStmts,
        ...prepared.items(v),
        updateItemStmt,
        ...learningStmts,
      ]);

      return c.json({ ok: true }, 200);
    }

    if (matchKind === 'transaction') {
      const tx = await db
        .select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          categoryId: personalTransactions.categoryId,
          assetId: personalTransactions.assetId,
          quantity: personalTransactions.quantity,
          transferId: personalTransactions.transferId,
          date: personalTransactions.date,
          version: sql<number>`coalesce(${personalVersionExpr(user.id)}, 0)`,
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
          name: personalWallets.name,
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
          stmts.unshift(requireWriteVersion(db, user.id, tx.version));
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

        const beforeMap = await snapshotWithDbTags(db, user.id, [
          {
            id: tx.id,
            walletId: tx.walletId,
            type: tx.type as PersonalEntryType,
            amount: tx.amount,
            currency: (oldWallet?.currency ?? 'VND') as CurrencyCode,
            categoryId: tx.categoryId ?? null,
            assetId: tx.assetId ?? null,
            quantity: tx.quantity ?? null,
            transferId: tx.transferId ?? null,
            counterpartWalletId: null,
            date: tx.date,
            time: tx.time ?? null,
            note: tx.note ?? null,
            tags: [],
          },
        ]);
        const beforeSnap = beforeMap.get(tx.id);
        if (beforeSnap) {
          const afterSnap: EntrySnapshot = {
            ...beforeSnap,
            time: nextTime ?? null,
            note: nextNote ?? null,
            walletName: walletById.get(nextWalletId)?.name ?? beforeSnap.walletName,
          };
          const changes = entryChanges(beforeSnap, afterSnap);
          if (changes.length > 0) {
            stmts.push(
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_edited',
                origin: 'inbox',
                transactionId: tx.id,
                details: { entry: afterSnap, changes },
                device: c.get('deviceHash') ?? null,
                now,
              }),
            );
          }
        }
      }

      const copiedPictureMerchant =
        nextNote !== tx.note && typeof itemMeta?.bankWords === 'string';
      stmts.push(
        db
          .update(personalPlannedItems)
          .set({
            status: copiedPictureMerchant
              ? sql<string>`CASE WHEN json_extract(${personalPlannedItems.meta}, '$.bankWords') IS NOT NULL THEN 'dismissed' END`
              : 'dismissed',
            resolvedAt: now,
            meta: sql<string | null>`CASE WHEN ${personalPlannedItems.meta} IS NOT NULL THEN json_set(${personalPlannedItems.meta}, '$.dismissReason', 'same') ELSE NULL END`,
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

      try {
        await commitGuardedWrite(db, user.id, () => stmts);
      } catch (err) {
        if (alreadyResolved(err)) {
          throw new ApiError('ALREADY_RESOLVED', 409, 'Inbox item changed');
        }
        throw err;
      }
      return c.json({ ok: true }, 200);
    }

    if (matchKind === 'item') {
      if (matchId === item.id) {
        throw new ApiError('VALIDATION', 422, 'Cannot resolve an item against itself');
      }

      const other = await db
        .select(inboxColumns(c.env, user.id, now))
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

      let keeperDraftExpr = sql`${personalPlannedItems.draft}`;
      let keeperDraftChanged = false;
      if (keeperDraft && dismissedDraft) {
        const dismissedHasPictureMerchant =
          typeof dismissedMeta?.bankWords === 'string' ||
          Boolean(dismissedMeta?.source?.startsWith('picture:'));
        if (!keeperDraft.merchant && dismissedDraft.merchant && !dismissedHasPictureMerchant) {
          keeperDraftExpr = sql`json_set(${keeperDraftExpr}, '$.merchant', ${dismissedDraft.merchant})`;
          keeperDraftChanged = true;
        }
        if (!keeperDraft.categoryId && dismissedDraft.categoryId) {
          keeperDraftExpr = sql`json_set(${keeperDraftExpr}, '$.categoryId', ${dismissedDraft.categoryId})`;
          keeperDraftChanged = true;
        }
        if (dismissedDraft.walletId && dismissedDraft.walletId !== keeperDraft.walletId) {
          if (!keeperDraft.walletId) {
            keeperDraftExpr = sql`json_set(${keeperDraftExpr}, '$.walletId', ${dismissedDraft.walletId})`;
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
              keeperDraftExpr = sql`json_set(${keeperDraftExpr}, '$.walletId', ${dismissedDraft.walletId})`;
              keeperDraftChanged = true;
            }
          }
        }
      }

      const stmts: BatchItem<'sqlite'>[] = [];
      if (keeperDraftChanged) {
        stmts.push(
          db
            .update(personalPlannedItems)
            .set({
              draft: sql<string | null>`CASE WHEN ${personalPlannedItems.draft} IS NOT NULL THEN ${keeperDraftExpr} ELSE NULL END`,
            })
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
            meta: sql<string | null>`CASE WHEN ${personalPlannedItems.meta} IS NOT NULL THEN json_set(${personalPlannedItems.meta}, '$.dismissReason', 'same') ELSE NULL END`,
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

    stmts.push(
      db
        .update(personalPlannedItems)
        .set({
          status: 'dismissed',
          resolvedAt: now,
          meta: sql<string | null>`json_set(coalesce(${personalPlannedItems.meta}, '{}'), '$.alreadyInGroup', json('true'))`,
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
