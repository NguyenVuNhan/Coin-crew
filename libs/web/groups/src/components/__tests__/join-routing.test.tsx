import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { Join } from '../../screens/Join';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderJoinRoutes(initialEntry: string) {
  return renderAt(
    <Routes>
      <Route path="/j/:token" element={<Join />}>
        <Route index element={<div data-testid="trip-index">Trip index</div>} />
        <Route path="who" element={<div data-testid="who-screen">Who screen</div>} />
        <Route path="owe" element={<div data-testid="owe-screen">Owe screen</div>} />
      </Route>
      <Route path="/t/:tripId/*" element={<div data-testid="member-trip">Member trip</div>} />
    </Routes>,
    { route: initialEntry, path: '*' },
  );
}

describe('Join single-request routing and retry (ON-7)', () => {
  it('routes a fresh guest straight to /who after a single GET /api/links/:token request', async () => {
    const api = mockApi({
      'GET /api/links/tok-1': {
        tripId: 't-1',
        tripName: 'Đà Lạt · Oct 2026',
        access: 'group',
        theme: null,
        archived: false,
        me: { kind: 'guest', participantId: null, participantPending: false },
      },
    });

    renderJoinRoutes('/j/tok-1');

    expect(await screen.findByTestId('who-screen')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/j/tok-1/who');
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/links/tok-1']);
  });

  it('routes an already-picked guest straight to /owe after a single GET /api/links/:token request', async () => {
    const api = mockApi({
      'GET /api/links/tok-1': {
        tripId: 't-1',
        tripName: 'Đà Lạt · Oct 2026',
        access: 'group',
        theme: null,
        archived: false,
        me: { kind: 'guest', participantId: 'p-chi', participantPending: false },
      },
    });

    renderJoinRoutes('/j/tok-1');

    expect(await screen.findByTestId('owe-screen')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/j/tok-1/owe');
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/links/tok-1']);
  });

  it('routes a signed-in member straight to /t/:tripId after a single GET /api/links/:token request', async () => {
    const api = mockApi({
      'GET /api/links/tok-1': {
        tripId: 't-1',
        tripName: 'Đà Lạt · Oct 2026',
        access: 'group',
        theme: null,
        archived: false,
        me: { kind: 'member', participantId: 'p-minh', participantPending: false },
      },
    });

    renderJoinRoutes('/j/tok-1');

    expect(await screen.findByTestId('member-trip')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/t/t-1');
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/links/tok-1']);
  });

  it('keeps a view-only visitor on the link index without redirecting', async () => {
    const api = mockApi({
      'GET /api/links/vtok-1': {
        tripId: 't-1',
        tripName: 'Đà Lạt · Oct 2026',
        access: 'view',
        theme: null,
        archived: false,
        me: { kind: 'viewer', participantId: null, participantPending: false },
      },
    });

    renderJoinRoutes('/j/vtok-1');

    expect(await screen.findByTestId('trip-index')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/j/vtok-1');
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/links/vtok-1']);
  });

  it('shows a retry button on link load error and routes after retry succeeds', async () => {
    let attempts = 0;
    const api = mockApi({
      'GET /api/links/tok-1': () => {
        attempts++;
        if (attempts === 1) {
          return Response.json(
            { error: { code: 'INTERNAL', message: 'Temporary error' } },
            { status: 500 },
          );
        }
        return Response.json({
          tripId: 't-1',
          tripName: 'Đà Lạt · Oct 2026',
          access: 'group',
          theme: null,
          archived: false,
          me: { kind: 'guest', participantId: null, participantPending: false },
        });
      },
    });

    renderJoinRoutes('/j/tok-1');

    const retryBtn = await screen.findByRole('button', { name: /retry|try again/i });
    await userEvent.click(retryBtn);

    await waitFor(() => expect(screen.getByTestId('who-screen')).toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/j/tok-1/who');
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/links/tok-1',
      'GET /api/links/tok-1',
    ]);
  });
});
