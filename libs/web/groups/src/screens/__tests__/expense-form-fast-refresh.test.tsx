import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, WalletDetailsResponse, WalletDetailView } from '@cc/core';
import { apiFetch } from '@cc/web-data-access/client';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { mockMedia } from '@cc/web-shared/test/media';
import { tripView } from '@cc/web-shared/test/fixtures';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { ExpenseForm } from '../ExpenseForm';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const meWithBook: MeResponse = {
  user: {
    id: 'u-me',
    email: 'me@example.com',
    name: 'An',
    consentAt: '2026-10-01T00:00:00.000Z',
    providers: ['google'],
  },
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const cashWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Cash',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  excludeFromReports: false,
  entryCount: 0,
};

function BackgroundWatchers() {
  useQuery({ queryKey: ['trips'], queryFn: () => apiFetch('/api/trips') });
  useQuery({ queryKey: WALLETS_KEY, queryFn: () => apiFetch('/api/me/personal/wallets') });
  return null;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  hideUndo();
  localStorage.clear();
});

describe('ExpenseForm fast refresh (Decision C)', () => {
  it('with wallet link: waits for POST, PUT link, and one trip refresh; closes while secondary refreshes are still pending', async () => {
    const pendingTripsRefresh = deferred<Response>();
    const pendingWalletsRefresh = deferred<Response>();
    let tripFetches = 0;
    let tripsFetches = 0;
    let walletsFetches = 0;
    let holdSecondary = false;

    const { calls } = mockApi({
      'GET /api/me': meWithBook,
      'GET /api/trips/t-1': () => {
        tripFetches += 1;
        return Response.json(tripView());
      },
      'GET /api/trips': () => {
        tripsFetches += 1;
        if (!holdSecondary) return Response.json({ trips: [] });
        return pendingTripsRefresh.promise;
      },
      'GET /api/me/personal/wallets': () => {
        walletsFetches += 1;
        if (!holdSecondary) return Response.json({ wallets: [cashWallet] } satisfies WalletDetailsResponse);
        return pendingWalletsRefresh.promise;
      },
      'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-new', rootId: 'e-new' }, { status: 201 }),
      'PUT /api/me/personal/group-links/e-new': () =>
        Response.json({
          link: { walletId: 'w-cash', categoryId: null, tagIds: [], intent: 'shared', excludeFromReports: false },
        }),
    });

    renderAt(
      <>
        <BackgroundWatchers />
        <ExpenseForm />
        <UndoSnackbarHost />
      </>,
      { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' },
    );

    await screen.findByLabelText('What for');
    await screen.findByTestId('group-wallet-chip');
    const tripBeforeSave = tripFetches;
    const tripsBeforeSave = tripsFetches;
    const walletsBeforeSave = walletsFetches;
    holdSecondary = true;

    await userEvent.type(screen.getByLabelText('What for'), 'Lunch');
    await userEvent.type(screen.getByLabelText('Amount'), '120.000');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    // Navigates away from form while trips and wallets refreshes are still pending!
    await waitFor(() => {
      expect(screen.getByTestId('location')).not.toHaveTextContent('/expenses/new');
    });

    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/expenses')).toBe(true);
    expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/e-new')).toBe(true);
    // Trip refreshed exactly ONCE after save (NOT twice!).
    expect(tripFetches).toBe(tripBeforeSave + 1);
    // Secondary refreshes were started in the background.
    expect(tripsFetches).toBe(tripsBeforeSave + 1);
    expect(walletsFetches).toBe(walletsBeforeSave + 1);

    pendingTripsRefresh.resolve(Response.json({ trips: [] }));
    pendingWalletsRefresh.resolve(Response.json({ wallets: [cashWallet] }));
  });

  it('without wallet link: waits only for trip refresh and closes while trips refresh is pending', async () => {
    const pendingTripsRefresh = deferred<Response>();
    const pendingTripRefresh = deferred<Response>();
    let tripFetches = 0;
    let tripsFetches = 0;

    const { calls } = mockApi({
      'GET /api/me': { ...meWithBook, personalArea: false },
      'GET /api/trips/t-1': () => {
        tripFetches += 1;
        if (tripFetches === 1) return Response.json(tripView());
        return pendingTripRefresh.promise;
      },
      'GET /api/trips': () => {
        tripsFetches += 1;
        if (tripsFetches === 1) return Response.json({ trips: [] });
        return pendingTripsRefresh.promise;
      },
      'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-nolink' }, { status: 201 }),
    });

    renderAt(
      <>
        <BackgroundWatchers />
        <ExpenseForm />
      </>,
      { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' },
    );

    await screen.findByLabelText('What for');
    await waitFor(() => expect(tripsFetches).toBe(1));

    await userEvent.type(screen.getByLabelText('What for'), 'Taxi');
    await userEvent.type(screen.getByLabelText('Amount'), '80.000');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    // Must still wait while ['trip', 't-1'] refresh is pending.
    await waitFor(() => expect(tripFetches).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1/expenses/new');

    // Once trip refresh completes, form closes even though ['trips'] is still pending.
    pendingTripRefresh.resolve(Response.json(tripView()));
    await waitFor(() => {
      expect(screen.getByTestId('location')).not.toHaveTextContent('/expenses/new');
    });

    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(tripFetches).toBe(2);
    expect(tripsFetches).toBe(2);

    pendingTripsRefresh.resolve(Response.json({ trips: [] }));
  });

  it('wallet link failure keeps partial-failure snackbar, waits only for trip refresh once, and closes', async () => {
    const pendingTripsRefresh = deferred<Response>();
    let tripFetches = 0;
    let tripsFetches = 0;

    mockApi({
      'GET /api/me': meWithBook,
      'GET /api/trips/t-1': () => {
        tripFetches += 1;
        return Response.json(tripView());
      },
      'GET /api/trips': () => {
        tripsFetches += 1;
        if (tripsFetches === 1) return Response.json({ trips: [] });
        return pendingTripsRefresh.promise;
      },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] } satisfies WalletDetailsResponse,
      'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-link-fail', rootId: 'e-link-fail' }, { status: 201 }),
      'PUT /api/me/personal/group-links/e-link-fail': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'Link failed' } }, { status: 500 }),
    });

    const { render } = await import('@testing-library/react');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { MemoryRouter, Route, Routes, useLocation } = await import('react-router');
    const { browserPlatform, PlatformProvider } = await import('@cc/web-platform');
    const { NavHistoryProvider } = await import('@cc/web-shared/lib/navHistory');
    function LocationBadge() {
      const loc = useLocation();
      return <div data-testid="location">{loc.pathname}</div>;
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformProvider platform={browserPlatform}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/t/t-1/expenses/new']}>
            <NavHistoryProvider>
              <BackgroundWatchers />
              <Routes>
                <Route path="/t/:tripId/expenses/new" element={<ExpenseForm />} />
                <Route path="*" element={<LocationBadge />} />
              </Routes>
              <UndoSnackbarHost />
            </NavHistoryProvider>
          </MemoryRouter>
        </QueryClientProvider>
      </PlatformProvider>,
    );

    await screen.findByLabelText('What for');
    await screen.findByTestId('group-wallet-chip');
    await waitFor(() => expect(tripsFetches).toBe(1));

    await userEvent.type(screen.getByLabelText('What for'), 'Dinner');
    await userEvent.type(screen.getByLabelText('Amount'), '200.000');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).not.toHaveTextContent('/expenses/new');
    });
    expect(tripFetches).toBe(2);
    // Partial-failure snackbar is shown after leaving the form.
    expect(await screen.findByRole('status')).toBeInTheDocument();

    pendingTripsRefresh.resolve(Response.json({ trips: [] }));
  });
});
