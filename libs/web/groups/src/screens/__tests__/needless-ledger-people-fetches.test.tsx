import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { guestChiView, tripView, viewerView } from '@cc/web-shared/test/fixtures';
import { TripRoute } from '../TripRoute';
import { ViewOnlyTrip } from '../ViewOnlyTrip';
import { Groups } from '../Groups';
import { ExpenseForm } from '../ExpenseForm';
import { mockMedia } from '@cc/web-shared/test/media';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('needless ledger and group-people fetches', () => {
  it('guest render of TripRoute makes no /api/me/ledger call', async () => {
    const { calls } = mockApi({
      'GET /api/me': { user: null },
      'GET /api/trips/t-1': guestChiView(),
    });

    renderAt(<TripRoute />, { route: '/t/t-1', path: '/t/:tripId' });
    // Wait for TripRoute to finish loading the trip view.
    await screen.findByText('Đà Lạt · Oct 2026');

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
  });

  it('guest render of TripRoute on FORBIDDEN makes no /api/me/ledger call', async () => {
    const { calls } = mockApi({
      'GET /api/me': { user: null },
      'GET /api/trips/t-1': () =>
        Response.json({ error: { code: 'FORBIDDEN', message: 'Forbidden' } }, { status: 403 }),
    });

    renderAt(<TripRoute />, { route: '/t/t-1', path: '/t/:tripId' });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/trips/t-1')).toBe(true));

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
  });

  it('signed-in render of TripRoute on FORBIDDEN fetches /api/me/ledger', async () => {
    const { calls } = mockApi({
      'GET /api/me': { user: { id: 'u-minh', email: 'minh@example.com', name: 'Minh', consentAt: '2026-10-12T00:00:00.000Z' } },
      'GET /api/trips/t-1': () =>
        Response.json({ error: { code: 'FORBIDDEN', message: 'Forbidden' } }, { status: 403 }),
      'GET /api/me/ledger': { tripId: 't-ledger', ownerPid: 'p-minh' },
    });

    renderAt(<TripRoute />, { route: '/t/t-1', path: '/t/:tripId' });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(true));
  });

  it('guest render of ViewOnlyTrip makes no /api/me/ledger call', async () => {
    const { calls } = mockApi({
      'GET /api/me': { user: null },
    });

    renderAt(<ViewOnlyTrip view={viewerView()} />, { route: '/j/vtok-1', path: '/j/:token' });
    await screen.findByText('Đà Lạt · Oct 2026');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me')).toBe(true));

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
  });

  it('guest render of Groups makes no /api/me/ledger call', async () => {
    const { calls } = mockApi({
      'GET /api/me': { user: null },
      'GET /api/trips': [],
    });

    renderAt(<Groups />, { route: '/trips', path: '/trips' });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me')).toBe(true));

    expect(calls.some((c) => c.path === '/api/me/ledger')).toBe(false);
  });

  it('non-direct ExpenseForm makes no /api/me/people/candidates call', async () => {
    mockMedia({ mouse: true }); // the typed Amount field (phones get the keypad)
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/me/people/candidates': [],
    });

    renderAt(<ExpenseForm />, { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' });
    await screen.findByLabelText('Amount');

    expect(calls.some((c) => c.path === '/api/me/people/candidates')).toBe(false);
  });

  it('direct ExpenseForm fetches /api/me/people/candidates', async () => {
    mockMedia({ mouse: true }); // the typed Amount field (phones get the keypad)
    const base = tripView();
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView({ trip: { ...base.trip, preset: 'direct' } }),
      'GET /api/me/people/candidates': [{ participantId: 'p-1', name: 'An', tripName: 'Đà Lạt' }],
    });

    renderAt(<ExpenseForm />, { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' });
    await screen.findByLabelText('Amount');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me/people/candidates')).toBe(true));
  });
});
