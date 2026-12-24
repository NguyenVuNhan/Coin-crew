import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mockMedia } from '@cc/web-shared/test/media';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@cc/web-data-access/client';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

/** The group form shows its typed Amount field on a PC; phones get the keypad (tests in group-b9-keypad). */
beforeEach(() => {
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function GroupsListWatcher() {
  useQuery({
    queryKey: ['trips'],
    queryFn: () => apiFetch('/api/trips'),
  });
  return null;
}

describe('ExpenseForm cache invalidation', () => {
  it('refetches the groups list query (["trips"]) after adding an expense', async () => {
    let tripsFetches = 0;
    const { calls } = mockApi({
      'GET /api/trips/t-1': tripView(),
      'GET /api/trips': () => {
        tripsFetches += 1;
        return Response.json({ trips: [] });
      },
      'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-new' }, { status: 201 }),
    });

    renderAt(
      <>
        <GroupsListWatcher />
        <ExpenseForm />
      </>,
      { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' },
    );

    await screen.findByLabelText('What for');
    await waitFor(() => expect(tripsFetches).toBe(1));

    await userEvent.type(screen.getByLabelText('What for'), 'Coffee');
    await userEvent.type(screen.getByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/t-1/expenses')).toBe(true);
      expect(tripsFetches).toBeGreaterThanOrEqual(2);
    });
  });
});
