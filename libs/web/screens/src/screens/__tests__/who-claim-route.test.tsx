import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TripView } from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { guestChiView, picker, PIDS } from '../../test/fixtures';
import { App } from '../../App';

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const meBinh = {
  user: { id: 'u-binh', email: 'binh@example.com', name: 'Binh', consentAt: '2026-10-12T00:00:00.000Z', providers: ['google'] },
  signIn: { zalo: false },
};

// The whole app, GuestGate included: the claim used to ride on ?becomeMember=1 to a group page guests never reach.
describe('a signed-in user claiming a name in the group', () => {
  it('"Yes, I\'m Bình" sends the claim, and the pay page then says it waits for approval', async () => {
    mockMedia({ wide: false });
    let pick: string | null = null;
    let claimed = false;
    const { calls } = mockApi({
      'GET /api/me': meBinh,
      'GET /api/links/tok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
      'GET /api/trips/t-1': () =>
        Response.json({
          ...guestChiView(),
          suggestions: [],
          payments: [],
          me: { kind: 'guest', participantId: pick, participantPending: false, isOrganiser: false, hasPendingMembershipRequest: claimed },
        } satisfies Partial<TripView>),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/me/bank': null,
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Binh', needsGender: false },
        myLeftName: null,
        people: picker().people.map((p) => ({ ...p, lastUsedHere: false })),
      }),
      'POST /api/trips/t-1/people/check-name': { matches: [{ id: PIDS.B, name: 'Bình', reason: 'same' }] },
      'POST /api/trips/t-1/membership': (init: RequestInit | undefined) => {
        pick = JSON.parse(String(init?.body)).participantId;
        claimed = true;
        return Response.json({ requestId: 'mr-1' }, { status: 201 });
      },
    });
    renderAt(<App />, { route: '/j/tok-1', path: '*' });

    await userEvent.click(await screen.findByRole('button', { name: 'Not on the list? Join as Binh' }));
    await userEvent.click(await screen.findByRole('button', { name: "Yes, I'm Bình" }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/tok-1\/owe$/));
    expect(await screen.findByText('You asked to claim Bình. A member will approve it.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Join the group' })).toBeNull();
    expect(calls.find((c) => c.path === '/api/trips/t-1/membership')?.body).toEqual({ participantId: PIDS.B });
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });

  it('direct "Continue as Bình" sends the claim directly without people/pick, and the pay page says it waits for approval', async () => {
    mockMedia({ wide: false });
    let pick: string | null = null;
    let claimed = false;
    const { calls } = mockApi({
      'GET /api/me': meBinh,
      'GET /api/links/tok-1': { tripId: 't-1', tripName: 'Đà Lạt · Oct 2026', access: 'group' },
      'GET /api/trips/t-1': () =>
        Response.json({
          ...guestChiView(),
          suggestions: [],
          payments: [],
          me: { kind: 'guest', participantId: pick, participantPending: false, isOrganiser: false, hasPendingMembershipRequest: claimed },
        } satisfies Partial<TripView>),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/me/bank': null,
      'GET /api/trips/t-1/people/picker': picker({
        myPick: null,
        account: { name: 'Binh', needsGender: false },
        myLeftName: null,
        people: picker().people.map((p) => ({ ...p, lastUsedHere: false })),
      }),
      'POST /api/trips/t-1/membership': (init: RequestInit | undefined) => {
        pick = JSON.parse(String(init?.body)).participantId;
        claimed = true;
        return Response.json({ requestId: 'mr-2' }, { status: 201 });
      },
    });
    renderAt(<App />, { route: '/j/tok-1', path: '*' });

    await userEvent.click(await screen.findByRole('radio', { name: 'Bình' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue as Bình' }));

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/j\/tok-1\/owe$/));
    expect(await screen.findByText('You asked to claim Bình. A member will approve it.')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/api/trips/t-1/membership')?.body).toEqual({ participantId: PIDS.B });
    expect(calls.some((c) => c.path === '/api/trips/t-1/people/pick')).toBe(false);
  });
});
