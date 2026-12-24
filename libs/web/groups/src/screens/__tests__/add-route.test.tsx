import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes, useLocation } from 'react-router';
import type { TripListItem } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { mockApi } from '@cc/web-shared/test/render';
import { readLastDestination, writeLastDestination } from '@cc/web-shared/lib/lastDestination';
import { AddRoute } from '../AddRoute';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderAddRoute() {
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
              <Route path="/add" element={<AddRoute />} />
              <Route path="*" element={null} />
            </Routes>
            <LocationProbe />
          </NavHistoryProvider>
        ),
      },
    ],
    { initialEntries: ['/add'] },
  );
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function makeMe(personalArea: boolean) {
  return {
    user: {
      id: 'u-1',
      name: 'An',
      email: null,
      avatarUrl: null,
      zaloName: null,
      consentAt: '2026-01-01T00:00:00.000Z',
    },
    signIn: { zalo: false },
    mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
    personalArea,
  };
}

const GROUPS: TripListItem[] = [
  { id: 't-dalat', name: 'Da Lat Trip', archived: false, myBalance: 0, preset: 'trip' },
  { id: 't-badminton', name: 'Tuesday Badminton', archived: false, myBalance: 0, preset: 'sport' },
];

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('AddRoute (/add)', () => {
  it('redirects to /entries/new?type=expense when the Book is on', async () => {
    mockApi({
      'GET /api/me': makeMe(true),
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/entries/new?type=expense');
    });
  });

  it('redirects to the remembered existing group when the Book is off', async () => {
    writeLastDestination('u-1', 't-dalat');
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': GROUPS,
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-dalat/expenses/new');
    });
  });

  it('clears a missing remembered group and shows the picker with the quick-expense ledger row', async () => {
    writeLastDestination('u-1', 't-deleted');
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': GROUPS,
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
    });

    renderAddRoute();

    expect(await screen.findByTestId('choai-group-t-dalat')).toBeInTheDocument();
    expect(screen.getByTestId('choai-group-t-badminton')).toBeInTheDocument();
    const ledgerRow = screen.getByTestId('choai-group-t-ledger');
    expect(ledgerRow).toBeInTheDocument();
    expect(ledgerRow).toHaveTextContent('Quick expenses');
    expect(screen.queryByTestId('choai-me')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(readLastDestination('u-1')).toBeNull();
    });
  });

  it('sends a signed-out visitor to the landing page', async () => {
    mockApi({
      'GET /api/me': () => Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 }),
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/trips');
    });
    expect(screen.queryByTestId('choai-group-t-ledger')).not.toBeInTheDocument();
  });

  it('opens the quick-expense ledger directly when there are no groups', async () => {
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-ledger/expenses/new');
    });
    expect(screen.queryByTestId('choai-group-t-ledger')).not.toBeInTheDocument();
  });

  it('navigates to the picked group expense form when a group is chosen', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': GROUPS,
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
    });

    renderAddRoute();

    const groupBtn = await screen.findByTestId('choai-group-t-badminton');
    await user.click(groupBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-badminton/expenses/new');
    });
  });
});
