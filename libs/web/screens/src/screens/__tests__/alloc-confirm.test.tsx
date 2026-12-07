import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  AllocPlanView,
  CategoryView,
  PlannedItemView,
  SuggestResponse,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '../../components/UndoSnackbarHost';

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
    id: 'w-house',
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 100_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 100_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 100_000_000,
    icon: 'house',
    sortOrder: 1,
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
    sortOrder: 2,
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
    sortOrder: 3,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'k-sav', parentId: null, type: 'expense', name: 'Quỹ khẩn cấp', icon: 'piggy-bank', hidden: false, sortOrder: 0 },
  { id: 'k-inv', parentId: null, type: 'expense', name: 'Chứng chỉ quỹ', icon: 'trending-up', hidden: false, sortOrder: 1 },
];

const homeLoan = {
  id: 'loan-home',
  name: 'Vay mua nhà',
};

const threeTransfers: PlannedItemView[] = [
  {
    id: 'pi-tr-1',
    kind: 'alloc_transfer',
    ruleId: null,
    dueOn: '2027-01-05',
    draft: {
      type: 'transfer',
      walletId: 'w-salary',
      toWalletId: 'w-house',
      amount: 35_000_000,
      tags: [],
      note: 'Quỹ nhà',
      excludeFromReports: true,
    },
    status: 'waiting',
    meta: {
      planId: 'p-monthly',
      suggestionItemId: 'sug-jan',
      sourceWalletId: 'w-salary',
      parts: [
        { kindId: null, amount: 3_067_000, lineId: 'loan-int:loan-home', reason: 'loan_interest' },
        { kindId: null, amount: 31_933_000, lineId: 'loan-prin:loan-home', reason: 'loan_principal' },
      ],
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
      note: 'Quỹ khẩn cấp',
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
    'GET /api/me/personal/loans': { loans: [homeLoan] },
    'GET /api/me/personal/recurring/rules': { rules: [] },
    'GET /api/me/personal/planned': { items: threeTransfers },
    'GET /api/me/personal/summary': { totalVnd: 185_000_000, cashVnd: 185_000_000, approximate: false },
    'GET /api/me/personal/reports': { month: '2027-01', spent: 0, income: 0, approximate: false, categories: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { today: '2027-01-05', rows: [] },
    'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
    'GET /api/me/personal/list': { rows: [], groupRows: [] },
    ...extra,
  };
}

describe('AllocConfirmScreen', () => {
  it('renders summary bullets and rows, and unchecking one then submitting confirms 2 and skips 1 sequentially', async () => {
    const user = userEvent.setup();
    const callOrder: string[] = [];

    mockApi(
      baseHandlers({
        'POST /api/me/personal/planned/pi-tr-1/confirm': () => {
          callOrder.push('confirm:pi-tr-1');
          return Response.json({ ok: true, transactionId: 'tx-1' });
        },
        'POST /api/me/personal/planned/pi-tr-2/confirm': () => {
          callOrder.push('confirm:pi-tr-2');
          return Response.json({ ok: true, transactionId: 'tx-2' });
        },
        'POST /api/me/personal/planned/pi-tr-3/skip': () => {
          callOrder.push('skip:pi-tr-3');
          return Response.json({ ok: true });
        },
      }),
    );

    renderVi('/allocation/confirm/sug-jan');

    const summary = await screen.findByTestId('alloc-confirm-summary');
    expect(summary).toHaveTextContent('Vay mua nhà');
    expect(summary).toHaveTextContent('3.067.000₫');
    expect(summary).toHaveTextContent('31.933.000₫');
    expect(summary).toHaveTextContent('5.000.000₫');

    const submitBtn = screen.getByTestId('alloc-confirm-submit');
    expect(submitBtn).toHaveTextContent('Xác nhận 3 chuyển khoản · 40.000.000₫');

    // Uncheck the third transfer (2,000,000)
    const check3 = screen.getByTestId('alloc-confirm-check-pi-tr-3');
    await user.click(check3);

    expect(submitBtn).toHaveTextContent('Xác nhận 2 chuyển khoản · 38.000.000₫');

    await user.click(submitBtn);

    await waitFor(() => {
      expect(callOrder).toEqual(['confirm:pi-tr-1', 'confirm:pi-tr-2', 'skip:pi-tr-3']);
    });

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/recurring');
    });
  });

  it('stops on a failing confirm, shows InlineError, and refetches so done items vanish', async () => {
    const user = userEvent.setup();
    let remaining: PlannedItemView[] = [...threeTransfers];
    const skipSpy = vi.fn(() => Response.json({ ok: true }));

    mockApi(
      baseHandlers({
        'GET /api/me/personal/planned': () => Response.json({ items: remaining }),
        'POST /api/me/personal/planned/pi-tr-1/confirm': () => {
          remaining = remaining.filter((i) => i.id !== 'pi-tr-1');
          return Response.json({ ok: true, transactionId: 'tx-1' });
        },
        'POST /api/me/personal/planned/pi-tr-2/confirm': () =>
          Response.json({ error: { code: 'SERVER_ERROR', message: 'Không thể ghi giao dịch' } }, { status: 500 }),
        'POST /api/me/personal/planned/pi-tr-3/skip': skipSpy,
      }),
    );

    renderVi('/allocation/confirm/sug-jan');

    await screen.findByTestId('alloc-confirm-row-pi-tr-1');
    // Uncheck item 3 so it would be skipped if run didn't stop
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-3'));
    await user.click(screen.getByTestId('alloc-confirm-submit'));

    // Error is shown and skip for item 3 is never called
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(skipSpy).not.toHaveBeenCalled();

    // Done item 1 vanishes after refetch; remaining items stay
    await waitFor(() => {
      expect(screen.queryByTestId('alloc-confirm-row-pi-tr-1')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('alloc-confirm-row-pi-tr-2')).toBeInTheDocument();
  });

  it('navigates to /entries/new?planned=<id> when tapping a transfer row', async () => {
    const user = userEvent.setup();
    mockApi(baseHandlers());

    renderVi('/allocation/confirm/sug-jan');

    const row = await screen.findByTestId('alloc-confirm-row-pi-tr-2');
    const rowButton = within(row).getByTestId('tx-row-pi-tr-2');
    await user.click(rowButton);

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/entries/new?planned=pi-tr-2');
    });
  });

  it('shows EmptyState when group is not found or empty', async () => {
    mockApi(baseHandlers({ 'GET /api/me/personal/planned': { items: [] } }));

    renderVi('/allocation/confirm/sug-jan');

    expect(await screen.findByText('Đã xác nhận hết')).toBeInTheDocument();
  });

  it('shows one group row on RecurringScreen for 3 transfers and counts the group as 1 on home pill', async () => {
    mockApi(baseHandlers());

    renderVi('/recurring');

    const groupRow = await screen.findByTestId('alloc-confirm-group');
    expect(groupRow).toHaveAttribute('href', '/allocation/confirm/sug-jan');
    expect(groupRow).toHaveTextContent('Phân bổ 5/1');
    expect(groupRow).toHaveTextContent('3 chuyển khoản · 40.000.000₫');
    expect(screen.getByText('Chờ xác nhận · 1')).toBeInTheDocument();
  });

  it('counts a 3-transfer group as 1 on the home waiting pill', async () => {
    mockApi(baseHandlers());

    renderVi('/trips');

    const pill = await screen.findByTestId('book-recurring-count');
    expect(pill).toHaveTextContent('1 chờ');
  });

  it('navigates to /allocation/confirm/<key> after accepting a suggestion when items are returned', async () => {
    const user = userEvent.setup();
    const plan: AllocPlanView = {
      id: 'p-monthly',
      name: 'Lương tháng',
      isCurrent: true,
      sortOrder: 0,
      leanPreset: 'normal',
      roundStep: 10_000,
      priorityCapPct: 50,
      trigger: { ruleId: null, categoryId: null, walletId: 'w-salary' },
      fixed: [],
      kinds: [{ targetType: 'category', targetId: 'k-sav', targetBps: 10000, services: [{ walletId: 'w-sav', bps: 10000 }] }],
      loans: [],
    };
    const suggestion: SuggestResponse = {
      total: 3_000_000,
      plan,
      billsWindowEnd: '2027-01-31',
      lines: [
        { key: 'split:k-sav:w-sav', section: 'split', kindId: 'category:k-sav', walletId: 'w-sav', amount: 3_000_000, reason: 'on_target', locked: false },
      ],
      transfers: [
        { walletId: 'w-sav', amount: 3_000_000, parts: [{ kindId: 'category:k-sav', amount: 3_000_000 }] },
      ],
      advice: [],
    };

    mockApi(
      baseHandlers({
        'GET /api/me/personal/allocation/plans': { plans: [plan] },
        'POST /api/me/personal/allocation/suggest': suggestion,
        'POST /api/me/personal/allocation/accept': () =>
          Response.json({ items: threeTransfers, created: threeTransfers.length }),
      }),
    );

    renderVi('/allocation/suggest?amount=3000000');

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/allocation/confirm/sug-jan');
    });
  });

  it('unchecking all turns submit into secondary "Bỏ qua N chuyển khoản" and skips every item', async () => {
    const user = userEvent.setup();
    const skipped: string[] = [];
    const confirmSpy = vi.fn(() => Response.json({ ok: true, transactionId: 'tx-x' }));

    mockApi(
      baseHandlers({
        'POST /api/me/personal/planned/pi-tr-1/confirm': confirmSpy,
        'POST /api/me/personal/planned/pi-tr-2/confirm': confirmSpy,
        'POST /api/me/personal/planned/pi-tr-3/confirm': confirmSpy,
        'POST /api/me/personal/planned/pi-tr-1/skip': () => {
          skipped.push('pi-tr-1');
          return Response.json({ ok: true });
        },
        'POST /api/me/personal/planned/pi-tr-2/skip': () => {
          skipped.push('pi-tr-2');
          return Response.json({ ok: true });
        },
        'POST /api/me/personal/planned/pi-tr-3/skip': () => {
          skipped.push('pi-tr-3');
          return Response.json({ ok: true });
        },
      }),
    );

    renderVi('/allocation/confirm/sug-jan');

    await screen.findByTestId('alloc-confirm-row-pi-tr-1');
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-1'));
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-2'));
    await user.click(screen.getByTestId('alloc-confirm-check-pi-tr-3'));

    const submitBtn = screen.getByTestId('alloc-confirm-submit');
    expect(submitBtn).toBeEnabled();
    expect(submitBtn).toHaveClass('fsl-button--secondary');
    expect(submitBtn).toHaveTextContent('Bỏ qua 3 chuyển khoản');

    await user.click(submitBtn);

    await waitFor(() => {
      expect(skipped).toEqual(['pi-tr-1', 'pi-tr-2', 'pi-tr-3']);
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/recurring');
    });
  });

  it('uses generic "Khoản vay" fallback when a loan id is missing from useLoans', async () => {
    mockApi(baseHandlers({ 'GET /api/me/personal/loans': { loans: [] } }));

    renderVi('/allocation/confirm/sug-jan');

    const summary = await screen.findByTestId('alloc-confirm-summary');
    expect(summary).toHaveTextContent('Khoản vay');
    expect(summary).not.toHaveTextContent('loan-home');
    expect(summary).not.toHaveTextContent('unknown');
  });

  it('names each confirm row by purpose, shows route meta and "tính vào Đã để dành" on interest rows', async () => {
    const coverAndSingleParts: PlannedItemView[] = [
      threeTransfers[0]!,
      {
        id: 'pi-int-only',
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn: '2027-01-05',
        draft: {
          type: 'transfer',
          walletId: 'w-salary',
          toWalletId: 'w-house',
          amount: 5_000_000,
          tags: [],
          note: null,
          excludeFromReports: true,
        },
        status: 'waiting',
        meta: {
          planId: 'p-monthly',
          suggestionItemId: 'sug-jan',
          sourceWalletId: 'w-salary',
          parts: [{ kindId: null, amount: 5_000_000, lineId: 'loan-int:loan-home', reason: 'loan_interest' }],
        },
        createdOn: '2027-01-05',
      },
      {
        id: 'pi-prin-only',
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn: '2027-01-05',
        draft: {
          type: 'transfer',
          walletId: 'w-salary',
          toWalletId: 'w-house',
          amount: 10_000_000,
          tags: [],
          note: null,
          excludeFromReports: true,
        },
        status: 'waiting',
        meta: {
          planId: 'p-monthly',
          suggestionItemId: 'sug-jan',
          sourceWalletId: 'w-salary',
          parts: [{ kindId: null, amount: 10_000_000, lineId: 'loan-prin:loan-home', reason: 'loan_principal' }],
        },
        createdOn: '2027-01-05',
      },
      {
        id: 'pi-cover',
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn: '2027-01-05',
        draft: {
          type: 'transfer',
          walletId: 'w-salary',
          toWalletId: 'w-house',
          amount: 2_000_000,
          tags: [],
          note: null,
          excludeFromReports: true,
        },
        status: 'waiting',
        meta: {
          planId: 'p-monthly',
          suggestionItemId: 'sug-jan',
          sourceWalletId: 'w-salary',
          parts: [{ kindId: null, amount: 2_000_000, lineId: 'loan-cover:w-house', reason: 'loan_cover' }],
        },
        createdOn: '2027-01-05',
      },
      threeTransfers[1]!,
    ];

    mockApi(baseHandlers({ 'GET /api/me/personal/planned': { items: coverAndSingleParts } }));

    renderVi('/allocation/confirm/sug-jan');

    const bothRow = await screen.findByTestId('alloc-confirm-row-pi-tr-1');
    expect(bothRow).toHaveTextContent('Lãi + gốc · Vay mua nhà');
    expect(bothRow).toHaveTextContent('Lương → Quỹ nhà');
    expect(bothRow).toHaveTextContent('tính vào Đã để dành');
    expect(within(bothRow).getByTestId('alloc-confirm-check-pi-tr-1')).toHaveAttribute(
      'aria-label',
      'Lãi + gốc · Vay mua nhà',
    );

    const intRow = screen.getByTestId('alloc-confirm-row-pi-int-only');
    expect(intRow).toHaveTextContent('Lãi · Vay mua nhà');
    expect(intRow).toHaveTextContent('tính vào Đã để dành');

    const prinRow = screen.getByTestId('alloc-confirm-row-pi-prin-only');
    expect(prinRow).toHaveTextContent('Gốc · Vay mua nhà');
    expect(prinRow).not.toHaveTextContent('tính vào Đã để dành');

    const coverRow = screen.getByTestId('alloc-confirm-row-pi-cover');
    expect(coverRow).toHaveTextContent('Bổ sung quỹ · Quỹ nhà');
    expect(coverRow).not.toHaveTextContent('tính vào Đã để dành');

    const assetRow = screen.getByTestId('alloc-confirm-row-pi-tr-2');
    expect(assetRow).toHaveTextContent('Quỹ khẩn cấp');
    expect(assetRow).toHaveTextContent('Lương → Tiết kiệm');
    expect(assetRow).not.toHaveTextContent('tính vào Đã để dành');
  });
});
