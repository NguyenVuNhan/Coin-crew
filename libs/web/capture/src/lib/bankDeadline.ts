import { useEffect, useState } from 'react';
import type { InboxItemView, InboxResponse } from '@cc/core';
import type { BankCheckView } from '@cc/core-capture';

/** Largest safe delay for setTimeout (signed 32-bit int) so far-future dates never overflow. */
const MAX_TIMEOUT_MS = 2_147_483_647;

export function isDeadlinePassed(deadline: string | null | undefined, nowMs = Date.now()): boolean {
  if (typeof deadline !== 'string' || !deadline) return false;
  const ms = Date.parse(deadline);
  return Number.isFinite(ms) && nowMs >= ms;
}

/** Returns the current timestamp and re-renders at the earliest future deadline (and on tab focus). */
export function useDeadlineNow(deadlines: readonly (string | null | undefined)[]): number {
  const [now, setNow] = useState(() => Date.now());
  const earliestFuture = deadlines.reduce<number | null>((best, value) => {
    if (typeof value !== 'string' || !value) return best;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms) || ms <= now) return best;
    return best === null || ms < best ? ms : best;
  }, null);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (earliestFuture !== null) {
      const delay = Math.max(0, Math.min(earliestFuture - Date.now(), MAX_TIMEOUT_MS));
      timer = setTimeout(sync, delay);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (timer !== undefined) clearTimeout(timer);
    };
    // `now`: a deadline further away than one timer can wait needs the next one.
  }, [earliestFuture, now]);

  return now;
}

/** Strips lines, gaps and bank words from a cached check once its retention deadline passes. */
export function expireCheckView(view: BankCheckView, nowMs = Date.now()): BankCheckView {
  if (view.removed || !isDeadlinePassed(view.keptUntil, nowMs)) return view;
  return {
    ...view,
    import: {
      ...view.import,
      ...(view.import.check ? { check: { ...view.import.check, removed: true } } : {}),
    },
    lines: [],
    gaps: [],
    removed: true,
  };
}

/** Removes expired or access-gated bank words (and picture source labels when access is off) from an inbox item. */
export function sanitizeInboxItem(
  item: InboxItemView,
  hasPictureAccess: boolean,
  nowMs = Date.now(),
): InboxItemView {
  const capture = item.capture;
  if (!capture) return item;
  const hasBankWords = typeof capture.meta.bankWords === 'string' && capture.meta.bankWords.length > 0;
  const expired = isDeadlinePassed(capture.meta.bankWordsUntil, nowMs);
  const hideBankWords = hasBankWords && (!hasPictureAccess || expired);
  const hidePictureSource = !hasPictureAccess && Boolean(capture.meta.source?.startsWith('picture:'));
  if (!hideBankWords && !hidePictureSource) return item;

  const nextMeta = { ...capture.meta };
  if (hideBankWords) {
    delete nextMeta.bankWords;
    delete nextMeta.bankWordsUntil;
    if (item.status !== 'confirmed') nextMeta.merchantKey = null;
  }
  if (hidePictureSource) {
    nextMeta.source = 'sheet';
  }
  const nextDraft =
    hideBankWords && item.status !== 'confirmed'
      ? { ...capture.draft, merchant: null }
      : capture.draft;

  return {
    ...item,
    capture: {
      ...capture,
      draft: nextDraft,
      meta: nextMeta,
    },
  };
}

/** Applies deadline and access-off projection to cached inbox data. */
export function sanitizeInboxResponse(
  data: InboxResponse,
  hasPictureAccess: boolean,
  nowMs = Date.now(),
): InboxResponse {
  return {
    ...data,
    days: data.days.map((day) => ({
      ...day,
      items: day.items.map((item) => sanitizeInboxItem(item, hasPictureAccess, nowMs)),
    })),
    dismissed: data.dismissed.map((item) => sanitizeInboxItem(item, hasPictureAccess, nowMs)),
    notPayment: data.notPayment.map((item) => sanitizeInboxItem(item, hasPictureAccess, nowMs)),
    imports: hasPictureAccess
      ? data.imports
      : data.imports?.map((imp) => {
          if (!imp.kind && !imp.bank) return imp;
          const rest = { ...imp };
          delete rest.kind;
          delete rest.bank;
          return rest;
        }),
  };
}
