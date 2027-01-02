import { describe, expect, it } from 'vitest';
import type { JoinedLines } from '@cc/core-capture';
import type { ListResponse } from '@cc/core';
import { checkedLine, checkView } from '../../test/pictures';
import { afterMoment } from '../auditNumbers';
import { accountsOf, auditSummary, differenceToSave, savedReasons } from '../bankAudit';

const joinedWith = (balanceAfter: number | null, time = '10:55:03') =>
  ({ lines: [{ kind: 'account', last4: '7890', date: '2026-08-31', time, balanceAfter }] }) as unknown as JoinedLines;

const gap = { id: 'g', last4: '7890', from: '2026-08-31T09:00:00', to: '2026-08-31T10:00:00', amount: -120_000, hint: false, accepted: false };
const view = checkView({
  gaps: [gap],
  lines: [
    checkedLine('a', {
      amount: 55_000, state: 'different_wallet',
      match: { kind: 'transaction', id: 't', amount: 55_000, currency: 'VND', direction: 'out', walletId: 'w2', at: '2026-08-31T10:55:00+07:00', hasTime: true, title: 'Lunch', categoryId: null, walletName: 'Cash', group: null, editable: true },
    }),
  ],
});

describe('the audit figures', () => {
  it('explains the difference by a gap of 120000 and a wallet difference of 55000', () => {
    // The wallet never saw the gap or the lunch.
    const summary = auditSummary(view, joinedWith(825_000), 1_000_000, 0)!;
    expect(summary).toMatchObject({ bank: 825_000, coinCrew: 1_000_000, difference: -175_000, at: '2026-08-31T10:55:03' });
    expect(summary.reasons).toEqual([{ kind: 'gap', amount: -120_000 }, { kind: 'wallet', amount: -55_000 }]);
  });

  it('takes later entries out of the CoinCrew figure and names what is left', () => {
    const summary = auditSummary(view, joinedWith(825_000), 990_000, -20_000)!;
    expect(summary.coinCrew).toBe(1_010_000);
    expect(summary.reasons.at(-1)).toEqual({ kind: 'unexplained', amount: -10_000 });
  });

  it('is null without a balance, without an account, and when the pictures stop before the newest line', () => {
    expect(auditSummary(view, joinedWith(null), 0, 0)).toBeNull();
    expect(auditSummary(view, joinedWith(1, '09:00:00'), 0, 0)).toBeNull();
    const card = checkView({ lines: [checkedLine('c', { kind: 'card' })] });
    expect(accountsOf(card)).toEqual([]);
    expect(auditSummary(card, joinedWith(1), 0, 0)).toBeNull();
  });

  it('keeps the difference and the unexplained part, never a balance', () => {
    const saved = differenceToSave(auditSummary(view, joinedWith(825_000), 990_000, 0)!);
    expect(saved).toEqual({ last4: '7890', at: '2026-08-31T10:55:03', amount: -165_000, unexplained: 10_000 });
    expect(savedReasons(view, saved).map((r) => r.kind)).toEqual(['gap', 'wallet', 'unexplained']);
  });

  it('counts entries on the last day without a time as before it', () => {
    const entry = (time: string | null, amount: number, date = '2026-08-31') =>
      ({ kind: 'entry', entry: { date, time, amount, type: 'expense' } });
    const list = { rows: [entry(null, 5), entry('10:55', 7), entry('11:00', 11), entry(null, 13, '2026-09-01')], totals: [] };
    expect(afterMoment(list as unknown as ListResponse, '2026-08-31T10:55:03')).toEqual({ later: -24, untimed: 1 });
  });
});
