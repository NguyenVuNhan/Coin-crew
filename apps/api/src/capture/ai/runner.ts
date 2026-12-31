import { sharingPermit } from '@cc/api-db/sharing';
import { and, asc, eq, inArray, lt, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalCaptureAiCalls,
  personalCaptureAiQueue,
  userPersonalSettings,
  personalCaptureFlags,
  personalCaptureRaw,
  personalPlannedItems,
} from '@cc/api-db/schema';
import { newId } from '@cc/api-util/ids';
import { safeError } from '@cc/api-util/logSafe';
import { maskCaptureText, merchantKey, parseAmountField, type AiCaptureResult } from '@cc/api-domain';
import { type CaptureDraft, type CaptureMeta } from '@cc/core';
import {
  duplicateFlagInsertStmt,
  reguessAndFlagCaptureBatch,
} from '../guess';
import { parseOccurredAt } from '../ingest';
import { runChain } from './chain';
import { providerConfigured } from './providers';

// 3 shared D1 calls + up to 15 per person (permit, both providers and one group chunk) = 48.
export const USERS_PER_RUN = 3;
export const ITEMS_PER_CALL = 10;
export const ITEMS_PER_USER = 10;
export const ITEMS_PER_RUN = 30;
export const MAX_ATTEMPTS = 3;
const QUEUE_SCAN = 60;
const RETRY_MS = 60 * 60 * 1000;
const CALLS_KEEP_MS = 90 * 86_400_000;
/** An AI date further than this from the notification time is ignored. */
const OCCURRED_DRIFT_MS = 2 * 86_400_000;

export const CAPTURE_AI_SYSTEM_PROMPT = `You read Vietnamese bank and e-wallet notifications and extract the payment in each one.
Reply with JSON only, in this shape:
{"items":[{"i":0,"amount":"50000","currency":"VND","direction":"out","merchant":"...","occurred_at":"2026-12-09T10:20:00+07:00","account_last4":"1234","not_payment":false}]}
Rules:
- Return exactly one entry per input notification, with "i" equal to that notification's index.
- "amount" is a string in whole units exactly as written, without thousands separators (e.g. "1.250.000 VND" -> "1250000"). Use the transaction amount, never a balance.
- "currency" is an ISO code such as "VND" or "USD".
- "direction" is "out" for money leaving the account (payment, debit, "-"), "in" for money received (credit, "+").
- "merchant" is the shop, payee or payment description, as short as possible.
- "occurred_at" is ISO 8601 with the +07:00 offset when the notification gives a date and time.
- "account_last4" is the last 4 digits of the account or card, when shown.
- "not_payment" is true when the notification is not a payment at all (promotion, login alert, notice).
- Any field you cannot read is null.
- Placeholders such as [SỐ DƯ], [TÊN] and ****1234 are masked values: never read them as amounts or merchants.`;

type QueueRow = { itemId: string; userId: string; attempts: number; createdAt: string };
type Write = BatchItem<'sqlite'>;
type AiMeta = CaptureMeta & { ai?: true };

/** Oldest first, at most ITEMS_PER_USER per user and ITEMS_PER_RUN in total. */
function pickRows(rows: QueueRow[]): QueueRow[] {
  const perUser = new Map<string, number>();
  const picked: QueueRow[] = [];
  for (const r of rows) {
    if (picked.length >= ITEMS_PER_RUN) break;
    const n = perUser.get(r.userId) ?? 0;
    if (!n && perUser.size >= USERS_PER_RUN) continue;
    if (n >= ITEMS_PER_USER) continue;
    perUser.set(r.userId, n + 1);
    picked.push(r);
  }
  return picked;
}

function buildPrompt(texts: { source: string; text: string }[]): string {
  const list = texts.map((t, i) => ({ i, app: t.source, text: t.text }));
  return `Read these ${texts.length} notifications:\n${JSON.stringify(list)}`;
}

/** Applies one AI reading to the item's draft and meta. Never sets `trusted`. */
export function applyAiResult(
  draft: CaptureDraft,
  meta: AiMeta,
  r: AiCaptureResult,
): { draft: CaptureDraft; meta: AiMeta } {
  const d: CaptureDraft = { ...draft };
  const m: AiMeta = { ...meta };
  const fillAll = meta.templateId === null;

  const currency = r.currency && /^[A-Za-z]{3}$/.test(r.currency) ? r.currency.toUpperCase() : null;
  const amount = r.amount !== null ? parseAmountField(r.amount, currency ?? d.currency ?? 'VND') : null;
  if (amount !== null && amount > 0 && (fillAll || d.amount === null)) {
    d.amount = amount;
    d.currency = currency ?? d.currency ?? 'VND';
  }
  if (r.direction !== null && (fillAll || d.type === null)) {
    d.type = r.direction === 'out' ? 'expense' : 'income';
  }
  if (r.merchant !== null && (fillAll || d.merchant === null)) {
    d.merchant = r.merchant;
    m.merchantKey = merchantKey(r.merchant) || null;
  }
  if (r.occurred_at !== null && fillAll) {
    const parsed = parseOccurredAt(r.occurred_at);
    const base = Date.parse(d.occurredAt);
    if (parsed && (Number.isNaN(base) || Math.abs(parsed.date.getTime() - base) <= OCCURRED_DRIFT_MS)) {
      d.occurredAt = parsed.date.toISOString();
    }
  }
  if (r.account_last4 !== null && (fillAll || m.accountLast4 === null)) {
    m.accountLast4 = r.account_last4;
  }
  if (r.not_payment && d.amount === null) {
    m.notPayment = true;
  }
  m.needsAmount = d.amount === null && !m.notPayment;
  m.trusted = false;
  m.ai = true;
  m.read = {
    amount: d.amount,
    direction: d.type === 'expense' ? 'out' : d.type === 'income' ? 'in' : null,
    merchant: d.merchant,
    occurredAt: d.occurredAt,
  };
  return { draft: d, meta: m };
}

/**
 * Hourly AI reading of problem capture items (#121 §5). Only users whose consent is `yes` at
 * run time are sent, masked, one user per prompt. Never throws.
 */
export async function runCaptureAi(env: Env, now: Date): Promise<void> {
  try {
    const db = getDb(env);
    const nowIso = now.toISOString();
    const purgeCalls = db
      .delete(personalCaptureAiCalls)
      .where(lt(personalCaptureAiCalls.createdAt, new Date(now.getTime() - CALLS_KEEP_MS).toISOString()));

    if (!providerConfigured('gemini', env) && !providerConfigured('groq', env)) {
      await purgeCalls.run();
      return;
    }

    const due = await db
      .select({
        itemId: personalCaptureAiQueue.itemId,
        userId: personalCaptureAiQueue.userId,
        attempts: personalCaptureAiQueue.attempts,
        createdAt: personalCaptureAiQueue.createdAt,
      })
      .from(personalCaptureAiQueue)
      .where(lte(personalCaptureAiQueue.nextRunAt, nowIso))
      .orderBy(asc(personalCaptureAiQueue.createdAt))
      .limit(QUEUE_SCAN)
      .all();
    const picked = pickRows(due);
    if (picked.length === 0) {
      await purgeCalls.run();
      return;
    }

    const itemIds = picked.map((r) => r.itemId);
    const userIds = [...new Set(picked.map((r) => r.userId))];
    const [settings, items, raws] = await db.batch([
      db
        .select({ userId: userPersonalSettings.userId, enabled: userPersonalSettings.enabled })
        .from(userPersonalSettings)
        .where(inArray(userPersonalSettings.userId, userIds)),
      db
        .select({
          id: personalPlannedItems.id,
          userId: personalPlannedItems.userId,
          kind: personalPlannedItems.kind,
          status: personalPlannedItems.status,
          draft: personalPlannedItems.draft,
          meta: personalPlannedItems.meta,
        })
        .from(personalPlannedItems)
        .where(inArray(personalPlannedItems.id, itemIds)),
      db
        .select({ itemId: personalCaptureRaw.itemId, rawText: personalCaptureRaw.rawText })
        .from(personalCaptureRaw)
        .where(inArray(personalCaptureRaw.itemId, itemIds)),
    ]);
    const enabled = new Set(settings.filter((s) => s.enabled === 1).map((s) => s.userId));
    const itemById = new Map(items.map((i) => [i.id, i]));
    const rawById = new Map(raws.map((r) => [r.itemId, r.rawText]));

    const doneIds: string[] = [];
    const failedByError = new Map<string, string[]>();
    const writes: Write[] = [];
    const callRows: (typeof personalCaptureAiCalls.$inferInsert)[] = [];

    type Work = { row: QueueRow; draft: CaptureDraft; meta: AiMeta; source: string; text: string };
    const byUser = new Map<string, Work[]>();
    for (const row of picked) {
      const item = itemById.get(row.itemId);
      const raw = rawById.get(row.itemId);
      if (
        !item ||
        item.userId !== row.userId ||
        item.kind !== 'capture' ||
        item.status !== 'waiting' ||
        !item.draft ||
        !item.meta ||
        raw === undefined ||
        !enabled.has(row.userId)
      ) {
        doneIds.push(row.itemId);
        continue;
      }
      let draft: CaptureDraft;
      let meta: AiMeta;
      try {
        draft = JSON.parse(item.draft) as CaptureDraft;
        meta = JSON.parse(item.meta) as AiMeta;
      } catch {
        doneIds.push(row.itemId);
        continue;
      }
      const list = byUser.get(row.userId) ?? [];
      list.push({ row, draft, meta, source: meta.source, text: maskCaptureText(raw, 'ai') });
      byUser.set(row.userId, list);
    }

    const fail = (itemId: string, error: string) => {
      const list = failedByError.get(error) ?? [];
      list.push(itemId);
      failedByError.set(error, list);
    };

    for (const [userId, work] of byUser) {
      const permit = await sharingPermit(db, userId, 'messages');
      if (!permit) {
        doneIds.push(...work.map((w) => w.row.itemId));
        continue;
      }
      const userApplied: { prev: Work; draft: CaptureDraft; meta: AiMeta }[] = [];
      for (let start = 0; start < work.length; start += ITEMS_PER_CALL) {
        const chunk = work.slice(start, start + ITEMS_PER_CALL);
        const { results, attempts } = await runChain(
          env,
          permit,
          CAPTURE_AI_SYSTEM_PROMPT,
          buildPrompt(chunk.map((w) => ({ source: w.source, text: w.text }))),
          chunk.length,
        );
        for (const a of attempts) {
          callRows.push({
            id: newId(),
            provider: a.provider,
            ok: a.ok ? 1 : 0,
            errorCode: a.error,
            latencyMs: a.latencyMs,
            items: chunk.length,
            createdAt: nowIso,
          });
        }
        const lastError = attempts.at(-1)?.error ?? 'other';
        for (let i = 0; i < chunk.length; i++) {
          const w = chunk[i]!;
          const r = results?.get(i);
          if (!r) {
            fail(w.row.itemId, results ? 'missing' : lastError);
            continue;
          }
          const next = applyAiResult(w.draft, w.meta, r);
          userApplied.push({ prev: w, draft: next.draft, meta: next.meta });
        }
      }

      if (userApplied.length === 0) continue;

      const enriched = await reguessAndFlagCaptureBatch(
        db,
        userId,
        userApplied.map((a) => ({
          itemId: a.prev.row.itemId,
          draft: a.draft,
          meta: a.meta,
        })),
        now,
      );

      for (let i = 0; i < enriched.length; i++) {
        const item = enriched[i]!;
        const prevDraft = userApplied[i]!.prev.draft;
        writes.push(
          db
            .update(personalPlannedItems)
            .set({
              draft: JSON.stringify(item.draft),
              meta: JSON.stringify(item.meta),
              dueOn: item.dueOn,
            })
            .where(
              and(eq(personalPlannedItems.id, item.itemId), eq(personalPlannedItems.status, 'waiting')),
            ) as unknown as Write,
        );
        if (
          prevDraft.amount !== null &&
          (item.draft.amount !== prevDraft.amount ||
            item.draft.type !== prevDraft.type ||
            item.draft.occurredAt !== prevDraft.occurredAt ||
            item.draft.walletId !== prevDraft.walletId)
        ) {
          writes.push(
            db
              .delete(personalCaptureFlags)
              .where(eq(personalCaptureFlags.itemId, item.itemId)) as unknown as Write,
          );
        }
        const flagStmt = duplicateFlagInsertStmt(db, item.itemId, item.matchedFlags, nowIso);
        if (flagStmt) {
          writes.push(flagStmt);
        }
        doneIds.push(item.itemId);
      }
    }

    if (doneIds.length > 0) {
      writes.push(
        db.delete(personalCaptureAiQueue).where(inArray(personalCaptureAiQueue.itemId, doneIds)) as unknown as Write,
      );
    }
    const nextRunAt = new Date(now.getTime() + RETRY_MS).toISOString();
    const allFailed: string[] = [];
    for (const [error, ids] of failedByError) {
      allFailed.push(...ids);
      writes.push(
        db
          .update(personalCaptureAiQueue)
          .set({ attempts: sql`${personalCaptureAiQueue.attempts} + 1`, lastError: error, nextRunAt })
          .where(inArray(personalCaptureAiQueue.itemId, ids)) as unknown as Write,
      );
    }
    if (allFailed.length > 0) {
      writes.push(
        db
          .delete(personalCaptureAiQueue)
          .where(
            and(
              inArray(personalCaptureAiQueue.itemId, allFailed),
              sql`${personalCaptureAiQueue.attempts} >= ${MAX_ATTEMPTS}`,
            ),
          ) as unknown as Write,
      );
    }
    if (callRows.length > 0) {
      writes.push(db.insert(personalCaptureAiCalls).values(callRows) as unknown as Write);
    }
    writes.push(purgeCalls as unknown as Write);
    await db.batch(writes as [Write, ...Write[]]);
  } catch (err) {
    console.error('[capture-ai] run failed', safeError(err));
  }
}
