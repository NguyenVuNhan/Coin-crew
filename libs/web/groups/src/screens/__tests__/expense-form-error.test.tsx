import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

afterEach(() => {
  vi.unstubAllGlobals();
});

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };

describe('ExpenseForm initial load error', () => {
  it('renders InlineError with Retry instead of a skeleton when useTripView fails, and recovers on Retry', async () => {
    let shouldFail = true;
    mockApi({
      'GET /api/trips/t-1': () => {
        if (shouldFail) {
          return Response.json(
            { error: { code: 'SERVER_ERROR', message: 'Temporary failure' } },
            { status: 500 },
          );
        }
        return Response.json(tripView());
      },
    });

    renderAt(<ExpenseForm />, newRoute);

    const alert = await screen.findByRole('alert');
    expect(alert).toBeInTheDocument();

    const retryBtn = screen.getByRole('button', { name: /try again/i });
    shouldFail = false;
    await userEvent.click(retryBtn);

    expect(await screen.findByLabelText('What for')).toBeInTheDocument();
  });

  it('uses the fund income title in the error state when ?type=income is set', async () => {
    mockApi({
      'GET /api/trips/t-1': () =>
        Response.json(
          { error: { code: 'SERVER_ERROR', message: 'Temporary failure' } },
          { status: 500 },
        ),
    });

    renderAt(<ExpenseForm />, {
      route: '/t/t-1/expenses/new?type=income',
      path: '/t/:tripId/expenses/new',
    });

    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { name: 'Add to fund' })).toBeInTheDocument();
  });
});
