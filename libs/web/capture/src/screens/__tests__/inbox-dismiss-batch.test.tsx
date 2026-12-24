import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type {
  CategoryView,
  InboxFlagView,
  InboxImportGroup,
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
  name: 'Thẻ VCB',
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

function makeDupItem(id: string, flagId: string): InboxItemView {
  const flags: InboxFlagView[] = [{ kind: 'transaction', id: flagId }];
  return {
    id,
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-11-19',
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-19',
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 120_000,
        currency: 'VND',
        walletId: 'w-vcb',
        toWalletId: null,
        categoryId: 'cat-food',
        merchant: `Merchant ${id}`,
        occurredAt: '2026-11-19T01:13:00.000Z',
        note: null,
        tags: ['import'],
      },
      meta: {
        source: 'sheet',
        templateId: null,
        trusted: true,
        explicitFields: true,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: null,
        clue: null,
        needsAmount: false,
        importId: 'imp-1',
      },
      hasRaw: false,
      flags,
      looksFine: false,
    },
  };
}

function renderInboxVi(route = '/inbox') {
  const utils = renderAt(<InboxScreen />, { route, path: '/inbox' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('InboxScreen — batch skip import duplicates', () => {
  it('sends a single POST /api/me/personal/inbox/dismiss-batch request and invalidates inbox once', async () => {
    const dup1 = makeDupItem('imp1-dup-1', 'tx-1');
    const dup2 = makeDupItem('imp1-dup-2', 'tx-2');
    const dup3 = makeDupItem('imp1-dup-3', 'tx-3');

    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'sheet',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 3,
      fineCount: 0,
      duplicateCount: 3,
      tags: ['import'],
    };

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-19', items: [dup1, dup2, dup3], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
      imports: [importGroup],
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/dismiss-batch': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { ids: string[]; reason?: string };
        return Response.json({ dismissed: body.ids, failed: [] });
      },
    });

    renderInboxVi();

    const skipBtn = await screen.findByTestId('inbox-import-skip-dupes');
    const initialInboxGets = api.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/me/personal/inbox',
    ).length;

    fireEvent.click(skipBtn);

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/dismiss-batch',
      );
      expect(batchCalls).toHaveLength(1);
      expect(batchCalls[0]?.body).toEqual({
        ids: ['imp1-dup-1', 'imp1-dup-2', 'imp1-dup-3'],
        reason: 'duplicate',
      });
    });

    const singleDismissCalls = api.calls.filter(
      (c) => c.method === 'POST' && c.path.endsWith('/dismiss'),
    );
    expect(singleDismissCalls).toHaveLength(0);

    await waitFor(() => {
      const inboxGets = api.calls.filter(
        (c) => c.method === 'GET' && c.path === '/api/me/personal/inbox',
      ).length;
      expect(inboxGets).toBe(initialInboxGets + 1);
    });
  });

  it('shows InlineError when some duplicate ids fail in dismiss-batch', async () => {
    const dup1 = makeDupItem('imp1-dup-1', 'tx-1');
    const dup2 = makeDupItem('imp1-dup-2', 'tx-2');

    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'sheet',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 2,
      fineCount: 0,
      duplicateCount: 2,
      tags: ['import'],
    };

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-19', items: [dup1, dup2], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
      imports: [importGroup],
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/dismiss-batch': () =>
        Response.json({ dismissed: ['imp1-dup-1'], failed: ['imp1-dup-2'] }),
    });

    renderInboxVi();

    const skipBtn = await screen.findByTestId('inbox-import-skip-dupes');
    fireEvent.click(skipBtn);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('1');
  });
});
