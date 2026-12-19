import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type {
  PlannedItemView,
  RecurringRuleView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';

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

const meOff = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: false,
};

const meOn = { ...meOff, personalArea: true };

const ledger = { tripId: 't-led', ownerPid: 'p-me' };
const peopleSummary = { people: [], incomplete: false };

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

const freshCaptureItem: PlannedItemView = {
  id: 'cap-1',
  kind: 'capture',
  ruleId: null,
  dueOn: '2026-11-29',
  draft: null,
  status: 'waiting',
  meta: null,
  createdOn: '2026-11-28',
};

const oldCaptureItem: PlannedItemView = {
  id: 'cap-old',
  kind: 'capture',
  ruleId: null,
  dueOn: '2026-11-24',
  draft: null,
  status: 'waiting',
  meta: null,
  createdOn: '2026-11-24',
};

const recurringItem: PlannedItemView = {
  id: 'p-1',
  kind: 'recurring_occurrence',
  ruleId: 'r-1',
  dueOn: '2026-11-29',
  draft: {
    type: 'expense',
    walletId: 'w-bank',
    categoryId: 'cat-1',
    amount: 250_000,
    tags: [],
    note: null,
  },
  status: 'waiting',
  meta: null,
  createdOn: '2026-11-29',
};

function stubAppApis(opts: {
  me?: typeof meOn;
  planned?: PlannedItemView[];
  rules?: RecurringRuleView[];
}) {
  mockApi({
    'GET /api/me': opts.me ?? meOn,
    'GET /api/me/personal/wallets': { wallets: [bankWallet] },
    'GET /api/me/personal/summary': { totalVnd: 48_250_000, cashVnd: 48_250_000, approximate: false },
    'GET /api/me/personal/reports': { month: '2026-11', spent: 0, income: 0, approximate: false, categories: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { today: '2026-11-29', rows: [] },
    'GET /api/me/personal/categories': { categories: [], recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/list': { rows: [], groupRows: [] },
    'GET /api/me/personal/recurring/rules': { rules: opts.rules ?? [] },
    'GET /api/me/personal/planned': { items: opts.planned ?? [] },
    'GET /api/me/personal/inbox': {
      days: [],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    },
    'GET /api/me/ledger': ledger,
    'GET /api/me/people/summary': peopleSummary,
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/trips': { trips: [] },
  });
}

function renderAppVi(route: string) {
  const utils = renderAt(<App />, { route, path: '*' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('Inbox home row and route gating', () => {
  it('keeps the recurring row on /recurring and adds an inbox row with a quiet pill under 3 days (PM-6)', async () => {
    stubAppApis({ planned: [freshCaptureItem] });
    renderAppVi('/trips');

    const row = await screen.findByTestId('book-recurring-row');
    expect(row).toHaveAttribute('href', '/recurring');

    const inbox = await screen.findByTestId('book-inbox-row');
    expect(inbox).toHaveAttribute('href', '/inbox');
    const pill = within(inbox).getByTestId('book-inbox-count');
    expect(pill).toHaveTextContent('1 chờ');
    expect(pill).toHaveClass('fsl-pill--neutral');
  });

  it('uses warning pill style when any waiting item is older than 3 days', async () => {
    stubAppApis({ planned: [oldCaptureItem] });
    renderAppVi('/trips');

    const inbox = await screen.findByTestId('book-inbox-row');
    const pill = await within(inbox).findByTestId('book-inbox-count');
    expect(pill).toHaveClass('fsl-pill--warning');
  });

  it('keeps the home row href as /recurring when no capture item waits', async () => {
    stubAppApis({ planned: [recurringItem] });
    renderAppVi('/trips');

    const row = await screen.findByTestId('book-recurring-row');
    expect(row).toHaveAttribute('href', '/recurring');
    // The waiting pill moved to the one review row.
    expect(within(row).queryByTestId('book-recurring-count')).not.toBeInTheDocument();
    expect(await screen.findByTestId('book-inbox-count')).toHaveTextContent('1 chờ');
  });

  it('leaves waiting captures to the home review row, not the Recurring page (B5)', async () => {
    stubAppApis({ planned: [freshCaptureItem] });
    renderAppVi('/recurring');

    await screen.findByTestId('recurring-rules');
    expect(screen.queryByTestId('recurring-waiting')).not.toBeInTheDocument();
    expect(screen.queryByTestId('recurring-open-inbox')).not.toBeInTheDocument();
  });

  it('redirects away from /inbox and shows nothing new when personalArea is switched off', async () => {
    stubAppApis({ me: meOff, planned: [freshCaptureItem] });
    renderAppVi('/inbox');

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/trips');
    });
    expect(screen.queryByTestId('inbox-screen')).not.toBeInTheDocument();
  });
});
