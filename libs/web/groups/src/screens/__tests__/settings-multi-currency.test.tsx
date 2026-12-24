import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { sportFundView } from '@cc/web-shared/test/fundFixtures';
import { Settings } from '../Settings';
import { CreateTrip } from '../CreateTrip';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = { route: '/t/t-1/settings', path: '/t/:tripId/settings' };

function travelView(overrides: Partial<TripView['trip']> = {}, me?: TripView['me']): TripView {
  const base = tripView();
  return {
    ...base,
    trip: { ...base.trip, preset: 'trip', multiCurrency: false, ...overrides },
    ...(me ? { me } : {}),
  };
}

describe('MultiCurrencySwitch in Settings', () => {
  it('shows the switch for a travel group admin and sends PATCH /api/trips/:id', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView(),
      'PATCH /api/trips/t-1': null,
    });
    renderAt(<Settings />, at);
    const sw = await screen.findByRole('switch', { name: 'Multiple currencies' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(document.querySelector('.fsl-multi-currency')).not.toBeNull();

    await userEvent.click(sw);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH' && c.path === '/api/trips/t-1')?.body).toEqual({
        multiCurrency: true,
      }),
    );
  });

  it('hides the switch for a non-admin member', async () => {
    mockApi({
      'GET /api/trips/t-1': travelView({}, {
        kind: 'member',
        participantId: PIDS.A,
        participantPending: false,
        isOrganiser: false,
        isAdmin: false,
      }),
    });
    renderAt(<Settings />, at);
    await screen.findByRole('switch', { name: 'Fewest transfers' });
    expect(screen.queryByRole('switch', { name: 'Multiple currencies' })).toBeNull();
  });

  it('hides the switch for a sport group', async () => {
    mockApi({ 'GET /api/trips/t-1': sportFundView() });
    renderAt(<Settings />, at);
    await screen.findByRole('switch', { name: 'Fewest transfers' });
    expect(screen.queryByRole('switch', { name: 'Multiple currencies' })).toBeNull();
  });

  it('hides the switch for an archived group', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({ archived: true }) });
    renderAt(<Settings />, at);
    await screen.findByText('People');
    expect(screen.queryByRole('switch', { name: 'Multiple currencies' })).toBeNull();
  });
});

const me = () => ({ user: { id: 'u-minh', email: 'minh@example.com', name: 'Minh', consentAt: '2026-10-12T00:00:00.000Z' } });

describe('CreateTrip multi-currency option', () => {
  it('shows the switch only for travel groups', async () => {
    mockApi({ 'GET /api/me': me() });
    renderAt(<CreateTrip />);
    expect(await screen.findByRole('switch', { name: 'Multiple currencies' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Sport group' }));
    expect(screen.queryByRole('switch', { name: 'Multiple currencies' })).toBeNull();
  });

  it('sends multiCurrency: true when switched on', async () => {
    const { calls } = mockApi({
      'GET /api/me': me(),
      'POST /api/trips': () => Response.json({ tripId: 't-9' }, { status: 201 }),
    });
    renderAt(<CreateTrip />);
    await userEvent.type(await screen.findByLabelText('Group name'), 'Thượng Hải');
    await userEvent.click(screen.getByRole('switch', { name: 'Multiple currencies' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create group' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/t/t-9'));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/trips')?.body).toEqual({
      name: 'Thượng Hải',
      myName: 'Minh',
      people: [],
      defaultLang: 'en',
      multiCurrency: true,
    });
  });
});
