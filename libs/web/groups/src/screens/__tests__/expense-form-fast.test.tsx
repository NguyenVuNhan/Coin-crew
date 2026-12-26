import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mockMedia } from '@cc/web-shared/test/media';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { guestChiView, tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { writeExpenseDraft, readExpenseDraft } from '../expenseDraft';

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };
const editRoute = { route: '/t/t-1/expenses/e-5/edit', path: '/t/:tripId/expenses/:expenseId/edit' };

beforeEach(() => {
  window.localStorage.clear();
  hideUndo();
});

/** The group form shows its typed Amount field on a PC; phones get the keypad (tests in group-b9-keypad). */
beforeEach(() => {
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  hideUndo();
  window.localStorage.clear();
});

describe('ExpenseForm fast entry (GR-4)', () => {
  describe('1. auto-focus on new expense only', () => {
    it('focuses Title with preventScroll on new expense mount', async () => {
      const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
      mockApi({ 'GET /api/trips/t-1': tripView() });
      renderAt(<ExpenseForm />, newRoute);

      const titleInput = await screen.findByLabelText('What for');
      expect(titleInput).toHaveFocus();
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('does not auto-focus Title when editing an existing expense', async () => {
      mockApi({ 'GET /api/trips/t-1': guestChiView() });
      renderAt(<ExpenseForm />, editRoute);

      const titleInput = await screen.findByLabelText('What for');
      expect(titleInput).toHaveValue('Bánh tráng nướng, chợ đêm');
      expect(titleInput).not.toHaveFocus();
    });
  });

  describe('2. secondary Save & add button', () => {
    it('renders Save & add on new expenses with hint title and aria-describedby, and hides it on edit', async () => {
      mockApi({ 'GET /api/trips/t-1': tripView() });
      const { unmount } = renderAt(<ExpenseForm />, newRoute);

      const saveAndAdd = await screen.findByTestId('expense-save-and-add');
      expect(saveAndAdd).toHaveTextContent('Save & add');
      expect(saveAndAdd).toHaveAttribute('title', 'Save, then start a new expense');
      const describedById = saveAndAdd.getAttribute('aria-describedby');
      expect(describedById).toBeTruthy();
      expect(document.getElementById(describedById!)).toHaveTextContent('Save, then start a new expense');
      unmount();

      mockApi({ 'GET /api/trips/t-1': guestChiView() });
      renderAt(<ExpenseForm />, editRoute);
      await screen.findByLabelText('What for');
      expect(screen.queryByTestId('expense-save-and-add')).not.toBeInTheDocument();
    });

    it('saves, resets title/amount/date while keeping payer & split mode, shows saved feedback, and focuses Title', async () => {
      const { calls } = mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-10' }, { status: 201 }),
      });
      renderAt(
        <>
          <ExpenseForm />
          <UndoSnackbarHost />
        </>,
        newRoute,
      );

      const titleInput = await screen.findByLabelText('What for');
      await userEvent.type(titleInput, 'Cà phê sáng');
      await userEvent.type(screen.getByLabelText('Amount'), '120k');
      await userEvent.click(screen.getByLabelText('Paid by'));
      await userEvent.click(screen.getByRole('option', { name: 'An' }));
      await userEvent.click(screen.getByRole('radio', { name: 'Shares' }));

      await userEvent.click(screen.getByTestId('expense-save-and-add'));

      await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
      const postBody = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
      expect(postBody).toMatchObject({
        description: 'Cà phê sáng',
        amount: 120000,
        payerId: PIDS.A,
        mode: 'shares',
      });

      // Stays on new expense route and resets form while keeping payer and split mode
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1\/expenses\/new$/);
      expect(screen.getByLabelText('What for')).toHaveValue('');
      expect(screen.getByLabelText('Amount')).toHaveValue('');
      expect(screen.getByLabelText('Paid by')).toHaveTextContent('An');
      expect(screen.getByRole('radio', { name: 'Shares' })).toBeChecked();
      expect(screen.getByLabelText('What for')).toHaveFocus();
      expect(await screen.findByText('Saved')).toBeInTheDocument();
    });
  });

  describe('3. draft persistence and restore', () => {
    it('saves in-progress new expense to localStorage after debounce and clears it on save', async () => {
      mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-11' }, { status: 201 }),
      });
      renderAt(<ExpenseForm />, newRoute);

      const titleInput = await screen.findByLabelText('What for');
      await userEvent.type(titleInput, 'Bún bò Huế');
      await userEvent.type(screen.getByLabelText('Amount'), '200k');

      await waitFor(
        () => {
          const saved = readExpenseDraft('t-1');
          expect(saved?.description).toBe('Bún bò Huế');
          expect(saved?.amountText).toBe('200k');
        },
        { timeout: 2000 },
      );

      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
      expect(readExpenseDraft('t-1')).toBeNull();
    });

    it('restores a saved draft on reopen with an inline notice and clears it on Discard', async () => {
      writeExpenseDraft('t-1', {
        description: 'Taxi sân bay',
        amountText: '350k',
        payerId: PIDS.B,
        mode: 'percent',
        includedIds: [PIDS.M, PIDS.A, PIDS.B],
        amountsInputs: {},
        percentInputs: { [PIDS.M]: '50' },
        sharesInputs: {},
        adjustInputs: {},
        spentOn: '2026-12-10',
        note: 'GrabCar 7 seats',
      });

      mockApi({ 'GET /api/trips/t-1': tripView() });
      renderAt(<ExpenseForm />, newRoute);

      expect(await screen.findByTestId('expense-draft-notice')).toHaveTextContent('Your unsaved expense is back.');
      expect(screen.getByLabelText('What for')).toHaveValue('Taxi sân bay');
      expect(screen.getByLabelText('Amount')).toHaveValue('350k');
      expect(screen.getByLabelText('Paid by')).toHaveTextContent('Bình');
      expect(screen.getByRole('radio', { name: 'Percent' })).toBeChecked();

      await userEvent.click(screen.getByTestId('expense-draft-discard'));

      expect(screen.queryByTestId('expense-draft-notice')).not.toBeInTheDocument();
      expect(screen.getByLabelText('What for')).toHaveValue('');
      expect(screen.getByLabelText('Amount')).toHaveValue('');
      expect(screen.getByLabelText('Paid by')).toHaveTextContent('Minh (me)');
      expect(screen.getByRole('radio', { name: 'Equally' })).toBeChecked();
      expect(readExpenseDraft('t-1')).toBeNull();
    });
  });

  describe('4. SmallAmountModal guard for 1-999 VND', () => {
    it('prompts with SmallAmountModal on 1-999 VND and multiplies when confirmed', async () => {
      const { calls } = mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-12' }, { status: 201 }),
      });
      renderAt(<ExpenseForm />, newRoute);

      await userEvent.type(await screen.findByLabelText('What for'), 'Trà đá');
      await userEvent.type(screen.getByLabelText('Amount'), '50');
      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

      expect(calls.some((c) => c.method === 'POST')).toBe(false);
      const multiplyBtn = await screen.findByTestId('small-amount-multiply');
      expect(multiplyBtn).toHaveTextContent('50.000₫');

      await userEvent.click(multiplyBtn);
      await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
      const postBody = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
      expect(postBody.amount).toBe(50000);
    });

    it('keeps the original 1-999 VND amount when Keep is chosen', async () => {
      const { calls } = mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-13' }, { status: 201 }),
      });
      renderAt(<ExpenseForm />, newRoute);

      await userEvent.type(await screen.findByLabelText('What for'), 'Test 50đ');
      await userEvent.type(screen.getByLabelText('Amount'), '50');
      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

      const keepBtn = await screen.findByTestId('small-amount-keep');
      await userEvent.click(keepBtn);

      await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
      const postBody = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
      expect(postBody.amount).toBe(50);
    });
  });

  describe('5. Save stays enabled and focuses first invalid field on submit', () => {
    it('keeps Save enabled on empty form, shows title error and focuses Title first, then Amount', async () => {
      const { calls } = mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-14' }, { status: 201 }),
      });
      renderAt(<ExpenseForm />, newRoute);

      const submitBtn = await screen.findByRole('button', { name: 'Add expense' });
      expect(submitBtn).toBeEnabled();

      // Move focus away from Title, then submit empty form -> focuses Title and shows inline error
      await userEvent.click(screen.getByLabelText('Amount'));
      await userEvent.click(submitBtn);
      expect(screen.getByText('Enter a title')).toBeInTheDocument();
      expect(screen.getByLabelText('What for')).toHaveFocus();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);

      // Fill Title, leave Amount empty -> focuses Amount and shows inline amount error
      await userEvent.type(screen.getByLabelText('What for'), 'Bữa trưa');
      await userEvent.click(submitBtn);
      expect(screen.getByText('Enter an amount like 180.000, 50k or 1,5tr.')).toBeInTheDocument();
      expect(screen.getByLabelText('Amount')).toHaveFocus();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });

    it('keeps Save disabled while the on-screen split message says the amounts do not add up', async () => {
      const { calls } = mockApi({
        'GET /api/trips/t-1': tripView(),
        'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-15' }, { status: 201 }),
      });
      renderAt(<ExpenseForm />, newRoute);

      await userEvent.type(await screen.findByLabelText('What for'), 'Lẩu');
      await userEvent.type(screen.getByLabelText('Amount'), '100.000');
      await userEvent.click(screen.getByRole('radio', { name: 'Exact amounts' }));
      await userEvent.type(screen.getByLabelText('Amount for Minh'), '80.000');
      await userEvent.type(screen.getByLabelText('Amount for An'), '30.000');

      const submitBtn = screen.getByRole('button', { name: 'Add expense' });
      expect(submitBtn).toBeDisabled();
      expect(screen.getByText(/over$/)).toBeInTheDocument();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });
  });
});
