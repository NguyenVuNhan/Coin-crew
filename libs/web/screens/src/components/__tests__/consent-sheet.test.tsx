import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { deviceConsentKey, ZALO_PENDING_CONSENT_KEY } from '@cc/web-data-access/deviceConsent';
import { renderAt, mockApi } from '../../test/render';
import { fakePlatform } from '../../test/fakePlatform';
import { picker, tripView } from '../../test/fixtures';
import { App } from '../../App';

const baseUser = {
  id: 'u-minh',
  email: 'minh@example.com',
  name: 'Minh',
  providers: ['google' as const],
  zaloName: null,
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Global ConsentSheet (client-side device storage)', () => {
  it('opens on /j/tok-1/who when consentAt === null and stores consent on accept', async () => {
    let consentAt: string | null = null;
    const { calls } = mockApi(
      {
        'GET /api/me': () =>
          Response.json({
            user: { ...baseUser, consentAt },
            signIn: { zalo: false },
            mergeRequests: { incoming: [], outgoing: [] },
          }),
        'POST /api/me/consent': () => {
          consentAt = '2026-10-12T00:00:00.000Z';
          return new Response(null, { status: 204 });
        },
        'GET /api/links/tok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
        'GET /api/trips/t-1/people/picker': picker(),
      },
      { seedDeviceConsent: false },
    );

    renderAt(<App />, { route: '/j/tok-1/who' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'I agree to the privacy notice' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/consent')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(deviceConsentKey('u-minh'))).toBe('1');
  });

  it('opens when consentAt !== null without local device key and closes without calling POST /api/me/consent', async () => {
    const { calls } = mockApi(
      {
        'GET /api/me': {
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: false },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

    renderAt(<App />, { route: '/t/t-1' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'I agree to the privacy notice' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(deviceConsentKey('u-minh'))).toBe('1');
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/me/consent')).toHaveLength(0);
  });

  it('does not open when consentAt !== null and localStorage already has cc.consent.<userId> === 1', async () => {
    localStorage.setItem(deviceConsentKey('u-minh'), '1');
    const { calls } = mockApi(
      {
        'GET /api/me': {
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: false },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

    renderAt(<App />, { route: '/t/t-1' });

    await screen.findByText('Đà Lạt · Oct 2026');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens for another consented user (u-chi) on the same device when only u-minh is stored', async () => {
    localStorage.setItem(deviceConsentKey('u-minh'), '1');
    mockApi(
      {
        'GET /api/me': {
          user: {
            ...baseUser,
            id: 'u-chi',
            email: 'chi@example.com',
            name: 'Chi',
            consentAt: '2026-10-12T00:00:00.000Z',
          },
          signIn: { zalo: false },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

    renderAt(<App />, { route: '/t/t-1' });

    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();
  });

  it('hides on /privacy and reopens on navigating back until submitted', async () => {
    const { calls } = mockApi(
      {
        'GET /api/me': {
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: false },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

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

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(deviceConsentKey('u-minh'))).toBe('1');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/consent')).toBe(false);
  });

  it('ZMP: opens after silent handshake on new phone, but skips when explicit zaloSignIn set pending consent', async () => {
    // 1. Silent sign-in with empty platform.store opens ConsentSheet
    const silentPlatform = fakePlatform({ kind: 'zmp' });
    mockApi(
      {
        'GET /api/me': {
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: true },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

    const view1 = renderAt(<App />, { route: '/t/t-1', platform: silentPlatform });
    expect(await screen.findByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();
    view1.unmount();

    // 2. Explicit zaloSignIn set ZALO_PENDING_CONSENT_KEY -> promotes to cc.consent.u-minh without opening sheet
    const explicitPlatform = fakePlatform({ kind: 'zmp' });
    explicitPlatform.store.set(ZALO_PENDING_CONSENT_KEY, '1');
    mockApi(
      {
        'GET /api/me': {
          user: { ...baseUser, consentAt: '2026-10-12T00:00:00.000Z' },
          signIn: { zalo: true },
          mergeRequests: { incoming: [], outgoing: [] },
        },
        'GET /api/trips/t-1': tripView(),
        'GET /api/trips/t-1/version': { version: 3 },
      },
      { seedDeviceConsent: false },
    );

    renderAt(<App />, { route: '/t/t-1', platform: explicitPlatform });
    await screen.findByText('Đà Lạt · Oct 2026');
    await waitFor(() => expect(explicitPlatform.store.get(deviceConsentKey('u-minh'))).toBe('1'));
    expect(explicitPlatform.store.has(ZALO_PENDING_CONSENT_KEY)).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
