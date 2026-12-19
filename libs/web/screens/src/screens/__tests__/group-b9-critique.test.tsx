import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { tripView } from '../../test/fixtures';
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

describe('ExpenseForm — B9 critique fixes', () => {
  it('skips title autofocus on a touch pointer when the docked keypad is active', async () => {
    mockMedia({ coarse: true, mouse: false });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
    expect(screen.getByTestId('shared-title-input')).not.toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('auto-focuses the title input on a mouse pointer', async () => {
    mockMedia({ mouse: true });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    expect(await screen.findByTestId('shared-title-input')).toHaveFocus();
  });

  it('shows a visible reason above the save button linked via aria-describedby when title is empty', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    const reason = await screen.findByTestId('group-save-reason');
    expect(reason).toHaveTextContent('Add “What for” to save to the group');

    const saveBtn = screen.getByRole('button', { name: 'Add expense' });
    expect(saveBtn).toHaveAttribute('aria-describedby', reason.id);
    expect(reason.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.type(screen.getByTestId('shared-title-input'), 'Cà phê');
    expect(screen.queryByTestId('group-save-reason')).not.toBeInTheDocument();
    expect(saveBtn).not.toHaveAttribute('aria-describedby');
  });

  it('shows word labels on SplitModePicker with 44px touch targets and keeps radio semantics', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    mockApi({
      'GET /api/trips/t-1': tripView(),
    });

    renderAt(<ExpenseForm />, newRoute);

    const picker = await screen.findByRole('radiogroup', { name: 'Split' });
    const expectedLabels = ['Equally', 'Exact amounts', 'Percent', 'Shares', 'Adjust'];

    for (const label of expectedLabels) {
      const radio = within(picker).getByRole('radio', { name: label });
      expect(radio).toHaveTextContent(label);
      expect(radio.className).toContain('min-h-11');
    }

    await user.click(within(picker).getByRole('radio', { name: 'Exact amounts' }));
    expect(within(picker).getByRole('radio', { name: 'Exact amounts' })).toBeChecked();
  });
});
