import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, TripView, WalletDetailView } from '@cc/core';
import type { ReservationsResponse } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { closeKeypad, finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 10, 0, 0));
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 42_500_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 42_500_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 42_500_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const momoWallet: WalletDetailView = {
  id: 'w-momo',
  name: 'MoMo',
  currency: 'VND',
  balance: 30_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 30_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 30_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

const emptySavingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Tiết kiệm',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'saving',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: null,
  sortOrder: 2,
  archived: false,
  entryCount: 0,
};

const categoriesResp: CategoriesResponse = {
  categories: [
    {
      id: 'cat-food',
      type: 'expense',
      name: 'Ăn uống',
      icon: 'utensils',
      parentId: null,
      sortOrder: 0,
      hidden: false,
      systemKey: 'food',
    },
  ],
  recentIds: ['cat-food'],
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
    me: { kind: 'member', participantId: 'led-o', participantPending: false, isOrganiser: true },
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

function reservationsFor(
  wallets: WalletDetailView[],
  overrides: Partial<ReservationsResponse> = {},
): ReservationsResponse {
  return {
    reservations: [],
    wallets: wallets
      .filter((w) => w.currency === 'VND')
      .map((w) => ({
        walletId: w.id,
        liquidMinor: w.balance,
        availableMinor: w.balance,
        reservedMinor: 0,
        lockedMinor: 0,
      })),
    lots: [],
    ...overrides,
  };
}

function setupApi(
  wallets: WalletDetailView[],
  extra: Record<string, unknown> = {},
) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-12-11' } },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/reservations': reservationsFor(wallets),
    'GET /api/me/personal/loans': { loans: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    ...extra,
  } as Parameters<typeof mockApi>[0]);
}

function renderEntryPage(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/trips', route]} initialIndex={1}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function depositPosts(calls: { method: string; path: string; body?: unknown }[]) {
  return calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'));
}

describe('EntryPage — deposit Trả từ', () => {
  it('empty savings wallet starts on everyday wallet, shows summary and save label, and posts cashWalletId', async () => {
    const user = userEvent.setup();
    const { calls } = setupApi([bankWallet, emptySavingWallet], {
      'POST /api/me/personal/deposits': { deposit: { id: 'd-1' } },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await waitFor(() =>
      expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank'),
    );
    expect(screen.getByTestId('entry-cash-wallet-reason')).toHaveTextContent('Tiết kiệm');

    // Close keypad without typing an amount: save button keeps deposit.save.
    await closeKeypad(user);
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Lưu khoản tiết kiệm');

    // Reopen amount and type 20,000,000.
    await finishAmount(user, '20000000');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Gửi tiết kiệm · 20.000.000₫');

    await user.type(screen.getByTestId('deposit-rate'), '5,5');
    await user.click(screen.getByTestId('deposit-term-6'));

    const summary = screen.getByTestId('entry-deposit-summary');
    expect(summary).toHaveTextContent('Techcombank −20.000.000₫ → ví Tiết kiệm');
    expect(summary).toHaveTextContent('6 tháng · lãi ước tính +548.493₫');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      walletId: 'w-sav',
      cashWalletId: 'w-bank',
      amount: 20_000_000,
      rateBps: 550,
      startDate: '2026-12-11',
      endDate: '2027-06-11',
    });
    expect(body).not.toHaveProperty('fundingLots');
    expect(body).not.toHaveProperty('renewalFunding');
    expect(await screen.findByTestId('trips-route')).toBeInTheDocument();
  });

  function setupReservedSavings() {
    const savWithReserved: WalletDetailView = { ...emptySavingWallet, balance: 12_000_000 };
    return setupApi([bankWallet, savWithReserved], {
      'GET /api/me/personal/reservations': {
        reservations: [
          {
            id: 'res-1',
            userId: 'owner',
            name: 'Mua nhà',
            revision: 1,
            archivedAt: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
        wallets: [
          {
            walletId: 'w-bank',
            liquidMinor: 42_500_000,
            availableMinor: 42_500_000,
            reservedMinor: 0,
            lockedMinor: 0,
          },
          {
            walletId: 'w-sav',
            liquidMinor: 12_000_000,
            availableMinor: 2_000_000,
            reservedMinor: 10_000_000,
            lockedMinor: 0,
          },
        ],
        lots: [
          {
            id: 'lot-1',
            amount: 10_000_000,
            originDate: '2026-11-01',
            kind: 'principal',
            location: { walletId: 'w-sav', purposeId: 'res-1', depositId: null, detachedDepositHoldingId: null },
          },
        ],
      },
      'GET /api/me/personal/loans': { loans: [{
        id: 'loan', name: 'Mua nhà', archivedAt: null, state: { principalLeft: 120_000_000, interestAccrued: 0 },
      }] },
      'GET /api/me/personal/loans/loan/readiness': {
        outstandingPrincipal: 120_000_000, monthlyTarget: 0, freshContributions: 0, holdingsByWallet: [], obligations: [],
      },
      'POST /api/me/personal/deposits': { deposit: { id: 'd-2' } },
    });
  }

  it('2,000,000 free plus 10,000,000 reserved starts on own cash and omits cashWalletId on save', async () => {
    const user = userEvent.setup();
    const { calls } = setupReservedSavings();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav&reservation=res-1');
    await finishAmount(user, '10000000');

    await waitFor(() =>
      expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Tiết kiệm'),
    );
    expect(screen.queryByTestId('entry-cash-wallet-reason')).toBeNull();

    expect(await screen.findByTestId('reservation-picker')).toHaveTextContent('Mua nhà');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-3'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('cashWalletId');
  });

  it('selecting a loan only allows free cash from the saving wallet', async () => {
    const user = userEvent.setup();
    const { calls } = setupReservedSavings();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '10000000');
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Tiết kiệm');
    expect(screen.queryByTestId('entry-cash-wallet-reason')).toBeNull();
    await user.click(await screen.findByTestId('deposit-loan-row'));
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('Mua nhà');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-3'));
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
    expect(depositPosts(calls)).toHaveLength(0);

    await user.click(screen.getByTestId('amount-display'));
    for (let i = 0; i < 8; i++) await user.click(screen.getByTestId('key-back'));
    await finishAmount(user, '2000000');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body;
    expect(body).toMatchObject({ amount: 2_000_000, loanId: 'loan' });
    expect(body).not.toHaveProperty('cashWalletId');
  });

  it('?reservation=<id> link starts on own cash, does not follow amount, and still allows picking another payer', async () => {
    const user = userEvent.setup();
    setupApi([bankWallet, emptySavingWallet], {
      'GET /api/me/personal/reservations': reservationsFor([bankWallet, emptySavingWallet], {
        reservations: [
          {
            id: 'res-1',
            userId: 'owner',
            name: 'Mua nhà',
            revision: 1,
            archivedAt: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      }),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav&reservation=res-1');
    await finishAmount(user, '20000000');

    await waitFor(() =>
      expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Tiết kiệm'),
    );
    expect(screen.queryByTestId('entry-cash-wallet-reason')).toBeNull();

    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-bank'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank');
  });

  it('hides lot editor and renewal funding with an everyday payer while keeping purpose picker and sending reservationId', async () => {
    const user = userEvent.setup();
    const savWithLots: WalletDetailView = { ...emptySavingWallet, balance: 20_000_000 };
    const { calls } = setupApi([bankWallet, savWithLots], {
      'GET /api/me/personal/reservations': {
        reservations: [
          {
            id: 'res-1',
            userId: 'owner',
            name: 'Mua nhà',
            revision: 1,
            archivedAt: null,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
        wallets: [
          {
            walletId: 'w-bank',
            liquidMinor: 42_500_000,
            availableMinor: 42_500_000,
            reservedMinor: 0,
            lockedMinor: 0,
          },
          {
            walletId: 'w-sav',
            liquidMinor: 20_000_000,
            availableMinor: 5_000_000,
            reservedMinor: 15_000_000,
            lockedMinor: 0,
          },
        ],
        lots: [
          {
            id: 'lot-1',
            amount: 15_000_000,
            originDate: '2026-11-01',
            kind: 'principal',
            location: { walletId: 'w-sav', purposeId: 'res-1', depositId: null, detachedDepositHoldingId: null },
          },
        ],
      },
      'POST /api/me/personal/deposits': { deposit: { id: 'd-3' } },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav&reservation=res-1');
    await finishAmount(user, '20000000');

    // Starts on own cash because ?reservation=res-1; renewal funding block is visible.
    expect(await screen.findByText('Nguồn tiền gửi')).toBeInTheDocument();

    // Switch to everyday payer Techcombank: renewal funding and lot editor hide, purpose picker stays.
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-bank'));

    expect(screen.queryByText('Nguồn tiền gửi')).toBeNull();
    expect(screen.getByTestId('reservation-picker')).toBeInTheDocument();

    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-6'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      walletId: 'w-sav',
      cashWalletId: 'w-bank',
      reservationId: 'res-1',
      amount: 20_000_000,
    });
    expect(body).not.toHaveProperty('fundingLots');
    expect(body).not.toHaveProperty('renewalFunding');
  });

  it('blocks when amount exceeds everyday payer available cash (even when ended) with one message only', async () => {
    const user = userEvent.setup();
    const { calls } = setupApi([bankWallet, emptySavingWallet], {
      'GET /api/me/personal/reservations': {
        reservations: [],
        wallets: [
          {
            walletId: 'w-bank',
            liquidMinor: 42_500_000,
            availableMinor: 15_000_000,
            reservedMinor: 27_500_000,
            lockedMinor: 0,
          },
          {
            walletId: 'w-sav',
            liquidMinor: 0,
            availableMinor: 0,
            reservedMinor: 0,
            lockedMinor: 0,
          },
        ],
        lots: [],
      },
      'POST /api/me/personal/deposits': { deposit: { id: 'd-4' } },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');

    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-3'));

    expect(screen.getByTestId('entry-cash-wallet-blocked')).toHaveTextContent(
      'Techcombank chỉ còn 15.000.000₫.',
    );
    expect(screen.queryByTestId('deposit-disabled-reason')).toBeNull();
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    // Even an already-ended deposit is still blocked when paid from an everyday wallet.
    fireEvent.change(screen.getByTestId('deposit-start-date-input'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-06-01' } });
    expect(screen.getByTestId('entry-cash-wallet-blocked')).toHaveTextContent(
      'Techcombank chỉ còn 15.000.000₫.',
    );
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
    expect(depositPosts(calls)).toHaveLength(0);
  });

  it('shows deposit.payerOnlyHave on server 422 depositExceedsBalance and drops it when payer changes', async () => {
    const user = userEvent.setup();
    setupApi([bankWallet, momoWallet, emptySavingWallet], {
      'POST /api/me/personal/deposits': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION',
              message: 'Deposit exceeds wallet balance',
              reason: 'depositExceedsBalance',
            },
          },
          { status: 422 },
        ),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-3'));
    await user.click(screen.getByTestId('entry-save-btn'));

    expect(await screen.findByTestId('deposit-balance-error')).toHaveTextContent(
      'Techcombank chỉ còn 42.500.000₫.',
    );

    // Switching payer clears the server error.
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-momo'));
    expect(screen.queryByTestId('deposit-balance-error')).toBeNull();
  });

  it('keeps Save usable and does not open funding review on 409 with an everyday payer', async () => {
    const user = userEvent.setup();
    setupApi([bankWallet, emptySavingWallet], {
      'POST /api/me/personal/deposits': () =>
        Response.json(
          { error: { code: 'CONFLICT', message: 'Reservations changed' } },
          { status: 409 },
        ),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-3'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.queryByText('Xem lại nguồn tiền mới')).toBeNull();
    expect(screen.getByTestId('entry-save-btn')).not.toBeDisabled();
  });

  it('hides Trả từ when there is no other active everyday VND wallet', async () => {
    const user = userEvent.setup();
    const archivedEveryday: WalletDetailView = { ...bankWallet, archived: true };
    setupApi([archivedEveryday, emptySavingWallet]);

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '10000000');

    expect(screen.queryByTestId('entry-cash-wallet-row')).toBeNull();
  });

  it('keeps the payer after a lost reply, so refreshed balances cannot turn a retry into a second deposit', async () => {
    const user = userEvent.setup();
    const saving = { ...emptySavingWallet, balance: 30_000_000 };
    const spent = { ...saving, balance: 10_000_000 };
    let sent = false;
    const { calls } = setupApi([bankWallet, saving], {
      'GET /api/me/personal/reservations': () =>
        Response.json(reservationsFor([bankWallet, sent ? spent : saving])),
      'POST /api/me/personal/deposits': () => {
        sent = true;
        throw new TypeError('Failed to fetch');
      },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');
    expect(await screen.findByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Tiết kiệm');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await user.click(screen.getByTestId('deposit-term-6'));
    await user.click(screen.getByTestId('entry-save-btn'));
    // The command retries once by itself before it gives up.
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(2), { timeout: 10000 });
    await waitFor(() => expect(screen.getByTestId('entry-save-btn')).toBeEnabled());

    // Coming back to the tab refreshes the balances.
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(
      () => expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('còn 10.000.000'),
      { timeout: 10000 },
    );
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Tiết kiệm');
    expect(depositPosts(calls).every((c) => !('cashWalletId' in (c.body as object)))).toBe(true);
  });
});
