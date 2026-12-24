import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CategoryView,
  DupCandidate,
  InboxItemView,
  InboxResponse,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { InboxScreen } from '../InboxScreen';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-29',
  };
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
  name: 'VCB',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  excludeFromReports: false,
};

const foodCategory: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

function makeCaptureItem(
  id: string,
  opts: {
    dueOn?: string;
    merchant?: string;
    amount?: number | null;
    looksFine?: boolean;
    flags?: { kind: DupCandidate['kind']; id: string }[];
    status?: 'waiting' | 'dismissed';
    waitingDays?: number;
    trusted?: boolean;
  } = {},
): InboxItemView {
  const dueOn = opts.dueOn ?? '2026-11-29';
  const amount = opts.amount === undefined ? 85_000 : opts.amount;
  const flags = opts.flags ?? [];
  const looksFine = opts.looksFine ?? (flags.length === 0 && amount !== null);
  const trusted = opts.trusted ?? looksFine;

  return {
    id,
    kind: 'capture',
    ruleId: null,
    dueOn,
    draft: null,
    status: opts.status ?? 'waiting',
    meta: null,
    createdOn: dueOn,
    waitingDays: opts.waitingDays ?? 0,
    capture: {
      draft: {
        type: 'expense',
        amount,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: opts.merchant ?? `GRAB FOOD ${id}`,
        occurredAt: `${dueOn}T12:40:00.000Z`,
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: trusted ? 'tpl-1' : null,
        trusted,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_915_000,
        merchantKey: 'GRAB FOOD',
        clue: null,
        needsAmount: amount === null,
      },
      hasRaw: true,
      flags,
      looksFine,
    },
  };
}

function renderInboxVi() {
  const utils = renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('InboxScreen', () => {
  it('renders two days newest first', async () => {
    const inbox: InboxResponse = {
      days: [
        { date: '2026-11-29', items: [makeCaptureItem('c-new', { dueOn: '2026-11-29' })], fineCount: 1 },
        { date: '2026-11-28', items: [makeCaptureItem('c-old', { dueOn: '2026-11-28' })], fineCount: 1 },
      ],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 1,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi();

    const day29 = await screen.findByTestId('inbox-day-2026-11-29');
    const day28 = await screen.findByTestId('inbox-day-2026-11-28');

    expect(
      day29.compareDocumentPosition(day28) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('posts confirm-batch with only the fine ids when clicking "Xác nhận 3 khoản ổn" and shows no tick on a flagged row', async () => {
    const fine1 = makeCaptureItem('c-1', { merchant: 'Highlands Coffee', looksFine: true });
    const fine2 = makeCaptureItem('c-2', { merchant: 'Phúc Long', looksFine: true });
    const fine3 = makeCaptureItem('c-3', { merchant: 'GrabFood', looksFine: true });
    const flagged = makeCaptureItem('c-dup', {
      merchant: 'ShopeePay',
      looksFine: false,
      flags: [{ kind: 'transaction', id: 'tx-1' }],
    });

    const inbox: InboxResponse = {
      days: [
        {
          date: '2026-11-29',
          items: [fine1, fine2, fine3, flagged],
          fineCount: 3,
        },
      ],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/confirm-batch': {
        results: [
          { id: 'c-1', ok: true },
          { id: 'c-2', ok: true },
          { id: 'c-3', ok: true },
        ],
      },
    });

    renderInboxVi();

    const fineRow = await screen.findByTestId('inbox-row-c-1');
    expect(within(fineRow).getByTestId('inbox-row-tick-c-1')).toBeInTheDocument();

    const flaggedRow = await screen.findByTestId('inbox-row-c-dup');
    expect(within(flaggedRow).queryByTestId('inbox-row-tick-c-dup')).not.toBeInTheDocument();

    const confirmBtn = screen.getByTestId('inbox-day-confirm-2026-11-29');
    expect(confirmBtn).toHaveTextContent('Xác nhận 3 khoản ổn');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/confirm-batch',
      );
      expect(batchCalls).toHaveLength(1);
      expect(batchCalls[0]?.body).toEqual({ ids: ['c-1', 'c-2', 'c-3'] });
    });
  });

  it('chunks 16 selected items into two confirm-batch requests (15 + 1)', async () => {
    const items = Array.from({ length: 16 }, (_, idx) =>
      makeCaptureItem(`c-${idx + 1}`, { merchant: `Shop ${idx + 1}` }),
    );

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items, fineCount: 16 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/confirm-batch': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { ids: string[] };
        return Response.json({
          results: body.ids.map((id) => ({ id, ok: true })),
        });
      },
    });

    renderInboxVi();

    const selectToggle = await screen.findByTestId('inbox-select-toggle');
    fireEvent.click(selectToggle);

    const selectAll = await screen.findByTestId('inbox-select-all');
    fireEvent.click(selectAll);

    const confirmSelected = screen.getByTestId('inbox-select-confirm');
    fireEvent.click(confirmSelected);

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/confirm-batch',
      );
      expect(batchCalls).toHaveLength(2);
      expect((batchCalls[0]?.body as { ids: string[] }).ids).toHaveLength(15);
      expect((batchCalls[1]?.body as { ids: string[] }).ids).toHaveLength(1);
    });
  });

  it('dismisses an item into the dismissed section and restores it back', async () => {
    const item = makeCaptureItem('c-1', { merchant: 'GrabFood' });
    let isDismissed = false;

    const api = mockApi({
      'GET /api/me/personal/inbox': () => {
        const payload: InboxResponse = isDismissed
          ? {
              days: [],
              dismissed: [{ ...item, status: 'dismissed' }],
              notPayment: [],
              oldestWaitingDays: 0,
            }
          : {
              days: [{ date: '2026-11-29', items: [item], fineCount: 1 }],
              dismissed: [],
              notPayment: [],
              oldestWaitingDays: 0,
            };
        return Response.json(payload);
      },
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/c-1/dismiss': () => {
        isDismissed = true;
        return Response.json({ ok: true });
      },
      'POST /api/me/personal/inbox/c-1/restore': () => {
        isDismissed = false;
        return Response.json({ ok: true });
      },
    });

    renderInboxVi();

    const dismissBtn = await screen.findByTestId('inbox-row-dismiss-c-1');
    fireEvent.click(dismissBtn);

    const notPaymentChoice = await screen.findByTestId('inbox-dismiss-not-payment');
    fireEvent.click(notPaymentChoice);

    await waitFor(() => {
      const dismissCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/c-1/dismiss',
      );
      expect(dismissCalls).toHaveLength(1);
      expect(dismissCalls[0]?.body).toEqual({ reason: 'not_payment' });
    });

    const dismissedToggle = await screen.findByTestId('inbox-dismissed-toggle');
    fireEvent.click(dismissedToggle);

    const restoreBtn = await screen.findByTestId('inbox-restore-c-1');
    fireEvent.click(restoreBtn);

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/c-1/restore',
        ),
      ).toBe(true);
    });

    expect(await screen.findByTestId('inbox-row-c-1')).toBeInTheDocument();
  });

  it('opens DuplicateSheet on flag click and posts resolve with same: true on "Cùng một khoản"', async () => {
    const flagged = makeCaptureItem('c-dup', {
      merchant: 'Highlands Coffee',
      looksFine: false,
      flags: [{ kind: 'transaction', id: 'tx-1' }],
    });

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [flagged], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/c-dup/resolve': { ok: true },
    });

    renderInboxVi();

    const flagBtn = await screen.findByTestId('inbox-flag-c-dup');
    fireEvent.click(flagBtn);

    const sheet = await screen.findByTestId('inbox-duplicate-sheet');
    const sameBtn = within(sheet).getByTestId('duplicate-same');
    expect(sameBtn).toHaveTextContent('Cùng một khoản');
    fireEvent.click(sameBtn);

    await waitFor(() => {
      const resolveCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/c-dup/resolve',
      );
      expect(resolveCalls).toHaveLength(1);
      expect(resolveCalls[0]?.body).toEqual({
        matchKind: 'transaction',
        matchId: 'tx-1',
        same: true,
      });
    });
  });
});
