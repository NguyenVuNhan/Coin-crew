import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  CategoryView,
  PlannedItemView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function FullLocationProbe() {
  const location = useLocation();
  return <div data-testid="location-full">{`${location.pathname}${location.search}`}</div>;
}

function renderVi(route: string) {
  const res = renderAt(
    <>
      <App />
      <FullLocationProbe />
    </>,
    { route },
  );
  act(() => {
    setLang('vi', false);
  });
  return res;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi', false);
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

const ledger = { tripId: 't-led', ownerPid: 'p-me' };

function ledgerView(): TripView {
  return tripView({
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
    },
    me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
    people: [{ id: 'p-me', name: 'Me', status: 'active', isMember: true, bank: 'approved' }],
    expenses: [],
    payments: [],
  });
}

const wallets: WalletDetailView[] = [
  {
    id: 'w-salary',
    name: 'Lương',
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
    entryCount: 2,
    excludeFromReports: false,
  },
  {
    id: 'w-sav',
    name: 'Tiết kiệm',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'piggy-bank',
    sortOrder: 1,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-inv',
    name: 'Đầu tư',
    currency: 'VND',
    balance: 15_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 15_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 15_000_000,
    icon: 'trending-up',
    sortOrder: 2,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'k-sav', parentId: null, type: 'expense', name: 'Quỹ khẩn cấp', icon: 'piggy-bank', hidden: false, sortOrder: 0 },
  { id: 'k-inv', parentId: null, type: 'expense', name: 'Chứng chỉ quỹ', icon: 'trending-up', hidden: false, sortOrder: 1 },
];

const threeTransfers: PlannedItemView[] = [
  {
    id: 'pi-tr-1',
    kind: 'alloc_transfer',
    ruleId: null,
    dueOn: '2027-01-05',
    draft: {
      type: 'transfer',
      walletId: 'w-salary',
      toWalletId: 'w-sav',
      amount: 5_000_000,
      tags: [],
      note: 'Quỹ khẩn cấp',
      excludeFromReports: true,
    },
    status: 'waiting',
    meta: {
      planId: 'p-monthly',
      suggestionItemId: 'sug-jan',
      sourceWalletId: 'w-salary',
      parts: [{ kindId: 'category:k-sav', amount: 5_000_000 }],
    },
    createdOn: '2027-01-05',
  },
  {
    id: 'pi-tr-2',
    kind: 'alloc_transfer',
    ruleId: null,
    dueOn: '2027-01-05',
    draft: {
      type: 'transfer',
      walletId: 'w-salary',
      toWalletId: 'w-sav',
      amount: 3_000_000,
      tags: [],
      note: 'Tiết kiệm',
      excludeFromReports: true,
    },
    status: 'waiting',
    meta: {
      planId: 'p-monthly',
      suggestionItemId: 'sug-jan',
      sourceWalletId: 'w-salary',
      parts: [{ kindId: 'category:k-sav', amount: 3_000_000 }],
    },
    createdOn: '2027-01-05',
  },
  {
    id: 'pi-tr-3',
    kind: 'alloc_transfer',
    ruleId: null,
    dueOn: '2027-01-05',
    draft: {
      type: 'transfer',
      walletId: 'w-salary',
      toWalletId: 'w-inv',
      amount: 2_000_000,
      tags: [],
      note: 'Chứng chỉ quỹ',
      excludeFromReports: true,
    },
    status: 'waiting',
    meta: {
      planId: 'p-monthly',
      suggestionItemId: 'sug-jan',
      sourceWalletId: 'w-salary',
      parts: [{ kindId: 'category:k-inv', amount: 2_000_000 }],
    },
    createdOn: '2027-01-05',
  },
];

function baseHandlers(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meOn,
    'GET /api/me/ledger': ledger,
    'GET /api/me/people/summary': { people: [], incomplete: false },
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/trips': { trips: [] },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories, recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/loans': { loans: [] },
    'GET /api/me/personal/recurring/rules': { rules: [] },
    'GET /api/me/personal/planned': { items: threeTransfers },
    'GET /api/me/personal/summary': { totalVnd: 85_000_000, cashVnd: 85_000_000, approximate: false },
    'GET /api/me/personal/reports': { month: '2027-01', spent: 0, income: 0, approximate: false, categories: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { today: '2027-01-05', rows: [] },
    'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
    'GET /api/me/personal/list': { rows: [], groupRows: [] },
    ...extra,
  };
}

describe('AllocConfirmScreen — batch confirm/skip', () => {
  it('sends a single POST /api/me/personal/allocation/confirm-batch with confirmIds and skipIds', async () => {
    const user = userEvent.setup();
    const api = mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/confirm-batch': (init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            confirmIds: string[];
            skipIds: string[];
          };
          return Response.json({
            confirmed: body.confirmIds,
            skipped: body.skipIds,
            failed: [],
          });
        },
      }),
    );

    renderVi('/allocation/confirm/sug-jan');

    await screen.findByTestId('alloc-confirm-row-pi-tr-1');
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-3'));
    await user.click(screen.getByTestId('alloc-confirm-submit'));

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/allocation/confirm-batch',
      );
      expect(batchCalls).toHaveLength(1);
      expect(batchCalls[0]?.body).toEqual({
        confirmIds: ['pi-tr-1', 'pi-tr-2'],
        skipIds: ['pi-tr-3'],
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/recurring');
    });
  });

  it('shows InlineError with failed count on partial failure and removes completed items after refetch', async () => {
    const user = userEvent.setup();
    let remaining: PlannedItemView[] = [...threeTransfers];

    mockApi(
      baseHandlers({
        'GET /api/me/personal/planned': () => Response.json({ items: remaining }),
        'POST /api/me/personal/allocation/confirm-batch': () => {
          remaining = remaining.filter((i) => i.id === 'pi-tr-2');
          return Response.json({
            confirmed: ['pi-tr-1'],
            skipped: ['pi-tr-3'],
            failed: ['pi-tr-2'],
          });
        },
      }),
    );

    renderVi('/allocation/confirm/sug-jan');

    await screen.findByTestId('alloc-confirm-row-pi-tr-1');
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-3'));
    await user.click(screen.getByTestId('alloc-confirm-submit'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('1');
    expect(alert).toHaveTextContent('2');

    await waitFor(() => {
      expect(screen.queryByTestId('alloc-confirm-row-pi-tr-1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('alloc-confirm-row-pi-tr-3')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('alloc-confirm-row-pi-tr-2')).toBeInTheDocument();
  });
});
