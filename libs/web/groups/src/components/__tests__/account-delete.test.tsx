import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountMenu } from '@cc/web-shared/components/AccountMenu';
import { Home } from '../../screens/Home';
import { mockApi, renderAt } from '@cc/web-shared/test/render';

const user = {
  id: 'u-1',
  name: 'Minh',
  email: 'minh@example.com',
  consentAt: '2026-10-01T00:00:00Z',
  providers: ['google'],
  theme: null,
};
const base = { signIn: { zalo: false }, mergeRequests: { incoming: [], outgoing: [] } };
const future = new Date(Date.now() + 30 * 86_400_000).toISOString();

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('account deletion', () => {
  it('the row opens the sheet with the date; confirm schedules and the banner appears', async () => {
    let deleteAfter: string | null = null;
    const { calls } = mockApi({
      'GET /api/me': () => Response.json({ ...base, user: { ...user, deleteAfter } }),
      'POST /api/me/delete': () => {
        deleteAfter = future;
        return Response.json({ deleteAfter: future });
      },
    });
    renderAt(<AccountMenu />);
    await userEvent.click(await screen.findByRole('button', { name: 'Account' }));
    await userEvent.click(await screen.findByTestId('account-delete-row'));
    expect(await screen.findByText(/permanently deleted on/)).toBeInTheDocument();
    expect(screen.queryByTestId('account-delete-pending')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('account-delete-confirm'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/delete')).toBe(true));
    expect(await screen.findByTestId('account-delete-pending')).toBeInTheDocument();
  });

  it('"Keep my account" cancels and the banner goes', async () => {
    let deleteAfter: string | null = future;
    const { calls } = mockApi({
      'GET /api/me': () => Response.json({ ...base, user: { ...user, deleteAfter } }),
      'POST /api/me/delete/cancel': () => {
        deleteAfter = null;
        return new Response(null, { status: 204 });
      },
    });
    renderAt(<AccountMenu />);
    await userEvent.click(await screen.findByRole('button', { name: 'Account' }));
    await screen.findByTestId('account-delete-pending');
    await userEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/me/delete/cancel')).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('account-delete-pending')).not.toBeInTheDocument());
  });

  it('the banner shows on /trips when deleteAfter is set', async () => {
    mockApi({
      'GET /api/me': { ...base, user: { ...user, deleteAfter: future } },
      'GET /api/ledger': { tripId: 't-led' },
    });
    renderAt(<Home />, { route: '/trips' });
    expect(await screen.findByTestId('account-delete-pending')).toBeInTheDocument();
  });
});
