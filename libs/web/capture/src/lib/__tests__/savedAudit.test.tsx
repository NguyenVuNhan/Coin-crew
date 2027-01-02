import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BankCheckView, SavedDifference } from '@cc/core-capture';
import { fakePlatform, fakeReading } from '@cc/web-shared/test/fakePlatform';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { AuditStep } from '../../components/pictures/AuditStep';
import { checkedLine, checkView, pictureText } from '../../test/pictures';
import { baseRoutes, CHECK } from '../../test/resultApi';
import { useSaveDifferences, type AuditNumbers } from '../auditNumbers';
import { savedReasons } from '../bankAudit';
import type { PictureImport } from '../pictureImport';

const matchedView = (differences: SavedDifference[]) =>
  checkView({
    lines: [checkedLine('a', { amount: 38_000, state: 'matched' })],
    differences,
  });

function SaveHarness({ view, numbers }: { view: BankCheckView; numbers: AuditNumbers }) {
  useSaveDifferences(view, numbers);
  return null;
}

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

afterEach(() => vi.unstubAllGlobals());

describe('saved reasons and saved difference consistency', () => {
  it('suppresses the breakdown when reasons no longer add up to the saved difference', () => {
    const view = matchedView([{ last4: '7890', at: '2026-08-31T10:55:03', amount: -50_000, unexplained: -12_000 }]);
    expect(savedReasons(view, view.differences[0]!)).toEqual([]);

    const platform = fakePlatform({ kind: 'web', apiBase: '', pictureReading: fakeReading([pictureText()]) });
    mockApi(baseRoutes(view));
    const p = { step: 'audit', view, joined: null, hasCrop: () => false, decide: async () => {} } as unknown as PictureImport;
    renderAt(
      <AuditStep p={p} view={view} numbers={{ summaries: [], untimed: new Map(), ready: true }} onStay={() => {}} />,
      { route: '/import/pictures/check-1?view=audit', path: '/import/pictures/:id?', platform },
    );
    const box = screen.getByTestId('audit-balance-7890');
    expect(box).toHaveTextContent('-50.000');
    expect(box).not.toHaveTextContent('Made up of');
    expect(within(box).queryByTestId('audit-reason-unexplained')).toBeNull();
  });

  it('keeps stored snapshot reasons when they still add up to the saved difference', () => {
    const saved: SavedDifference = {
      last4: '7890',
      at: '2026-08-31T10:55:03',
      amount: -38_000,
      unexplained: 0,
      reasons: [{ kind: 'missing', amount: -38_000 }],
    };
    const view = matchedView([saved]);
    expect(savedReasons(view, saved)).toEqual([{ kind: 'missing', amount: -38_000 }]);
  });

  it('suppresses stored snapshot reasons if their sum disagrees with the saved difference', () => {
    const saved: SavedDifference = {
      last4: '7890',
      at: '2026-08-31T10:55:03',
      amount: -38_000,
      unexplained: 0,
      reasons: [{ kind: 'missing', amount: -20_000 }],
    };
    const view = matchedView([saved]);
    expect(savedReasons(view, saved)).toEqual([]);
  });
});

describe('useSaveDifferences serialization and retry', () => {
  it('retries a failed PUT for unchanged inputs and stops once confirmed', async () => {
    let attempts = 0;
    mockApi({
      [`PUT ${CHECK}/differences`]: () => {
        attempts += 1;
        if (attempts === 1) {
          return Response.json({ error: { code: 'INTERNAL', message: 'fail' } }, { status: 500 });
        }
        return new Response(null, { status: 204 });
      },
    });

    const view = checkView();
    const makeNumbers = (): AuditNumbers => ({
      summaries: [
        {
          last4: '7890',
          bank: 962_000,
          coinCrew: 1_000_000,
          difference: -38_000,
          reasons: [{ kind: 'missing', amount: -38_000 }],
          at: '2026-08-31T10:55:03',
        },
      ],
      untimed: new Map(),
      ready: true,
    });

    const { rerender } = render(wrap(<SaveHarness view={view} numbers={makeNumbers()} />));
    await waitFor(() => expect(attempts).toBe(1));
    // Wait for the rejection to settle
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Rerender with identical difference values -> must retry because attempt 1 failed
    rerender(wrap(<SaveHarness view={view} numbers={makeNumbers()} />));
    await waitFor(() => expect(attempts).toBe(2));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    // Rerender again with identical values -> must NOT send a 3rd PUT now that server confirmed
    rerender(wrap(<SaveHarness view={view} numbers={makeNumbers()} />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(attempts).toBe(2);
  });

  it('serializes saves one at a time and includes snapshot reasons', async () => {
    const resolvers: (() => void)[] = [];
    const bodies: unknown[] = [];
    mockApi({
      [`PUT ${CHECK}/differences`]: (init?: RequestInit) => {
        bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
        return new Promise<Response>((resolve) => {
          resolvers.push(() => resolve(new Response(null, { status: 204 })));
        });
      },
    });

    const view = checkView();
    const numbersFor = (amount: number): AuditNumbers => ({
      summaries: [
        {
          last4: '7890',
          bank: 1_000_000 + amount,
          coinCrew: 1_000_000,
          difference: amount,
          reasons: [{ kind: 'missing', amount }],
          at: '2026-08-31T10:55:03',
        },
      ],
      untimed: new Map(),
      ready: true,
    });

    const { rerender } = render(wrap(<SaveHarness view={view} numbers={numbersFor(-10_000)} />));
    await waitFor(() => expect(bodies).toHaveLength(1));

    // While PUT #1 is still in flight, update twice -> must NOT start PUT #2 yet
    rerender(wrap(<SaveHarness view={view} numbers={numbersFor(-20_000)} />));
    rerender(wrap(<SaveHarness view={view} numbers={numbersFor(-30_000)} />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(bodies).toHaveLength(1);

    // Finish PUT #1 -> PUT #2 starts with the latest queued snapshot (-30_000) and its reasons
    await act(async () => {
      resolvers.shift()!();
    });
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({
      differences: [
        {
          last4: '7890',
          at: '2026-08-31T10:55:03',
          amount: -30_000,
          unexplained: 0,
          reasons: [{ kind: 'missing', amount: -30_000 }],
        },
      ],
    });
    await act(async () => {
      resolvers.shift()!();
    });
  });
});
