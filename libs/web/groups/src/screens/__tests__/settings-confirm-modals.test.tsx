import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes, useLocation } from 'react-router';
import type { TripView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { Settings } from '../Settings';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function holdButton(element: HTMLElement) {
  element.focus();
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(element, { isPrimary: true, button: 0, pointerId: 1 });
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.pointerUp(element, { isPrimary: true, button: 0, pointerId: 1 });
  } finally {
    vi.useRealTimers();
  }
}

const at = { route: '/t/t-1/settings', path: '/t/:tripId/settings' };

function nonOrganiserMemberView(): TripView {
  const base = tripView();
  return {
    ...base,
    me: { kind: 'member', participantId: PIDS.A, participantPending: false, isOrganiser: false, isAdmin: true },
    people: base.people.map((p) => (p.id === PIDS.A ? { ...p, isMember: true, isAdmin: true } : p)),
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

describe('Settings Archive & Leave confirmation modals', () => {
  it('short tap and interrupted hold on Archive group open nothing and send no archive request', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'POST /api/trips/t-1/archive': null,
    });

    renderAt(<Settings />, at);

    const trigger = await screen.findByRole('button', { name: 'Archive group' });
    await userEvent.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();

    vi.useFakeTimers();
    fireEvent.keyDown(trigger, { key: ' ' });
    act(() => vi.advanceTimersByTime(1900));
    fireEvent.keyUp(trigger, { key: ' ' });
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.path === '/api/trips/t-1/archive')).toBe(false);
  });

  it('Archive shows a Modal without window.confirm, cancel does nothing, confirm calls the API', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'POST /api/trips/t-1/archive': null,
    });

    renderAt(<Settings />, at);

    const trigger = await screen.findByRole('button', { name: 'Archive group' });
    holdButton(trigger);

    expect(confirmSpy).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', {
      name: 'Nobody will be able to change this trip until you unarchive it. Archive it?',
    });
    expect(calls.some((c) => c.path === '/api/trips/t-1/archive')).toBe(false);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((c) => c.path === '/api/trips/t-1/archive')).toBe(false);
    expect(trigger).toHaveFocus();

    holdButton(trigger);
    const reopened = await screen.findByRole('dialog', {
      name: 'Nobody will be able to change this trip until you unarchive it. Archive it?',
    });
    await userEvent.click(within(reopened).getByRole('button', { name: 'Archive group' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/archive')).toBe(true);
    });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('Leave shows a Modal without window.confirm, cancel does nothing, confirm calls API, preserves ["me"] cache, and lands on /groups', async () => {
    setLang('en');
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = mockApi({
      'GET /api/trips/t-1': nonOrganiserMemberView(),
      'POST /api/trips/t-1/leave': null,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const meData = { user: { id: 'u-1', name: 'An' } };
    queryClient.setQueryData(['me'], meData);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const resetSpy = vi.spyOn(queryClient, 'resetQueries');

    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <NavHistoryProvider>
              <Routes>
                <Route path={at.path} element={<Settings />} />
                <Route path="*" element={null} />
              </Routes>
              <LocationProbe />
            </NavHistoryProvider>
          ),
        },
      ],
      { initialEntries: [at.route] },
    );

    render(
      <PlatformProvider platform={browserPlatform}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </PlatformProvider>,
    );

    const trigger = await screen.findByRole('button', { name: 'Leave group' });
    await userEvent.click(trigger);

    expect(confirmSpy).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Leave Đà Lạt · Oct 2026?' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((c) => c.path === '/api/trips/t-1/leave')).toBe(false);
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    const reopened = await screen.findByRole('dialog', { name: 'Leave Đà Lạt · Oct 2026?' });
    await userEvent.click(within(reopened).getByRole('button', { name: 'Leave group' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/groups$/);
    });
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/leave')).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(resetSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['me'])).toEqual(meData);
    const invalidatedKeys = invalidateSpy.mock.calls.map((c) => c[0]?.queryKey);
    expect(invalidatedKeys).toEqual(expect.arrayContaining([['trips'], ['me', 'activity']]));
  });
});
