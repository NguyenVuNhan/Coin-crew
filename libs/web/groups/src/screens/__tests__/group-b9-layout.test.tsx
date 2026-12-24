import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('ExpenseForm B9 group layout', () => {
  it('renders group-essentials before group-cho-ai with shared-title-input in the first row', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);

    const essentials = await screen.findByTestId('group-essentials');
    const choAi = screen.getByTestId('group-cho-ai');

    expect(essentials.compareDocumentPosition(choAi) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const firstRow = essentials.firstElementChild as HTMLElement | null;
    expect(firstRow).not.toBeNull();
    expect(within(firstRow!).getByTestId('shared-title-input')).toBeInTheDocument();
  });

  it('shows the required pill while title is empty and hides it after typing', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);

    const essentials = await screen.findByTestId('group-essentials');
    expect(within(essentials).getByText('required')).toBeInTheDocument();

    const titleInput = within(essentials).getByTestId('shared-title-input');
    await userEvent.type(titleInput, 'Cà phê');

    expect(within(essentials).queryByText('required')).not.toBeInTheDocument();
  });

  it('opens the DanhMuc sheet from the category row', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);

    const categoryRow = await screen.findByTestId('group-category-row');
    await userEvent.click(categoryRow);

    expect(await screen.findByTestId('danh-muc-list')).toBeInTheDocument();
  });

  it('shows the trip name in the Nhóm row', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);

    const groupRow = await screen.findByTestId('group-cho-ai-group');
    expect(groupRow).toHaveTextContent('Đà Lạt · Oct 2026');
  });

  it('suggests prior group expenses on focus and fills title and category on pick', async () => {
    const base = tripView();
    mockApi({
      'GET /api/trips/t-1': tripView({
        expenses: [
          {
            id: 'e-seafood',
            description: 'ăn tối hải sản',
            categoryKey: 'food-dining',
            amount: 900000,
            spentOn: '2026-12-18',
            payerId: PIDS.M,
            mode: 'equal',
            status: 'approved',
            rejectReason: null,
            disabledByName: null,
            createdById: PIDS.M,
            shares: [
              { participantId: PIDS.M, amount: 450000, inputValue: 1 },
              { participantId: PIDS.A, amount: 450000, inputValue: 1 },
            ],
          },
          ...base.expenses,
        ],
      }),
    });
    renderAt(<ExpenseForm />, newRoute);

    const titleInput = await screen.findByTestId('shared-title-input');
    fireEvent.focus(titleInput);

    const listbox = await screen.findByRole('listbox');
    const option = within(listbox).getByRole('option', { name: /ăn tối hải sản/ });
    expect(option).toBeInTheDocument();

    fireEvent.click(option);

    expect(titleInput).toHaveValue('ăn tối hải sản');
    expect(screen.getByTestId('group-category-from-note')).toBeInTheDocument();
    expect(screen.getByTestId('group-category-row')).toHaveTextContent('Ăn ngoài');
  });
});
