import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import type { AllocPlanView, SuggestRequest } from '@cc/core-allocation';
import type { CategoryView, PlannedItemView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function renderVi(route: string) {
  const res = renderAt(<App />, { route });
  act(() => {
    setLang('vi');
  });
  return res;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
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
    balance: 50_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 50_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 50_000_000,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  {
    id: 'k-sav',
    parentId: null,
    type: 'expense',
    name: 'Tiết kiệm',
    icon: 'piggy-bank',
    hidden: false,
    sortOrder: 0,
  },
];

const plan: AllocPlanView = {
  id: 'p-1',
  name: 'Lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: 'w-bank' },
  fixed: [],
  kinds: [{ targetType: 'category', targetId: 'k-sav', targetBps: 10000, services: [] }],
  loans: [],
};

describe('AllocSuggestScreen paydayDate', () => {
  it('passes planned item dueOn as paydayDate when basis is payday', async () => {
    let capturedSuggest: SuggestRequest | null = null;
    const plannedItem: PlannedItemView = {
      id: 'pi-suggest-1',
      kind: 'alloc_suggestion',
      ruleId: null,
      dueOn: '2027-01-05',
      createdOn: '2027-01-05',
      status: 'waiting',
      draft: {
        type: 'income',
        walletId: 'w-bank',
        amount: 40_000_000,
        tags: [],
        note: 'Phân bổ lương',
      },
      meta: { planId: 'p-1', amount: 40_000_000, sourceWalletId: 'w-bank' },
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [plan] }),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
      'GET /api/me/personal/planned': () => Response.json({ items: [plannedItem] }),
      'POST /api/me/personal/allocation/suggest': (init?: RequestInit) => {
        capturedSuggest = init?.body ? (JSON.parse(String(init.body)) as SuggestRequest) : null;
        return Response.json({
          plan,
          billsWindowEnd: '2027-02-05',
          lines: [],
          transfers: [],
          advice: [],
          shortfall: 0,
          unassigned: 0,
          loanSummary: null,
        });
      },
    });

    renderVi('/allocation/suggest?itemId=pi-suggest-1');

    await waitFor(() => expect(capturedSuggest).not.toBeNull());
    expect(capturedSuggest!.basis).toBe('payday');
    expect(capturedSuggest!.paydayDate).toBe('2027-01-05');
  });
});
