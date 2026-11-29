import { Hono } from 'hono';
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalCaptureAccounts,
  personalCaptureFlags,
  personalCaptureRaw,
  personalCaptureTemplates,
  personalCategories,
  personalMerchantMemory,
  personalPlannedItems,
  personalTransactions,
  personalWalletCredit,
  personalWalletSettings,
  personalWallets,
} from '@cc/api-db/schema';
import { personalBumpStatement, personalVersionExpr } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import {
  fingerprintOf,
  isLikelyDuplicate,
  isValidAmount,
  learnCapture,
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
  type InboxItemView,
  type InboxResponse,
  type PlannedItemView,
  type RecurringDraft,
  type TimeBucket,
  type WalletKind,
} from '@cc/core';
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
      }
    }

    const d3From = minDueOn !== null ? addDaysYmd(minDueOn, -2) : null;
    const d3To = maxDueOn !== null ? addDaysYmd(maxDueOn, 2) : null;

    const [walletRows, rawRows, flagRows, txCandidates, groupRows] =
      await Promise.all([
        db
          .select({
            id: personalWallets.id,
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
                type: personalTransactions.type,
                amount: personalTransactions.amount,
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
        d3From !== null && d3To !== null
          ? loadGroupRows(db, user.id, { from: d3From, to: d3To })
          : Promise.resolve([]),
      ]);

    const walletCurrencyById = new Map<string, string>();
    const activeWalletIds = new Set<string>();
    for (const w of walletRows) {
      walletCurrencyById.set(w.id, w.currency);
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

      for (const tx of txCandidates) {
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

      const flags = flagsByItem.get(row.id) ?? [];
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
        dismissedRows.push({ row, view });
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

          await db.batch([
            updateItemStmt,
            personalBumpStatement(db, user.id),
            insertTxStmt,
            ...balanceStmts,
            ...learningStmts,
          ] as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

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

  return app;
}
