import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoryView, EntryFx, EntryInput, EntryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';

function renderVi(route: string) {
  renderAt(<App />, { route });
  act(() => setLang('vi'));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const wallets: WalletDetailView[] = [
  {
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'cat-food', parentId: null, type: 'expense', name: 'Ăn uống', icon: 'utensils', hidden: false, sortOrder: 0 },
];

const fx: EntryFx = {
  currency: 'CNY',
  amount: 12_000,
  rate: 3_600,
  rateMode: 'rate',
  rateSource: 'manual',
};

const fxEntry: EntryView = {
  id: 'tx-fx-keep-1',
  walletId: 'w-bank',
  type: 'expense',
  amount: 432_000,
  currency: 'VND',
  categoryId: 'cat-food',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-11-16',
  time: '12:30',
  note: 'Bữa trưa',
  tags: ['dulich'],
  excludeFromReports: false,
  source: 'manual',
  fx,
  beforeStart: false,
  createdAt: '2026-11-16T05:30:00.000Z',
};

describe('TransactionDetail preserves fx on quick edits', () => {
  it('toggling exclude from reports sends PATCH body containing the same fx', async () => {
    let patchedBody: Extract<EntryInput, { type: 'expense' | 'income' }> | null = null;

    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/transactions': {
        rows: [{ kind: 'entry', entry: fxEntry }],
        totals: [],
      },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: ['cat-food'] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/recurring/rules': { rules: [] },
      'PATCH /api/me/personal/transactions/tx-fx-keep-1': (init: RequestInit | undefined) => {
        patchedBody = JSON.parse(String(init?.body)) as Extract<
          EntryInput,
          { type: 'expense' | 'income' }
        >;
        return Response.json({
          entries: [{ ...fxEntry, excludeFromReports: Boolean(patchedBody.excludeFromReports) }],
        });
      },
    });

    renderVi('/entries/tx-fx-keep-1');

    const toggle = await screen.findByRole('switch');
    await userEvent.click(toggle);

    await waitFor(() => expect(patchedBody).not.toBeNull());
    expect(patchedBody!.excludeFromReports).toBe(true);
    expect(patchedBody!.fx).toEqual(fx);
  });
});
