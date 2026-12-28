import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import type { PersonalSummary, TermDepositView, TripView, WalletDetailView } from '@cc/core';
import { mockApi, renderAt } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { WalletForm } from '../../components/WalletForm';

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

function makeWallet(overrides: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'w-normal',
    name: 'Cash',
    currency: 'VND',
    balance: 1_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 1_000_000,
    startDate: '2026-11-01',
    startCostVnd: null,
    vndValue: 1_000_000,
    icon: 'bg-avatar-5',
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    excludeFromReports: false,
    ...overrides,
  };
}

function makeDeposit(overrides: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'dep-1',
    walletId: 'w-save-excl',
    amount: 50_000_000,
    rateBps: 520,
    startDate: '2026-06-11',
    endDate: '2026-12-31',
    note: null,
    status: 'active',
    interest: 1_296_438,
    returnAmount: 51_296_438,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...overrides,
  };
}

function summaryFor(wallets: WalletDetailView[]): PersonalSummary {
  const counted = wallets.filter((w) => !w.archived && !w.excludeFromReports);
  let totalVnd = 0;
  let approximate = false;
  const unratedWalletIds: string[] = [];
  const byCurrency = new Map<WalletDetailView['currency'], number>();
  for (const w of counted) {
    byCurrency.set(w.currency, (byCurrency.get(w.currency) ?? 0) + w.balance);
    if (w.currency !== 'VND' && w.balance !== 0) approximate = true;
    if (w.vndValue === null) unratedWalletIds.push(w.id);
    else totalVnd += w.vndValue;
  }
  return {
    totalVnd,
    approximate,
    perCurrency: Array.from(byCurrency.entries()).map(([currency, balance]) => ({
      currency,
      balance,
    })),
    unratedWalletIds,
    month: '2026-11',
    spent: [],
    income: [],
  };
}

function baseRoutes(
  getWallets: () => WalletDetailView[],
  extra: Parameters<typeof mockApi>[0] = {},
) {
  return mockApi({
    'GET /api/me': meOn,
    'GET /api/me/ledger': ledger,
    'GET /api/me/people/summary': { people: [], incomplete: false },
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/trips/t-led/version': { version: 1 },
    'GET /api/me/personal/wallets': () => Response.json({ wallets: getWallets() }),
    'GET /api/me/personal/summary': () => Response.json(summaryFor(getWallets())),
    'GET /api/me/personal/transactions': { rows: [], totals: [] },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/deposits': { deposits: [] },
    ...extra,
  });
}

describe('Excluded wallets in web totals', () => {
  it('WalletsScreen fallback leaves excluded wallet out of total and per-currency while keeping it visible in the list', async () => {
    const normal = makeWallet({ id: 'w-normal', name: 'Main Cash', balance: 1_000_000, vndValue: 1_000_000 });
    const excludedUsd = makeWallet({
      id: 'w-excl-usd',
      name: 'Hidden USD',
      currency: 'USD',
      balance: 10_000,
      startAmount: 10_000,
      startCostVnd: 2_500_000,
      vndValue: 2_500_000,
      isDefault: false,
      sortOrder: 1,
      excludeFromReports: true,
    });

    // Return 500 for summary so client fallback calculations run directly.
    baseRoutes(() => [normal, excludedUsd], {
      'GET /api/me/personal/summary': () => new Response(null, { status: 500 }),
    });

    renderAt(<App />, { route: '/wallets' });

    const totalCard = await screen.findByTestId('wallets-total');
    expect(totalCard).toHaveTextContent('1.000.000₫');
    const perCurr = screen.getByTestId('wallets-per-currency');
    expect(perCurr).toHaveTextContent('1.000.000₫');
    expect(perCurr).not.toHaveTextContent('100,00 $');

    // Both wallets remain visible in the list with their own balances.
    expect(screen.getByTestId('wallet-row-w-normal')).toHaveTextContent('1.000.000₫');
    expect(screen.getByTestId('wallet-row-w-excl-usd')).toHaveTextContent('100,00 $');
  });

  it('SpendingBook leaves excluded wallet out of fallback total, pie chart, unrated warning, and term deposits locked line', async () => {
    const normal = makeWallet({ id: 'w-normal', name: 'Main Cash', balance: 1_000_000, vndValue: 1_000_000 });
    const excludedSaving = makeWallet({
      id: 'w-save-excl',
      name: 'Private Saving',
      kind: 'saving',
      balance: 4_000_000,
      startAmount: 4_000_000,
      vndValue: 4_000_000,
      isDefault: false,
      sortOrder: 1,
      excludeFromReports: true,
    });
    const excludedUnrated = makeWallet({
      id: 'w-unrated-excl',
      name: 'Private USDT',
      currency: 'USDT',
      kind: 'investment',
      balance: 50_000,
      startAmount: 50_000,
      vndValue: null,
      isDefault: false,
      sortOrder: 2,
      excludeFromReports: true,
    });

    baseRoutes(() => [normal, excludedSaving, excludedUnrated], {
      'GET /api/me/personal/summary': () => new Response(null, { status: 500 }),
      'GET /api/me/personal/deposits': {
        deposits: [makeDeposit({ id: 'dep-excl', walletId: 'w-save-excl', amount: 50_000_000 })],
      },
    });

    renderAt(<App />, { route: '/trips' });

    const total = await screen.findByTestId('book-total');
    expect(total).toHaveTextContent('1.000.000₫');
    expect(total).not.toHaveTextContent('5.000.000₫');
    expect(total).not.toHaveTextContent('Private USDT');
    expect(within(total).queryByTestId('book-locked-line')).not.toBeInTheDocument();

    const pie = within(total).getByTestId('wallet-pie');
    expect(pie).toHaveTextContent('Main Cash');
    expect(pie).not.toHaveTextContent('Private Saving');
  });

  it('keeps an excluded saving wallet page working with its own balance and term deposits, and toggling inclusion back on updates totals', async () => {
    const user = userEvent.setup();
    let wallets: WalletDetailView[] = [
      makeWallet({ id: 'w-normal', name: 'Main Cash', balance: 1_000_000, vndValue: 1_000_000, sortOrder: 0 }),
      makeWallet({
        id: 'w-save-excl',
        name: 'Private Saving',
        kind: 'saving',
        balance: 3_000_000,
        startAmount: 3_000_000,
        vndValue: 3_000_000,
        isDefault: false,
        sortOrder: 1,
        excludeFromReports: true,
      }),
    ];
    const deposits = [makeDeposit({ id: 'dep-1', walletId: 'w-save-excl', amount: 50_000_000 })];

    baseRoutes(() => wallets, {
      'GET /api/me/personal/deposits': { deposits },
      'PATCH /api/me/personal/wallets/w-save-excl': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Partial<WalletDetailView>;
        wallets = wallets.map((w) =>
          w.id === 'w-save-excl' ? { ...w, excludeFromReports: Boolean(body.excludeFromReports) } : w,
        );
        return Response.json({ wallet: wallets.find((w) => w.id === 'w-save-excl') });
      },
    });

    // On /wallets: total is only 1.000.000₫ while Private Saving stays visible with 3.000.000₫.
    renderAt(<App />, { route: '/wallets' });
    const walletsTotal = await screen.findByTestId('wallets-total');
    await waitFor(() => expect(walletsTotal).toHaveTextContent('1.000.000₫'));
    expect(screen.getByTestId('wallet-row-w-save-excl')).toHaveTextContent('3.000.000₫');

    // Open the excluded wallet's own page: its balance and locked deposit still display.
    await user.click(screen.getByTestId('wallet-row-w-save-excl'));
    expect(await screen.findByTestId('wallet-summary')).toHaveTextContent('3.000.000₫');
    await waitFor(() =>
      expect(screen.getByTestId('wallet-locked-line')).toHaveTextContent('50.000.000₫'),
    );

    // Edit wallet -> switch inclusion back on (excludeFromReports: false).
    await user.click(screen.getByTestId('wallet-menu-btn'));
    await user.click(await screen.findByRole('button', { name: 'Edit wallet' }));
    const includeSwitch = await screen.findByTestId('wallet-form-exclude-reports');
    expect(includeSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(includeSwitch);
    expect(includeSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByTestId('wallet-form-submit'));

    // Return to /wallets: total now includes both wallets (4.000.000₫).
    await waitFor(() => expect(screen.queryByTestId('wallet-form')).not.toBeInTheDocument());
    await user.click(screen.getByRole('link', { name: /back/i }));
    await waitFor(() =>
      expect(screen.getByTestId('wallets-total')).toHaveTextContent('4.000.000₫'),
    );
  });

  it('toggling exclusion off includes the saving wallet in SpendingBook total, pie, and locked term deposits', async () => {
    const wallets: WalletDetailView[] = [
      makeWallet({ id: 'w-normal', name: 'Main Cash', balance: 1_000_000, vndValue: 1_000_000, sortOrder: 0 }),
      makeWallet({
        id: 'w-save-excl',
        name: 'Private Saving',
        kind: 'saving',
        balance: 3_000_000,
        startAmount: 3_000_000,
        vndValue: 3_000_000,
        isDefault: false,
        sortOrder: 1,
        excludeFromReports: false,
      }),
    ];
    baseRoutes(() => wallets, {
      'GET /api/me/personal/deposits': {
        deposits: [makeDeposit({ id: 'dep-1', walletId: 'w-save-excl', amount: 50_000_000 })],
      },
    });

    renderAt(<App />, { route: '/trips' });

    const total = await screen.findByTestId('book-total');
    await waitFor(() => expect(total).toHaveTextContent('4.000.000₫'));
    await waitFor(() =>
      expect(within(total).getByTestId('book-locked-line')).toHaveTextContent(
        '+ 50.000.000₫ in term deposits',
      ),
    );
    const pie = within(total).getByTestId('wallet-pie');
    expect(pie).toHaveTextContent('Main Cash');
    expect(pie).toHaveTextContent('Private Saving');
  });

  it('WalletForm shows updated switch label and balance-exclusion hint in both en and vi', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));

    const first = renderAt(<WalletForm open onClose={() => {}} />);
    expect(screen.getByText('Include in total, overview and reports')).toBeInTheDocument();
    expect(
      screen.getByText(
        'When off, its balance is left out of the total and its transactions are left out of reports.',
      ),
    ).toBeInTheDocument();
    first.unmount();

    renderAt(<WalletForm open onClose={() => {}} />);
    act(() => {
      setLang('vi');
    });
    expect(screen.getByText('Tính vào tổng tiền, tổng quan và báo cáo')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Khi tắt, số dư không tính vào tổng tiền và giao dịch không tính vào báo cáo.',
      ),
    ).toBeInTheDocument();
  });
});
