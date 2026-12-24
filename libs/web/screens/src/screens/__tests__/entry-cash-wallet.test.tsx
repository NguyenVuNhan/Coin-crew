import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { AssetView, CategoriesResponse, EntryView, HoldingView, TripView, WalletDetailView } from '@cc/core';
import type { ReservationsResponse } from '@cc/core-loans';
import { formatMoney } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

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

const meResp = {
  user: { id: 'u-1', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
};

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
  balance: 3_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 3_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 3_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

const archivedEverydayWallet: WalletDetailView = {
  id: 'w-old-bank',
  name: 'VPBank cũ',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'everyday',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: null,
  sortOrder: 2,
  archived: true,
  entryCount: 1,
};

const usdEverydayWallet: WalletDetailView = {
  id: 'w-usd-day',
  name: 'USD Cash',
  currency: 'USD',
  balance: 50_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 50_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 12_500_000,
  icon: null,
  sortOrder: 3,
  archived: false,
  entryCount: 0,
};

const fmarketWallet: WalletDetailView = {
  id: 'w-fm',
  name: 'Fmarket',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: false,
  kind: 'investment',
  startAmount: 5_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: null,
  sortOrder: 4,
  archived: false,
  entryCount: 0,
};

const goldWallet: WalletDetailView = {
  id: 'w-gold',
  name: 'Vàng',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'investment',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: null,
  sortOrder: 5,
  archived: false,
  entryCount: 0,
};

const usdInvWallet: WalletDetailView = {
  id: 'w-usd-inv',
  name: 'IBKR',
  currency: 'USD',
  balance: 100_000,
  isDefault: false,
  kind: 'investment',
  startAmount: 100_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 25_000_000,
  icon: null,
  sortOrder: 6,
  archived: false,
  entryCount: 0,
};

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Tiết kiệm',
  currency: 'VND',
  balance: 20_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 20_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 20_000_000,
  icon: null,
  sortOrder: 7,
  archived: false,
  entryCount: 0,
};

const goldAsset: AssetView = {
  id: 'asset-gold',
  name: 'Vàng nhẫn',
  unit: 'chỉ',
  groupName: 'Vàng',
  decimals: 2,
  hidden: false,
  sortOrder: 0,
  entryCount: 1,
};

const goldHolding: HoldingView = {
  walletId: 'w-fm',
  assetId: 'asset-gold',
  quantity: 500, // 5 chỉ
  cost: 50_000_000,
  costVnd: 50_000_000,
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

function emptyReservations(wallets: WalletDetailView[]): ReservationsResponse {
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
  };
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
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/recurring/:id" element={<div data-testid="rule-route">Rule</div>} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

async function pickGoldAsset(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByTestId('entry-asset-row'));
  await user.click(await screen.findByTestId('asset-option-asset-gold'));
}

async function replaceAmount(
  user: ReturnType<typeof userEvent.setup>,
  digits: string,
) {
  await screen.findByTestId('amount-display', {}, { timeout: 5000 });
  if (!screen.queryByTestId('amount-keypad')) {
    await user.click(screen.getByTestId('amount-display'));
  }
  await screen.findByTestId('amount-keypad', {}, { timeout: 5000 });
  const backspace = screen.getByTestId('key-back');
  for (let i = 0; i < 12; i += 1) {
    await user.click(backspace);
  }
  for (const ch of digits) {
    const testId = ch === ',' ? 'key-comma' : `key-${ch}`;
    await user.click(screen.getByTestId(testId));
  }
  await user.click(screen.getByTestId('key-done'));
}

describe('EntryPage — Trả từ & Tiền về on trades', () => {
  it('follows amount on Mua: own cash when enough, switches to everyday wallet with reason when short', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, momoWallet, fmarketWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '2000000');

    const row = await screen.findByTestId('entry-cash-wallet-row');
    expect(row).toHaveTextContent('Trả từ');
    expect(row).toHaveTextContent('Tiền trong ví Fmarket');
    expect(screen.queryByTestId('entry-cash-wallet-reason')).not.toBeInTheDocument();

    // Raise amount above 5,000,000 -> moves to default everyday wallet (Techcombank) and shows reason
    await replaceAmount(user, '6000000');

    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank');
    const reason = screen.getByTestId('entry-cash-wallet-reason');
    expect(reason).toHaveTextContent(
      `Fmarket chỉ còn ${formatMoney(5_000_000, 'VND')}, nên trả từ Techcombank`,
    );
  });

  it('picking a payer by hand stops it following the amount, and changing main wallet starts over', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, momoWallet, fmarketWallet, goldWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '2000000');

    // Pick MoMo manually
    await user.click(await screen.findByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-momo'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('MoMo');
    expect(screen.queryByTestId('entry-cash-wallet-reason')).not.toBeInTheDocument();

    // Change amount -> still stays on MoMo
    await replaceAmount(user, '1000000');
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('MoMo');

    // Change main wallet to Vàng (balance 0) -> resets and auto-picks Techcombank
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-gold'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank');
  });

  it('sends cashWalletId and requestId; retries with same requestId on network error and new one when amount changes', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, fmarketWallet];
    let postCount = 0;
    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/transactions': () => {
        postCount += 1;
        if (postCount <= 2) {
          throw new TypeError('Failed to fetch');
        }
        return Response.json({
          entries: [
            {
              id: 'tx-1',
              type: 'buy',
              walletId: 'w-fm',
              amount: 3_000_000,
              currency: 'VND',
              categoryId: null,
              assetId: 'asset-gold',
              quantity: 100,
              cashWalletId: null,
              date: '2026-12-23',
              time: '10:00',
              note: null,
              tags: [],
              excludeFromReports: false,
              transferId: null,
              counterpartWalletId: null,
              createdAt: '2026-12-23T10:00:00Z',
            },
          ],
        });
      },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '2000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    // Attempt 1 (network error)
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    });
    const body1 = calls.filter((c) => c.method === 'POST')[0]!.body as Record<string, unknown>;
    expect(body1.cashWalletId).toBeNull();
    expect(typeof body1.requestId).toBe('string');
    expect((body1.requestId as string).length).toBeGreaterThan(0);

    // Attempt 2 (retry unchanged -> same requestId)
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2);
    });
    const body2 = calls.filter((c) => c.method === 'POST')[1]!.body as Record<string, unknown>;
    expect(body2.requestId).toBe(body1.requestId);

    // Change amount -> new requestId and succeeds
    await replaceAmount(user, '3000000');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(3);
    });
    const body3 = calls.filter((c) => c.method === 'POST')[2]!.body as Record<string, unknown>;
    expect(body3.amount).toBe(3_000_000);
    expect(body3.requestId).not.toBe(body1.requestId);
  });

  it('on Bán the row is Tiền về, starts on own cash and does not follow the amount', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, goldWallet];
    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': {
        holdings: [{ ...goldHolding, walletId: 'w-gold' }],
      },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/transactions': {
        entries: [
          {
            id: 'tx-sell-1',
            type: 'sell',
            walletId: 'w-gold',
            amount: 15_000_000,
            currency: 'VND',
            categoryId: null,
            assetId: 'asset-gold',
            quantity: 100,
            cashWalletId: 'w-bank',
            date: '2026-12-23',
            time: '10:00',
            note: null,
            tags: [],
            excludeFromReports: false,
            transferId: null,
            counterpartWalletId: null,
            createdAt: '2026-12-23T10:00:00Z',
          },
        ],
      },
    });

    renderEntryPage('/entries/new?type=income&wallet=w-gold');
    await finishAmount(user, '15000000');

    const row = await screen.findByTestId('entry-cash-wallet-row');
    expect(row).toHaveTextContent('Tiền về');
    expect(row).toHaveTextContent('Tiền trong ví Vàng');
    expect(screen.queryByTestId('entry-cash-wallet-reason')).not.toBeInTheDocument();

    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    // Pick Techcombank
    await user.click(row);
    await user.click(await screen.findByTestId('cash-wallet-option-w-bank'));
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Techcombank');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    });
    expect(calls.filter((c) => c.method === 'POST')[0]!.body).toMatchObject({
      type: 'sell',
      walletId: 'w-gold',
      cashWalletId: 'w-bank',
    });
  });

  it('picker offers only active same-currency everyday wallets plus own cash', async () => {
    const user = userEvent.setup();
    const wallets = [
      bankWallet,
      momoWallet,
      archivedEverydayWallet,
      usdEverydayWallet,
      savingWallet,
      fmarketWallet,
      usdInvWallet,
    ];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '2000000');

    await user.click(await screen.findByTestId('entry-cash-wallet-row'));
    expect(await screen.findByTestId('cash-wallet-option-own')).toBeInTheDocument();
    expect(screen.getByTestId('cash-wallet-option-w-bank')).toBeInTheDocument();
    expect(screen.getByTestId('cash-wallet-option-w-momo')).toBeInTheDocument();
    expect(screen.queryByTestId('cash-wallet-option-w-old-bank')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cash-wallet-option-w-usd-day')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cash-wallet-option-w-sav')).not.toBeInTheDocument();
  });

  it('hides the row for a USD investment wallet with no USD everyday wallet', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, usdInvWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-usd-inv');
    await finishAmount(user, '100');

    expect(await screen.findByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-cash-wallet-row')).not.toBeInTheDocument();
  });

  it('hides the row when a repeat is chosen and omits cashWalletId from the rule body', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, fmarketWallet];
    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/recurring': {
        rule: { id: 'rule-1', active: true, askMe: true },
      },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm&repeat=1');
    await finishAmount(user, '10000000');

    expect(await screen.findByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-cash-wallet-row')).not.toBeInTheDocument();

    await pickGoldAsset(user);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST' && c.path.includes('/recurring'))).toHaveLength(1);
    });
    const rulePost = calls.find((c) => c.method === 'POST' && c.path.includes('/recurring'))!.body as {
      draft: Record<string, unknown>;
    };
    expect(rulePost.draft).not.toHaveProperty('cashWalletId');
  });

  it('shows shortfall without blocking when unreserved, and disables save with blocked copy when reserved', async () => {
    const user = userEvent.setup();
    const lowBank: WalletDetailView = { ...bankWallet, balance: 10_000_000 };
    const wallets = [lowBank, momoWallet, goldWallet];
    const reservations: ReservationsResponse = {
      reservations: [
        {
          id: 'res-1',
          userId: 'u-1',
          name: 'Quỹ khẩn cấp',
          revision: 1,
          archivedAt: null,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      wallets: [
        {
          walletId: 'w-bank',
          liquidMinor: 10_000_000,
          availableMinor: 1_000_000,
          reservedMinor: 9_000_000,
          lockedMinor: 0,
        },
        {
          walletId: 'w-momo',
          liquidMinor: 3_000_000,
          availableMinor: 3_000_000,
          reservedMinor: 0,
          lockedMinor: 0,
        },
        {
          walletId: 'w-gold',
          liquidMinor: 0,
          availableMinor: 0,
          reservedMinor: 0,
          lockedMinor: 0,
        },
      ],
      lots: [],
    };

    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': reservations,
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-gold');
    await finishAmount(user, '5000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    // Techcombank has 9M reserved, 1M available -> blocked and Save disabled
    expect(
      await screen.findByText('Khoản này sẽ dùng tới tiền đã dành riêng trong Techcombank'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    // Switch to MoMo (3M balance, 0 reserved) -> shortfall shown, Save enabled
    await user.click(screen.getByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-w-momo'));

    expect(screen.queryByText(/dành riêng/)).not.toBeInTheDocument();
    expect(screen.getByTestId('entry-cash-wallet-shortfall')).toBeInTheDocument();
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
  });

  it('shows blocked copy when the server returns 409 for reserved money and never blocks when reservations fail', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, goldWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': () =>
        Response.json({ error: { code: 'SERVER_ERROR', message: 'fail' } }, { status: 500 }),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/transactions': () =>
        Response.json(
          { error: { code: 'RESERVATION_CONFLICT', message: 'Reserved cash' } },
          { status: 409 },
        ),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-gold');
    await finishAmount(user, '15000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    // Reservations failed to load -> falls back to balance, never blocks saving
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
    await user.click(screen.getByTestId('entry-save-btn'));

    expect(
      await screen.findByText('Khoản này sẽ dùng tới tiền đã dành riêng trong Techcombank'),
    ).toBeInTheDocument();
  });

  it('editing a direct buy starts on its saved payer, never moves by itself, and keeps an archived payer untouched', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, archivedEverydayWallet, fmarketWallet];
    const savedBuy: EntryView = {
      id: 'tx-edit-1',
      type: 'buy',
      walletId: 'w-fm',
      amount: 2_000_000,
      currency: 'VND',
      categoryId: null,
      assetId: 'asset-gold',
      quantity: 100,
      cashWalletId: 'w-old-bank',
      date: '2026-12-20',
      time: '09:00',
      note: null,
      tags: [],
      excludeFromReports: false,
      transferId: null,
      counterpartWalletId: null,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-12-20T09:00:00Z',
    };

    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/me/personal/transactions': {
        rows: [{ kind: 'entry', entry: savedBuy }],
      },
      'GET /api/trips/t-led': directTripView(),
      'PATCH /api/me/personal/transactions/tx-edit-1': {
        entries: [{ ...savedBuy, amount: 4_000_000 }],
      },
    });

    renderEntryPage('/entries/tx-edit-1/edit?month=2026-12');

    const row = await screen.findByTestId('entry-cash-wallet-row');
    expect(row).toHaveTextContent('VPBank cũ');
    expect(screen.queryByTestId('entry-cash-wallet-reason')).not.toBeInTheDocument();

    // Change amount -> still stays on VPBank cũ
    await replaceAmount(user, '4000000');
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('VPBank cũ');

    // Save without touching the cash wallet row -> PATCH does not lose the archived payer
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    });
    const patchBody = calls.filter((c) => c.method === 'PATCH')[0]!.body as Record<string, unknown>;
    expect(
      patchBody.cashWalletId === undefined || patchBody.cashWalletId === 'w-old-bank',
    ).toBe(true);
  });

  it('shows the buy save button label and summary with unit price', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, goldWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-gold');
    await finishAmount(user, '15000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    const amountStr = formatMoney(15_000_000, 'VND');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent(`Mua · ${amountStr}`);

    const summary = screen.getByTestId('entry-trade-summary');
    expect(summary).toHaveTextContent(`Techcombank −${amountStr} → ví Vàng thêm 1 chỉ`);
    expect(summary).toHaveTextContent(`${amountStr} / chỉ`);
  });

  it('small-amount dialog retry sends a new requestId for the updated amount', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, fmarketWallet];
    let attempt = 0;
    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/transactions': () => {
        attempt += 1;
        if (attempt === 1) {
          throw new TypeError('Failed to fetch');
        }
        return Response.json({
          entries: [
            {
              id: 'tx-small-1',
              type: 'buy',
              walletId: 'w-fm',
              amount: 500_000,
              currency: 'VND',
              categoryId: null,
              assetId: 'asset-gold',
              quantity: 100,
              cashWalletId: null,
              date: '2026-12-23',
              time: '10:00',
              note: null,
              tags: [],
              excludeFromReports: false,
              transferId: null,
              counterpartWalletId: null,
              createdAt: '2026-12-23T10:00:00Z',
            },
          ],
        });
      },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '500');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');

    // First save triggers small-amount dialog -> choose exact 500 (fails with network error)
    await user.click(screen.getByTestId('entry-save-btn'));
    await user.click(await screen.findByTestId('small-amount-keep'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    });
    const body1 = calls.filter((c) => c.method === 'POST')[0]!.body as Record<string, unknown>;
    expect(body1.amount).toBe(500);

    // Save again -> small-amount dialog -> multiply ×1.000 (500,000) -> new requestId
    await user.click(screen.getByTestId('entry-save-btn'));
    await user.click(await screen.findByTestId('small-amount-multiply'));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2);
    });
    const body2 = calls.filter((c) => c.method === 'POST')[1]!.body as Record<string, unknown>;
    expect(body2.amount).toBe(500_000);
    expect(body2.requestId).not.toBe(body1.requestId);
  });

  it('keeps the payer and requestId after a lost reply, even when refreshed balances no longer cover it', async () => {
    const user = userEvent.setup();
    const spent: WalletDetailView = { ...fmarketWallet, balance: 1_000_000 };
    let sent = false;
    const { calls } = mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [bankWallet, fmarketWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': () =>
        Response.json(emptyReservations([bankWallet, sent ? spent : fmarketWallet])),
      'GET /api/trips/t-led': directTripView(),
      'POST /api/me/personal/transactions': () => {
        sent = true;
        throw new TypeError('Failed to fetch');
      },
    });
    const posts = () => calls.filter((c) => c.method === 'POST');

    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '4000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts()).toHaveLength(1));

    // Coming back to the tab refreshes the balances.
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(
      () => expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('còn 1.000.000'),
      { timeout: 10000 },
    );
    expect(screen.getByTestId('entry-cash-wallet-row')).toHaveTextContent('Tiền trong ví Fmarket');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
  });

  it('a buy from own cash names the wallet once in the summary', async () => {
    const user = userEvent.setup();
    const wallets = [bankWallet, fmarketWallet];
    mockApi({
      'GET /api/me': meResp,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [goldAsset] },
      'GET /api/me/personal/holdings': { holdings: [goldHolding] },
      'GET /api/me/personal/reservations': emptyReservations(wallets),
      'GET /api/trips/t-led': directTripView(),
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-fm');
    await finishAmount(user, '2000000');
    await pickGoldAsset(user);
    await user.type(screen.getByTestId('entry-quantity'), '1');
    expect(screen.getByTestId('entry-trade-summary')).toHaveTextContent(
      `Ví Fmarket: −${formatMoney(2_000_000, 'VND')}, thêm 1 chỉ`,
    );
  });
});
