// What the audit needs beyond the check itself: each account's wallet balance now and what came after
// the last bank line. All of it stays on this device; only the difference is sent.
import { useEffect, useRef } from 'react';
import { useQueries } from '@tanstack/react-query';
import { addDaysUtc, groupRowEffect, type ListResponse } from '@cc/core';
import type { BankCheckView, JoinedLines, SavedDifference } from '@cc/core-capture';
import { apiFetch } from '@cc/web-data-access/client';
import { buildListQueryString, PERSONAL_LIST_KEY, useWalletDetails } from '@cc/web-data-access/personalMoney';
import { todayLocal } from '@cc/web-util/localDate';
import { sendDifferences } from '../data/bankImports';
import { accountsOf, auditSummary, differenceToSave, lastBalance, walletOf, type AuditSummary } from './bankAudit';

/** The longest period one list request takes. */
const LIST_DAYS = 366;
/** More than this is a mistyped date, not an old wallet: one request a year would never end. */
const MAX_PERIODS = 15;

export interface AuditNumbers {
  summaries: AuditSummary[];
  /** Entries on an account's last day without a time, by last four digits. */
  untimed: Map<string, number>;
  /** Accounts whose later entries or wallet balance could not be read completely. */
  failed?: Set<string>;
  /** Every balance and list has been read, and none is being read again. */
  ready: boolean;
}

/** Consecutive non-overlapping date windows of at most 366 days from `from` through `until`. */
export function auditPeriods(from: string, until: string): { from: string; to: string }[] {
  const end = until > from ? until : from;
  const periods: { from: string; to: string }[] = [];
  let start = from;
  while (start <= end) {
    const maxTo = addDaysUtc(start, LIST_DAYS);
    const to = maxTo < end ? maxTo : end;
    periods.push({ from: start, to });
    if (to >= end) break;
    start = addDaysUtc(to, 1);
  }
  return periods;
}

/** What the entries after `at` added to the wallet, and how many that day have no time. */
export function afterMoment(list: ListResponse, at: string): { later: number; untimed: number } {
  const day = at.slice(0, 10);
  const time = at.slice(11, 16);
  let later = 0;
  let untimed = 0;
  const take = (date: string, entryTime: string | null, delta: number) => {
    if (date === day && !entryTime) untimed += 1;
    else if (date > day || (date === day && entryTime! > time)) later += delta;
  };
  for (const row of list.rows) {
    if (row.kind !== 'entry') continue;
    const { type, amount, date } = row.entry;
    take(date, row.entry.time, type === 'income' || type === 'transfer_in' || type === 'sell' ? amount : -amount);
  }
  for (const row of list.groupRows ?? []) {
    const { walletDelta } = groupRowEffect(row, { defaultGroupCategoryId: null, countLoans: false });
    if (walletDelta !== 0) take(row.date, null, walletDelta);
  }
  return { later, untimed };
}

export function useAuditNumbers(view: BankCheckView | null, joined: JoinedLines | null): AuditNumbers {
  const accounts =
    view && joined && !view.removed
      ? accountsOf(view).flatMap((last4) => {
          const last = lastBalance(view, joined, last4);
          const walletId = walletOf(view, last4);
          return last && walletId ? [{ last4, walletId, at: last.at }] : [];
        })
      : [];
  const today = todayLocal();
  const latest = view?.latestEntryDate && view.latestEntryDate > today ? view.latestEntryDate : today;
  const wallets = useWalletDetails({ enabled: accounts.length > 0 });
  const ranges = accounts.map(({ at }) => {
    const periods = auditPeriods(at.slice(0, 10), latest);
    return { periods, tooLong: periods.length > MAX_PERIODS };
  });
  const lists = useQueries({
    queries: accounts.map(({ walletId }, i) => {
      const { periods, tooLong } = ranges[i]!;
      const from = periods[0]!.from;
      const end = periods.at(-1)!.to;
      return {
        enabled: !tooLong,
        queryKey: [...PERSONAL_LIST_KEY, 'audit', walletId, from, end],
        queryFn: () =>
          Promise.all(
            periods.map((period) => {
              const query = { ...period, walletId, groups: 'show' as const };
              return apiFetch<ListResponse>(`/api/me/personal/transactions${buildListQueryString(query)}`);
            }),
          ),
      };
    }),
  });

  const summaries: AuditSummary[] = [];
  const untimed = new Map<string, number>();
  const failed = new Set<string>();
  accounts.forEach(({ last4, walletId, at }, i) => {
    const listQuery = lists[i];
    if (ranges[i]!.tooLong || wallets.isError || listQuery?.isError) {
      failed.add(last4);
      return;
    }
    const wallet = wallets.data?.wallets.find((w) => w.id === walletId);
    const parts = listQuery?.data;
    if (!view || !joined || !wallet || !parts) return;
    let later = 0;
    let untimedCount = 0;
    for (const part of parts) {
      const after = afterMoment(part, at);
      later += after.later;
      untimedCount += after.untimed;
    }
    const own = { ...view, lines: view.lines.filter((l) => l.kind === 'account' && l.last4 === last4) };
    const summary = auditSummary(own, joined, wallet.balance, later);
    if (!summary) return;
    summaries.push(summary);
    untimed.set(last4, untimedCount);
  });
  const ready =
    !accounts.length ||
    (!wallets.isFetching &&
      !wallets.isError &&
      Boolean(wallets.data) &&
      lists.every((l, i) => ranges[i]!.tooLong || (!l.isFetching && !l.isError && Boolean(l.data))));
  return { summaries, untimed, failed, ready };
}

/**
 * Saves each account's difference whenever it, or "checked up to", changes. Saving also makes the
 * server keep the newest mark, which only a change to the check does.
 */
export function useSaveDifferences(view: BankCheckView | null, numbers: AuditNumbers): void {
  const confirmed = useRef('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const queued = useRef<{ importId: string; key: string; differences: SavedDifference[] } | null>(null);
  const latestFailed = useRef<{ importId: string; key: string; differences: SavedDifference[] } | null>(null);

  const flush = useRef<() => void>(() => {});
  flush.current = () => {
    if (inFlight.current || !queued.current) return;
    if (queued.current.key === confirmed.current) {
      queued.current = null;
      return;
    }
    const next = queued.current;
    queued.current = null;
    inFlight.current = true;
    sendDifferences(next.importId, next.differences)
      .then(
        () => {
          if (!mounted.current) return;
          confirmed.current = next.key;
          if (latestFailed.current?.key === next.key) latestFailed.current = null;
        },
        () => {
          if (!mounted.current) return;
          latestFailed.current = next;
        },
      )
      .finally(() => {
        inFlight.current = false;
        if (mounted.current && queued.current && queued.current.key !== confirmed.current) {
          flush.current();
        }
      });
  };

  useEffect(() => {
    mounted.current = true;
    const onOnline = () => {
      if (latestFailed.current && latestFailed.current.key !== confirmed.current && !queued.current) {
        queued.current = latestFailed.current;
        flush.current();
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      mounted.current = false;
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (!view || view.removed || !numbers.ready) return;
    const computed: SavedDifference[] = numbers.summaries.map((summary) => {
      const base = differenceToSave(summary);
      return summary.reasons.some((r) => r.kind !== 'unexplained')
        ? { ...base, reasons: summary.reasons }
        : base;
    });
    if (!computed.length && !view.checkedUpTo.length) return;
    const differences: SavedDifference[] = [
      ...computed,
      ...view.differences.filter((d) => !computed.some((c) => c.last4 === d.last4)),
    ];
    const key = JSON.stringify([view.import.id, computed, view.checkedUpTo]);
    if (key === confirmed.current) return;
    queued.current = { importId: view.import.id, key, differences };
    flush.current();
  }, [view, numbers]);
}
