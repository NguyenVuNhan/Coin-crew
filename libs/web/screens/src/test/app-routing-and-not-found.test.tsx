import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { renderAt, mockApi } from './render';
import { App } from '../App';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const signedOut = {
  user: null,
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
};

const signedInPersonal = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const sampleWallet: WalletDetailView = {
  id: 'w-1',
  name: 'Cash Wallet',
  currency: 'VND',
  balance: 1_500_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_500_000,
  startDate: '2026-11-01',
  startCostVnd: null,
  vndValue: 1_500_000,
  icon: 'bg-avatar-5',
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

describe('App routing, lazy screens, and 404 fallback', () => {
  it('renders NotFound for an unknown path and links back to /', async () => {
    mockApi({ 'GET /api/me': signedOut });

    renderAt(<App />, { route: '/this-page-does-not-exist' });

    const notFound = await screen.findByTestId('not-found');
    expect(notFound).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('The link may be old or mistyped.')).toBeInTheDocument();

    const homeLink = screen.getByRole('link', { name: 'Go to home' });
    expect(homeLink).toHaveAttribute('href', '/');

    await userEvent.click(homeLink);
    expect(screen.getByTestId('location')).toHaveTextContent('/');
  });

  it('renders NotFound for a deeply nested unknown path', async () => {
    mockApi({ 'GET /api/me': signedOut });

    renderAt(<App />, { route: '/unknown/nested/route' });

    expect(await screen.findByTestId('not-found')).toBeInTheDocument();
  });

  it('renders a lazy personal route (/wallets) after Suspense resolves', async () => {
    mockApi({
      'GET /api/me': signedInPersonal,
      'GET /api/me/personal/wallets': { wallets: [sampleWallet] },
      'GET /api/me/personal/summary': {
        totalVnd: 1_500_000,
        spentVnd: 0,
        incomeVnd: 0,
        byCurrency: [{ currency: 'VND', total: 1_500_000, vndValue: 1_500_000 }],
      },
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    });

    renderAt(<App />, { route: '/wallets' });

    expect(await screen.findByText('Cash Wallet')).toBeInTheDocument();
    expect(screen.queryByTestId('not-found')).not.toBeInTheDocument();
  });

  it('routes /j/<token> to Join rather than NotFound', async () => {
    const api = mockApi({
      'GET /api/me': signedOut,
      'GET /api/links/tok-abc': {
        tripId: 't-1',
        tripName: 'Da Lat Trip',
        access: 'group',
        theme: null,
        archived: false,
        me: { kind: 'guest', participantId: null, participantPending: false },
      },
      'GET /api/trips/t-1/people/picker': {
        trip: { id: 't-1', name: 'Da Lat Trip', preset: 'trip', archived: false },
        people: [],
        me: { kind: 'guest', participantId: null },
      },
    });

    renderAt(<App />, { route: '/j/tok-abc' });

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/j/tok-abc/who'));
    expect(screen.queryByTestId('not-found')).not.toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'GET' && c.path === '/api/links/tok-abc')).toBe(true);
  });

  it('preserves /g/<token>/* legacy redirect rather than matching NotFound', async () => {
    mockApi({
      'GET /api/me': signedOut,
      'GET /api/links/tok-old': {
        tripId: 't-1',
        tripName: 'Old Link Trip',
        access: 'group',
        theme: null,
        archived: false,
        me: { kind: 'guest', participantId: null, participantPending: false },
      },
    });

    renderAt(<App />, { route: '/g/tok-old/owe' });

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/j/tok-old/owe'));
    expect(screen.queryByTestId('not-found')).not.toBeInTheDocument();
  });
});
