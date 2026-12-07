import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '../../test/render';
import { picker, tripView } from '../../test/fixtures';
import { App } from '../../App';

const baseUser = {
  id: 'u-minh',
  email: 'minh@example.com',
  name: 'Minh',
  providers: ['google' as const],
  zaloName: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Global ConsentSheet', () => {
  it('opens on /j/tok-1/who when GET /api/me returns user with consentAt === null', async () => {
    mockApi({
      'GET /api/me': {
        user: { ...baseUser, consentAt: null },
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
        deviceConsented: false,
      },
      'GET /api/links/tok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
      'GET /api/trips/t-1/people/picker': picker(),
    });

    renderAt(<App />, { route: '/j/tok-1/who' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();
  });

  it('opens on /t/t-1 when user.consentAt !== null and deviceConsented === false', async () => {
    mockApi({
      'GET /api/me': {
        user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
        deviceConsented: false,
      },
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });

    renderAt(<App />, { route: '/t/t-1' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();
  });

  it('does not open when user.consentAt !== null and deviceConsented is true', async () => {
    const { calls } = mockApi({
      'GET /api/me': {
        user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
        deviceConsented: true,
      },
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });

    renderAt(<App />, { route: '/t/t-1' });

    await screen.findByText('Đà Lạt · Oct 2026');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not open when user.consentAt !== null and deviceConsented is omitted', async () => {
    const { calls } = mockApi({
      'GET /api/me': {
        user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
      },
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips/t-1/version': { version: 3 },
    });

    renderAt(<App />, { route: '/t/t-1' });

    await screen.findByText('Đà Lạt · Oct 2026');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hides on /privacy and reopens on navigating back until consent is submitted', async () => {
    let consented = false;
    const { calls } = mockApi({
      'GET /api/me': () =>
        Response.json({
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: false },
          mergeRequests: { incoming: [], outgoing: [] },
          deviceConsented: consented,
        }),
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips/t-1/version': { version: 3 },
      'POST /api/me/consent': () => {
        consented = true;
        return new Response(null, { status: 204 });
      },
    });

    renderAt(<App />, { route: '/t/t-1' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Read the privacy notice' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/privacy'));
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(screen.getByRole('link', { name: 'Back' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1'));
    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'I agree to the privacy notice' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/consent')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
