import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { mockMedia } from '@cc/web-shared/test/media';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };

beforeEach(() => {
  localStorage.clear();
  mockMedia();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('ExpenseForm — B9 docked keypad on phones', () => {
  it('opens with the docked keypad on a touch pointer, updates amount-display, and hides on the done key', async () => {
    const user = userEvent.setup();
    mockMedia({ coarse: true, mouse: false });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
    expect(screen.getByTestId('group-essentials')).toBeInTheDocument();

    await user.click(screen.getByTestId('key-1'));
    await user.click(screen.getByTestId('key-2'));
    await user.click(screen.getByTestId('key-0'));

    expect(screen.getByTestId('amount-display')).toHaveTextContent('120');

    const hideKey = screen.getByTestId('key-done');
    expect(hideKey).toHaveAttribute('aria-label', 'Hide keypad');
    await user.click(hideKey);

    expect(screen.queryByTestId('amount-keypad')).not.toBeInTheDocument();

    // Tapping the amount display reopens the keypad.
    await user.click(screen.getByTestId('amount-display'));
    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
  });

  it('shows the docked keypad for guests on a touch pointer', async () => {
    mockMedia({ coarse: true, mouse: false });
    mockApi({
      'GET /api/trips/t-1': tripView({
        me: {
          kind: 'guest',
          participantId: PIDS.A,
          participantPending: false,
          isAdmin: false,
          isOrganiser: false,
        },
      }),
    });

    renderAt(<ExpenseForm />, newRoute);

    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
  });

  it('does not render the docked keypad on a mouse pointer', async () => {
    mockMedia({ mouse: true });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    await screen.findByTestId('group-essentials');
    expect(screen.queryByTestId('amount-keypad')).not.toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toBeInTheDocument();
  });
});
