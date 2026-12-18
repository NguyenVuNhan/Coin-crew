import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlannedItemView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { PersonalSettingsMenu } from '../../components/PersonalSettingsMenu';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-28',
  };
});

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

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Ví ngân hàng',
  currency: 'VND',
  balance: 48_250_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 48_250_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 48_250_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 10,
  excludeFromReports: false,
};

const waitingCaptures: PlannedItemView[] = [
  {
    id: 'cap-1',
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-11-28',
    draft: {
      type: 'expense',
      walletId: 'w-bank',
      categoryId: undefined,
      amount: 55_000,
      tags: [],
      note: 'Highlands',
    },
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-28',
  },
  {
    id: 'cap-2',
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-11-27',
    draft: {
      type: 'expense',
      walletId: 'w-bank',
      categoryId: undefined,
      amount: 120_000,
      tags: [],
      note: 'Grab',
    },
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-27',
  },
];

function stubHomeApis(planned: PlannedItemView[]) {
  mockApi({
    'GET /api/me': meOn,
    'GET /api/me/personal/wallets': { wallets: [bankWallet] },
    'GET /api/me/personal/summary': { totalVnd: 48_250_000, cashVnd: 48_250_000, approximate: false },
    'GET /api/me/personal/reports': { month: '2026-11', spent: 0, income: 0, approximate: false, categories: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { today: '2026-11-28', rows: [] },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/list': { rows: [], groupRows: [] },
    'GET /api/me/personal/recurring/rules': { rules: [] },
    'GET /api/me/personal/planned': { items: planned },
    'GET /api/me/ledger': ledger,
    'GET /api/me/people/summary': { people: [], incomplete: false },
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/trips': { trips: [] },
  });
}

function renderHomeVi() {
  const utils = renderAt(<App />, { route: '/trips', path: '*' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('SpendingBook inbox row and recurring link', () => {
  it('keeps the Recurring row linking to /recurring and shows the inbox row with count when capture items wait', async () => {
    stubHomeApis(waitingCaptures);
    renderHomeVi();

    const recurringRow = await screen.findByTestId('book-recurring-row');
    expect(recurringRow).toHaveAttribute('href', '/recurring');

    const inboxRow = await screen.findByTestId('book-inbox-row');
    expect(inboxRow).toHaveAttribute('href', '/inbox');
    expect(inboxRow).toHaveTextContent('Chờ xem lại');
    expect(inboxRow).not.toHaveTextContent('2 khoản nhập tự động đang chờ');
    expect(inboxRow).toHaveAttribute('aria-label', 'Chờ xem lại: 2 chờ');

    const countPill = within(inboxRow).getByTestId('book-inbox-count');
    expect(countPill).toHaveTextContent('2 chờ');

    expect(within(recurringRow).queryByTestId('book-recurring-count')).not.toBeInTheDocument();
  });

  it('omits the inbox row when no capture items are waiting', async () => {
    stubHomeApis([]);
    renderHomeVi();

    const recurringRow = await screen.findByTestId('book-recurring-row');
    expect(recurringRow).toHaveAttribute('href', '/recurring');

    await waitFor(() => {
      expect(screen.queryByTestId('book-inbox-row')).not.toBeInTheDocument();
    });
  });

  it('includes /recurring in PersonalSettingsMenu with rule count', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/personal/categories': { categories: [] },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/recurring/rules': {
        rules: [
          {
            id: 'r-1',
            name: 'Rent',
            kind: 'expense',
            amount: 5_000_000,
            walletId: 'w-bank',
            categoryId: null,
            cadence: 'monthly',
            dayOfMonth: 1,
            dayOfWeek: null,
            nextDueOn: '2026-12-01',
            paused: false,
          },
          {
            id: 'r-2',
            name: 'Internet',
            kind: 'expense',
            amount: 250_000,
            walletId: 'w-bank',
            categoryId: null,
            cadence: 'monthly',
            dayOfMonth: 10,
            dayOfWeek: null,
            nextDueOn: '2026-12-10',
            paused: false,
          },
        ],
      },
    });

    renderAt(<PersonalSettingsMenu />, { route: '/trips' });
    act(() => {
      setLang('vi', false);
    });

    await user.click(screen.getByTestId('personal-settings-btn'));
    const recurringItem = await screen.findByTestId('personal-settings-recurring');
    expect(recurringItem).toHaveTextContent('Khoản định kỳ');
    expect(await screen.findByTestId('personal-settings-recurring-count')).toHaveTextContent('2');
  });
});
