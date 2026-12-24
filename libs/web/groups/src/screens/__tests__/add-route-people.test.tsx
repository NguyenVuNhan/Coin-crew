import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes, useLocation } from 'react-router';
import type { TripView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { mockApi } from '@cc/web-shared/test/render';
import { readLastDestinationFull, writeLastDestination } from '@cc/web-shared/lib/lastDestination';
import { AddRoute } from '../AddRoute';

function LocationProbe() {
  const location = useLocation();
  const state = (location.state as { addPerson?: string } | null) ?? null;
  return (
    <>
      <div data-testid="location">{`${location.pathname}${location.search}`}</div>
      <div data-testid="location-add-person">{state?.addPerson ?? ''}</div>
    </>
  );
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

function makeLedgerView(people: TripView['people']): TripView {
  return {
    trip: {
      id: 't-ledger',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'direct',
    },
    me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
    people,
    balances: {},
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: { now: 0, beforePayments: 0, ifPendingApproved: null, waitingConfirm: 0 },
    approvals: [],
    links: null,
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('AddRoute (/add) people for Book-off users', () => {
  it('shows ledger people in the picker when Book is off and there are no groups', async () => {
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
      'GET /api/trips/t-ledger': makeLedgerView([
        { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
        { id: 'p-binh', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
      ]),
    });

    renderAddRoute();

    const personBtn = await screen.findByTestId('choai-person-p-binh');
    expect(personBtn).toBeInTheDocument();
    expect(personBtn).toHaveTextContent('Bình');
    expect(screen.getByTestId('choai-group-t-ledger')).toBeInTheDocument();
  });

  it('navigates to the ledger form with addPerson state when a person is picked', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
      'GET /api/trips/t-ledger': makeLedgerView([
        { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
        { id: 'p-binh', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
      ]),
    });

    renderAddRoute();

    await user.click(await screen.findByTestId('choai-person-p-binh'));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-ledger/expenses/new');
      expect(screen.getByTestId('location-add-person')).toHaveTextContent('p-binh');
    });
  });

  it('jumps directly to the ledger when there are neither groups nor people', async () => {
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
      'GET /api/trips/t-ledger': makeLedgerView([
        { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      ]),
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-ledger/expenses/new');
    });
    expect(screen.getByTestId('location-add-person')).toHaveTextContent('');
    expect(screen.queryByTestId('choai-group-t-ledger')).not.toBeInTheDocument();
  });

  it('redirects straight to the ledger form with addPerson state for a remembered active person', async () => {
    writeLastDestination('u-1', 't-ledger', 'p-binh');
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
      'GET /api/trips/t-ledger': makeLedgerView([
        { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
        { id: 'p-binh', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
      ]),
    });

    renderAddRoute();

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/t/t-ledger/expenses/new');
      expect(screen.getByTestId('location-add-person')).toHaveTextContent('p-binh');
    });
  });

  it('clears the memory and shows the picker when the remembered person has left', async () => {
    writeLastDestination('u-1', 't-ledger', 'p-gone');
    mockApi({
      'GET /api/me': makeMe(false),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-me' },
      'GET /api/trips/t-ledger': makeLedgerView([
        { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
        { id: 'p-binh', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
        { id: 'p-gone', name: 'Chi', status: 'left', isMember: false, bank: 'none' },
      ]),
    });

    renderAddRoute();

    expect(await screen.findByTestId('choai-person-p-binh')).toBeInTheDocument();
    expect(screen.queryByTestId('choai-person-p-gone')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(readLastDestinationFull('u-1')).toBeNull();
    });
  });
});
