import { mockMedia } from '@cc/web-shared/test/media';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes } from 'react-router';
import type { WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { writeLastWallet } from '@cc/web-data-access/personalMoney';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { addCarryState } from '@cc/web-shared/lib/addCarry';
import { ExpenseForm } from '../ExpenseForm';

let mockBookOn = true;

vi.mock('@cc/web-data-access/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-data-access/hooks')>();
  return {
    ...actual,
    usePersonalArea: () => mockBookOn,
  };
});

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };

const WALLETS: WalletDetailView[] = [
  {
    id: 'w-cash',
    name: 'Tiền mặt',
    currency: 'VND',
    balance: 1_500_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 1_500_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 1_500_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    entryCount: 3,
  },
  {
    id: 'w-vcb',
    name: 'Vietcombank',
    currency: 'VND',
    balance: 5_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 5_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 5_000_000,
    icon: null,
    sortOrder: 1,
    archived: false,
    entryCount: 5,
  },
];

function renderWithCarry(state: unknown) {
  setLang('en');
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <NavHistoryProvider>
            <Routes>
              <Route path="/t/:tripId/expenses/new" element={<ExpenseForm />} />
              <Route path="*" element={null} />
            </Routes>
          </NavHistoryProvider>
        ),
      },
    ],
    { initialEntries: [{ pathname: '/t/t-1/expenses/new', state }] },
  );
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  // The amount is a text field on a mouse pointer; touch phones get the docked keypad (group-b9-keypad).
  mockMedia({ mouse: true });
  mockBookOn = true;
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('ExpenseForm B9 wallet, Cho ai, and carried values', () => {
  it('shows the last-used wallet in the wallet chip', async () => {
    writeLastWallet('w-vcb');
    mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me/personal/wallets': { wallets: WALLETS },
    });

    renderAt(<ExpenseForm />, newRoute);

    const chip = await screen.findByTestId('group-wallet-chip');
    await waitFor(() => {
      expect(chip).toHaveTextContent('Vietcombank');
    });
  });

  it('POSTs the expense then PUTs /api/me/personal/group-links/<id> with the chosen walletId', async () => {
    writeLastWallet('w-vcb');
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me/personal/wallets': { wallets: WALLETS },
      'POST /api/trips/t-1/expenses': { expenseId: 'exp-99', rootId: 'root-99' },
      'PUT /api/me/personal/group-links/root-99': { ok: true },
    });

    renderAt(<ExpenseForm />, newRoute);

    const chip = await screen.findByTestId('group-wallet-chip');
    await waitFor(() => {
      expect(chip).toHaveTextContent('Vietcombank');
    });

    await userEvent.type(screen.getByTestId('amount-input'), '120000');
    await userEvent.type(screen.getByTestId('shared-title-input'), 'Cà phê sáng');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/root-99')).toBe(
        true,
      );
    });

    const postIdx = calls.findIndex((c) => c.method === 'POST' && c.path === '/api/trips/t-1/expenses');
    const putIdx = calls.findIndex(
      (c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/root-99',
    );
    expect(postIdx).toBeGreaterThanOrEqual(0);
    expect(putIdx).toBeGreaterThan(postIdx);
    expect(calls[putIdx]?.body).toEqual({
      intent: 'shared',
      walletId: 'w-vcb',
      tagIds: [],
      excludeFromReports: false,
    });
  });

  it('makes no PUT when "Not in a wallet" is chosen', async () => {
    writeLastWallet('w-vcb');
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me/personal/wallets': { wallets: WALLETS },
      'POST /api/trips/t-1/expenses': { expenseId: 'exp-100' },
    });

    renderAt(<ExpenseForm />, newRoute);

    const chip = await screen.findByTestId('group-wallet-chip');
    await waitFor(() => {
      expect(chip).toHaveTextContent('Vietcombank');
    });

    await userEvent.click(chip);
    const noneOption = await screen.findByTestId('group-wallet-none');
    await userEvent.click(noneOption);

    await waitFor(() => {
      expect(screen.getByTestId('group-wallet-chip')).toHaveTextContent('Not in a wallet');
    });

    await userEvent.type(screen.getByTestId('amount-input'), '80000');
    await userEvent.type(screen.getByTestId('shared-title-input'), 'Gửi xe');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/expenses')).toBe(true);
    });
    expect(calls.some((c) => c.method === 'PUT' && c.path.startsWith('/api/me/personal/group-links/'))).toBe(
      false,
    );
  });

  it('hides the wallet chip and makes no PUT when Book is off', async () => {
    mockBookOn = false;
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'POST /api/trips/t-1/expenses': { expenseId: 'exp-101' },
    });

    renderAt(<ExpenseForm />, newRoute);

    await screen.findByTestId('group-essentials');
    expect(screen.queryByTestId('group-wallet-chip')).not.toBeInTheDocument();

    await userEvent.type(screen.getByTestId('amount-input'), '100000');
    await userEvent.type(screen.getByTestId('shared-title-input'), 'Bún bò');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/expenses')).toBe(true);
    });
    expect(calls.some((c) => c.method === 'PUT' && c.path.startsWith('/api/me/personal/group-links/'))).toBe(
      false,
    );
  });

  it('keeps the Nhóm row static (not a button) for guests', async () => {
    mockApi({
      'GET /api/trips/t-1': tripView({
        me: {
          kind: 'guest',
          participantId: PIDS.A,
          participantPending: false,
          isAdmin: false,
          isOrganiser: false,
        },
      }),
    });

    renderAt(<ExpenseForm />, newRoute);

    const groupRow = await screen.findByTestId('group-cho-ai-group');
    expect(groupRow.tagName).toBe('DIV');
    expect(screen.queryByTestId('group-wallet-chip')).not.toBeInTheDocument();
  });

  it('pre-fills title and amount from carried addCarry navigation state', async () => {
    mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me/personal/wallets': { wallets: WALLETS },
    });

    renderWithCarry(
      addCarryState({
        amountText: '250000',
        currency: 'VND',
        note: 'taxi sân bay',
        date: '2026-12-18',
      }),
    );

    const titleInput = await screen.findByTestId('shared-title-input');
    expect(titleInput).toHaveValue('taxi sân bay');
    expect(screen.getByTestId('amount-input')).toHaveValue('250000');
  });
});
