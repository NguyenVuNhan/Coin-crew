import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FIXED_CATEGORIES } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { mockMedia } from '@cc/web-shared/test/media';
import { tripView } from '@cc/web-shared/test/fixtures';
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

describe('ExpenseForm — group recent categories strip', () => {
  it('shows group-recent-categories after typing an amount on a touch pointer, sets category on tap, and hides the keypad', async () => {
    const user = userEvent.setup();
    mockMedia({ coarse: true, mouse: false });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
    expect(screen.queryByTestId('group-recent-categories')).toBeNull();

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));

    const strip = await screen.findByTestId('group-recent-categories');
    const firstExpenseFixed = FIXED_CATEGORIES.find((c) => c.type === 'expense')!;
    const chip = within(strip).getByTestId(`group-recent-category-${firstExpenseFixed.key}`);

    await user.click(chip);

    expect(screen.getByTestId('group-category-row')).toHaveTextContent(firstExpenseFixed.name);
    expect(screen.queryByTestId('amount-keypad')).not.toBeInTheDocument();
  });
});
