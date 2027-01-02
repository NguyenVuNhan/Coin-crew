// "Edit more" from a bank check: confirming goes back to the check. Without that it goes to the inbox, as before.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  InboxItemView,
  InboxResponse,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function mockPointerMatchMedia(isMouse: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: isMouse && query === '(hover: hover) and (pointer: fine)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi', false);
  mockPointerMatchMedia(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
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
};

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const moveCat: CategoryView = {
  id: 'cat-move',
  type: 'expense',
  name: 'Di chuyển',
  icon: 'bus',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, moveCat],
  recentIds: ['cat-food', 'cat-move'],
};

function directTripView(): TripView {
  return {
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'direct',
    },
    me: {
      kind: 'member',
      participantId: 'led-o',
      participantPending: false,
      isOrganiser: true,
    },
    people: [{ id: 'led-o', name: 'An', status: 'active', isMember: true, bank: 'none' }],
    balances: { 'led-o': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function makeCaptureItem(
  overrides: Partial<NonNullable<InboxItemView['capture']>> & { id?: string; dueOn?: string } = {},
): InboxItemView {
  const id = overrides.id ?? 'cap-1';
  const dueOn = overrides.dueOn ?? '2026-11-29';
  return {
    id,
    kind: 'capture',
    ruleId: null,
    dueOn,
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: dueOn,
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 85_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'GRAB*FOOD 8821 HCM',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
        ...overrides.draft,
      },
      meta: {
        source: 'VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_915_000,
        merchantKey: 'GRAB FOOD',
        clue: { total: 5, categoryId: 'cat-food', byBucket: false },
        needsAmount: false,
        ...overrides.meta,
      },
      hasRaw: overrides.hasRaw ?? true,
      flags: overrides.flags ?? [],
      looksFine: overrides.looksFine ?? true,
    },
  };
}

function makeInbox(items: InboxItemView[]): InboxResponse {
  return {
    days: items.length > 0 ? [{ date: items[0]!.dueOn, items, fineCount: 1 }] : [],
    dismissed: [],
    notPayment: [],
    oldestWaitingDays: 0,
  };
}

function baseMocks(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { rows: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/planned': { items: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    ...extra,
  };
}

function Check({ state }: { state: unknown }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/entries/new?planned=cap-1', { state })}>Edit more</button>;
}

async function openFromCheck(state: unknown) {
  mockApi(
    baseMocks({
      'GET /api/me/personal/inbox': makeInbox([makeCaptureItem()]),
      'POST /api/me/personal/planned/cap-1/confirm': { ok: true, transactionId: 'tx-1' },
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/import/pictures/check-1']}>
          <NavHistoryProvider>
            <Routes>
              <Route path="/import/pictures/:id" element={<Check state={state} />} />
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/inbox" element={<div data-testid="inbox-route">Inbox</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Edit more' }));
  await waitFor(() => expect(screen.getByTestId('amount-input')).toHaveValue('85.000'));
  await userEvent.click(screen.getByTestId('entry-save-btn'));
}

describe('EntryPage opened from a bank check', () => {
  it('goes back to the check after confirming', async () => {
    await openFromCheck({ fromCheck: true });
    expect(await screen.findByRole('button', { name: 'Edit more' })).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-route')).toBeNull();
  });

  it('goes to the inbox without that state, as from the inbox', async () => {
    await openFromCheck(null);
    expect(await screen.findByTestId('inbox-route')).toBeInTheDocument();
  });
});
