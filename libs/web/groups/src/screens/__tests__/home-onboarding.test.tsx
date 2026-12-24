import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { IncomingMergeRequest, MeResponse, TripListItem, TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView } from '@cc/web-shared/test/fixtures';
import { Home } from '../Home';

afterEach(() => {
  vi.unstubAllGlobals();
});

const baseUser = {
  id: 'u-me',
  email: 'me@example.com',
  name: 'Me',
  consentAt: '2026-10-12T00:00:00.000Z',
  providers: ['google'] as ('google' | 'zalo')[],
};

function makeMe(incoming: IncomingMergeRequest[] = []): MeResponse {
  return {
    user: baseUser,
    signIn: { zalo: true },
    mergeRequests: {
      incoming,
      outgoing: [],
    },
  };
}

function emptyLedgerView(): TripView {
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

function ledgerViewWithExpense(): TripView {
  return tripView({
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 100000,
    },
    me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
    people: [
      { id: 'p-me', name: 'Me', status: 'active', isMember: true, bank: 'approved' },
      { id: 'p-an', name: 'An', status: 'active', isMember: false, bank: 'none' },
    ],
    expenses: [
      {
        id: 'e-1',
        description: 'Coffee',
        amount: 100000,
        spentOn: '2026-10-30',
        payerId: 'p-me',
        mode: 'equal',
        status: 'approved',
        rejectReason: null,
        disabledByName: null,
        createdById: 'p-me',
        shares: [
          { participantId: 'p-me', amount: 50000, inputValue: 1 },
          { participantId: 'p-an', amount: 50000, inputValue: 1 },
        ],
      },
    ],
    payments: [],
  });
}

const sampleGroup: TripListItem = {
  id: 't-1',
  name: 'Da Lat',
  archived: false,
  myBalance: 0,
};

const incomingMerge: IncomingMergeRequest = {
  id: 'm-1',
  provider: 'zalo',
  expiresAt: '2026-10-27T00:00:00Z',
  survivor: {
    name: 'Minh',
    avatarUrl: null,
    email: 'minh@example.com',
    providers: ['google'],
  },
  groups: { survivor: 2, merged: 1 },
  released: [{ provider: 'google', email: 'me@example.com' }],
};

describe('Home onboarding (ON-2)', () => {
  it('new user (0 groups, no quick expenses) sees home-start-group card linking to /trips/new', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/proposals': { incoming: [] },
      'GET /api/trips/t-led': emptyLedgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
    });

    renderAt(<Home />, { route: '/trips' });

    const card = await screen.findByTestId('home-start-group');
    expect(within(card).getByText('Split costs with friends')).toBeInTheDocument();
    expect(
      within(card).getByText('Create a group, add what each person paid, and see who owes whom.'),
    ).toBeInTheDocument();
    const cta = within(card).getByRole('link', { name: 'Create a group' });
    expect(cta).toHaveAttribute('href', '/trips/new');
  });

  it('user with a group does not see home-start-group', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/trips': [sampleGroup],
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/proposals': { incoming: [] },
      'GET /api/trips/t-led': emptyLedgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
    });

    renderAt(<Home />, { route: '/trips' });

    await screen.findByTestId('home-total');
    expect(screen.queryByTestId('home-start-group')).toBeNull();
  });

  it('user with quick expenses does not see home-start-group', async () => {
    mockApi({
      'GET /api/me': makeMe(),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/proposals': { incoming: [] },
      'GET /api/trips/t-led': ledgerViewWithExpense(),
      'GET /api/trips/t-led/version': { version: 1 },
    });

    renderAt(<Home />, { route: '/trips' });

    await screen.findByText('Coffee');
    expect(screen.queryByTestId('home-start-group')).toBeNull();
  });

  it('pending merge request and proposal banners render on /trips', async () => {
    mockApi({
      'GET /api/me': makeMe([incomingMerge]),
      'GET /api/trips': [],
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/proposals': {
        incoming: [
          {
            id: 'prop-1',
            tripId: 't-2',
            tripName: 'Phu Quoc',
            tripKind: 'trip',
            guestName: 'Me',
            requestedByName: 'Linh',
            status: 'pending',
          },
        ],
      },
      'GET /api/trips/t-led': emptyLedgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
    });

    renderAt(<Home />, { route: '/trips' });

    expect(await screen.findByRole('button', { name: 'Review & merge' })).toBeInTheDocument();
    expect(await screen.findByTestId('proposal-banner')).toBeInTheDocument();
  });

  it('Spending Book (book=true) does not show home-start-group or merge banner', async () => {
    mockApi({
      'GET /api/me': makeMe([incomingMerge]),
    });

    renderAt(<Home book summary={<div>Summary</div>} />, { route: '/trips' });

    expect(await screen.findByText('Summary')).toBeInTheDocument();
    expect(screen.queryByTestId('home-start-group')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review & merge' })).toBeNull();
  });
});
