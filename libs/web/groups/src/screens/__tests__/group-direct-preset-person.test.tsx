import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, Route, Routes } from 'react-router';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

function renderDirectExpenseForm(state?: { addPerson?: string }) {
  setLang('en');
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <NavHistoryProvider>
            <Routes>
              <Route path="/t/:tripId/expenses/new" element={<ExpenseForm />} />
              <Route path="*" element={null} />
            </Routes>
          </NavHistoryProvider>
        ),
      },
    ],
    {
      initialEntries: [{ pathname: '/t/t-ledger/expenses/new', state }],
    },
  );
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('ExpenseForm direct trip preset person', () => {
  it('starts with { me, addPerson } in the split when opened with state.addPerson', async () => {
    const base = tripView();
    mockApi({
      'GET /api/trips/t-ledger': tripView({
        trip: { ...base.trip, id: 't-ledger', name: 'Quick expenses', preset: 'direct' },
      }),
    });

    renderDirectExpenseForm({ addPerson: PIDS.A });

    expect(await screen.findByTestId('split-row-Minh')).toBeInTheDocument();
    expect(screen.getByTestId('split-row-An')).toBeInTheDocument();
    expect(screen.queryByTestId('split-row-Bình')).not.toBeInTheDocument();
    expect(screen.queryByTestId('split-row-Chi')).not.toBeInTheDocument();
  });
});
