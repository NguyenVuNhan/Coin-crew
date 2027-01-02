import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JoinedLines } from '@cc/core-capture';
import { diffDaysUtc, addDaysUtc } from '@cc/core';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { AuditStep } from '../../components/pictures/AuditStep';
import { checkedLine, checkView, pictureText } from '../../test/pictures';
import { BASE, baseRoutes } from '../../test/resultApi';
import type { PictureImport } from '../pictureImport';
import { useAuditNumbers } from '../auditNumbers';

const LIST = '/api/me/personal/transactions';

const joinedOld = (date: string, balanceAfter: number, time = '10:00:00') =>
  ({
    lines: [{ kind: 'account', last4: '7890', date, time, balanceAfter }],
    gaps: [],
    unreadCards: 0,
  }) as unknown as JoinedLines;

const oldView = (date: string, extra: Partial<ReturnType<typeof checkView>> = {}) =>
  checkView({
    lines: [checkedLine('l1', { date, time: '10:00:00', walletId: 'w1', state: 'matched' })],
    ...extra,
  });

function AuditHarness({
  view,
  joined,
}: {
  view: ReturnType<typeof checkView>;
  joined: JoinedLines;
}) {
  const numbers = useAuditNumbers(view, joined);
  const p = {
    step: 'audit',
    view,
    joined,
    hasCrop: () => false,
    decide: async () => {},
  } as unknown as PictureImport;
  return <AuditStep p={p} view={view} numbers={numbers} onStay={() => {}} />;
}

afterEach(() => vi.unstubAllGlobals());

describe('useAuditNumbers for pictures older than 366 days', () => {
  it('fetches consecutive non-overlapping periods through the latest ledger date and subtracts day-367+ entries', async () => {
    const picDate = '2024-06-01';
    const day367 = addDaysUtc(picDate, 367);
    const futureDate = '2028-02-15';
    const view = oldView(picDate, { latestEntryDate: futureDate });
    const joined = joinedOld(picDate, 1_000_000);

    const requestedRanges: { from: string; to: string }[] = [];
    const entries = [
      { id: 'e1', date: addDaysUtc(picDate, 10), time: '12:00', amount: 100_000, type: 'expense' as const },
      { id: 'e2', date: day367, time: '12:00', amount: 250_000, type: 'expense' as const },
      { id: 'e3', date: futureDate, time: '09:00', amount: 50_000, type: 'expense' as const },
    ];

    mockApi({
      ...baseRoutes(view),
      'GET /api/me/personal/wallets': {
        wallets: [{ id: 'w1', name: 'Vietcombank', currency: 'VND', balance: 600_000, kind: 'everyday', startAmount: 0, startDate: '2024-01-01', startCostVnd: null, vndValue: null, icon: null, sortOrder: 0, archived: false, entryCount: 3, isDefault: true }],
      },
      [`GET ${LIST}`]: (_init: RequestInit | undefined, url: string) => {
        const params = new URL(url, 'http://local').searchParams;
        const from = params.get('from')!;
        const to = params.get('to')!;
        requestedRanges.push({ from, to });
        const rows = entries
          .filter((e) => e.date >= from && e.date <= to)
          .map((e) => ({ kind: 'entry', entry: e }));
        return Response.json({ rows, totals: [], groupRows: [] });
      },
    });

    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<AuditHarness view={view} joined={joined} />, { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform });

    const box = await screen.findByTestId('audit-balance-7890');
    // Wallet now is 600,000; later expenses total 400,000 (100k + 250k on day 367 + 50k on 2028-02-15).
    // Reconstructed balance at picDate = 600,000 - (-400,000) = 1,000,000 -> difference = 0!
    await waitFor(() => expect(box).toHaveTextContent('The balances agree'));

    expect(requestedRanges.length).toBeGreaterThanOrEqual(4);
    expect(requestedRanges[0]!.from).toBe(picDate);
    expect(requestedRanges.at(-1)!.to).toBe(futureDate);
    for (let i = 0; i < requestedRanges.length; i++) {
      const r = requestedRanges[i]!;
      expect(diffDaysUtc(r.from, r.to)).toBeLessThanOrEqual(366);
      if (i > 0) {
        expect(r.from).toBe(addDaysUtc(requestedRanges[i - 1]!.to, 1));
      }
    }
  });

  it('shows no comparison when any period request fails', async () => {
    const picDate = '2024-06-01';
    const view = oldView(picDate, {
      latestEntryDate: '2027-01-02',
      differences: [{ last4: '7890', at: `${picDate}T10:00:00`, amount: -99_000, unexplained: -99_000 }],
    });
    const joined = joinedOld(picDate, 1_000_000);

    let call = 0;
    mockApi({
      ...baseRoutes(view),
      [`GET ${LIST}`]: () => {
        call += 1;
        if (call === 2) return Response.json({ error: { code: 'INTERNAL', message: 'fail' } }, { status: 500 });
        return Response.json({ rows: [], totals: [], groupRows: [] });
      },
      [`PUT ${BASE}/check-1/differences`]: null,
    });

    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<AuditHarness view={view} joined={joined} />, { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform });

    await waitFor(() => expect(call).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.queryByTestId('audit-balance-7890')).toBeNull());
  });

  it('asks nothing and shows no comparison when a mistyped date is centuries away', async () => {
    const picDate = '2024-06-01';
    const view = oldView(picDate, { latestEntryDate: '9026-01-02' });
    const api = mockApi({ ...baseRoutes(view), [`GET ${LIST}`]: { rows: [], totals: [], groupRows: [] } });
    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    renderAt(<AuditHarness view={view} joined={joinedOld(picDate, 1_000_000)} />, { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform });
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/api/me/personal/wallets'))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('audit-balance-7890')).toBeNull());
    expect(api.calls.filter((c) => c.path.startsWith(LIST))).toHaveLength(0);
  });
});
