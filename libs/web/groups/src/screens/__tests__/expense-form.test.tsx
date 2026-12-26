import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mockMedia } from '@cc/web-shared/test/media';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes, useNavigationType } from 'react-router';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { guestChiView, tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';
import { toEntryValue, fromEntryValue } from '@cc/web-util/splitInput';

/** The group form shows its typed Amount field on a PC; phones get the keypad (tests in group-b9-keypad). */
beforeEach(() => {
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };
const editRoute = { route: '/t/t-1/expenses/e-5/edit', path: '/t/:tripId/expenses/:expenseId/edit' };
const rowOf = (name: string) => screen.getByTestId(`split-row-${name}`);
/** Takes someone off the expense the way a person does: through the Split between sheet. */
async function untick(name: string) {
  await userEvent.click(screen.getByRole('button', { name: /^Split between/ }));
  await userEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
}

describe('splitInput', () => {
  it('turns what people type into entry values', () => {
    expect(toEntryValue('percent', '33.33')).toBe(3333);
    expect(toEntryValue('percent', '33,33')).toBe(3333);
    expect(toEntryValue('shares', '1.5')).toBe(150);
    expect(toEntryValue('shares', '2')).toBe(200);
    expect(toEntryValue('amounts', '50k')).toBe(50000);
    expect(toEntryValue('adjust', '-20.000')).toBe(-20000);
    expect(toEntryValue('adjust', '0')).toBe(0);
    expect(toEntryValue('percent', 'abc')).toBeNull();
  });
  it('and back for editing', () => {
    expect(fromEntryValue('percent', 3333)).toBe('33.33');
    expect(fromEntryValue('shares', 150)).toBe('1.5');
    expect(fromEntryValue('amounts', 50000)).toBe('50.000');
    expect(fromEntryValue('adjust', -20000)).toBe('-20.000');
  });
});

describe('ExpenseForm', () => {
  it('splits equally between everyone ticked', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '180.000');
    for (const name of ['Minh', 'An', 'Bình', 'Chi']) expect(within(rowOf(name)).getByText('45.000₫')).toBeInTheDocument();
  });

  it('displays rounded thousand in split row share preview when roundTransfers is true for equal split', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView({ trip: { ...tripView().trip, roundTransfers: true } }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await untick('Chi');
    // 100.000 split 3 ways -> 33.334₫ and 33.333₫ raw -> both round to 33.000₫
    for (const name of ['Minh', 'An', 'Bình']) {
      expect(within(rowOf(name)).getByText('33.000₫')).toBeInTheDocument();
    }
  });

  it('preserves exact typed amounts in amounts mode even when roundTransfers is true', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView({ trip: { ...tripView().trip, roundTransfers: true } }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Exact amounts' }));
    await userEvent.type(screen.getByLabelText('Amount for Minh'), '33.333');
    await userEvent.type(screen.getByLabelText('Amount for An'), '33.333');
    await userEvent.type(screen.getByLabelText('Amount for Bình'), '33.334');
    expect(within(rowOf('Minh')).getByText('33.333₫')).toBeInTheDocument();
  });

  it('understands 1,5tr', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '1,5tr');
    expect(screen.getAllByText('1.500.000₫').length).toBeGreaterThan(0);
  });

  it('exact amounts that do not add up block saving', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('What for'), 'Lẩu');
    await userEvent.type(screen.getByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Exact amounts' }));
    // Blank boxes share what is left, so only typing more than the total fails to add up.
    await userEvent.type(screen.getByLabelText('Amount for Minh'), '80.000');
    await userEvent.type(screen.getByLabelText('Amount for An'), '30.000');
    expect(screen.getByText("The amounts don't add up to the total.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
  });

  it('a guest sends for approval and the body is what the API expects', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': guestChiView(),
      'POST /api/trips/t-1/expenses': () => Response.json({ expenseId: 'e-9' }, { status: 201 }),
    });
    renderAt(<ExpenseForm />, newRoute);
    expect(await screen.findByText('A group member checks it before it counts.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What for'), 'Bánh tráng nướng, chợ đêm');
    await userEvent.type(screen.getByLabelText('Amount'), '180k');
    expect(screen.getByLabelText('Paid by')).toHaveTextContent('Chi');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toMatchObject({ description: 'Bánh tráng nướng, chợ đêm', amount: 180000, payerId: PIDS.C, mode: 'equal' });
    expect(body.spentOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.entries).toEqual([PIDS.M, PIDS.A, PIDS.B, PIDS.C].map((participantId) => ({ participantId, value: 1 })));
  });

  it('unticking someone leaves them out', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '90.000');
    await untick('Bình');
    expect(within(rowOf('Minh')).getByText('30.000₫')).toBeInTheDocument();
    expect(screen.queryByTestId('split-row-Bình')).toBeNull();
  });

  it('edit mode fills the form and saves with PATCH', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': guestChiView(),
      'PATCH /api/trips/t-1/expenses/e-5': null,
    });
    renderAt(<ExpenseForm />, editRoute);
    expect(await screen.findByLabelText('What for')).toHaveValue('Bánh tráng nướng, chợ đêm');
    expect(screen.getByLabelText('Amount')).toHaveValue('180.000');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
  });
  it('the split modes are named icons', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    const group = await screen.findByRole('radiogroup', { name: 'Split' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['Equally', 'Exact amounts', 'Percent', 'Shares', 'Adjust']);
    expect(radios.map((r) => r.getAttribute('title'))).toEqual(['Equally', 'Exact amounts', 'Percent', 'Shares', 'Adjust']);
    expect(within(group).getByRole('radio', { name: 'Equally' })).toBeChecked();
  });

  it("shows each person's share as you type", async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '180.000');
    expect(screen.getByText('Split equally · 4 people · 45.000₫ each')).toBeInTheDocument();
    expect(screen.getAllByText('45.000₫')).toHaveLength(4);
    await untick('Bình');
    expect(screen.getByText('Split equally · 3 people · 60.000₫ each')).toBeInTheDocument();
  });

  it('says about when an equal split leaves a few dong over', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await untick('Chi');
    expect(screen.getByText('Split equally · 3 people · about 33.333₫ each')).toBeInTheDocument();
  });

  it('percent shows each amount as you type and what is left', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Percent' }));
    // Nothing typed yet: every blank box shares the whole 100%.
    expect(screen.getByText('By percent · 4 people · 4 share the 100% left')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Percent for Minh'), '60');
    expect(within(rowOf('Minh')).getByText('60.000₫')).toBeInTheDocument();
    expect(screen.getByText('By percent · 4 people · 3 share the 40% left')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Percent for An'), '40');
    expect(within(rowOf('Minh')).getByText('60.000₫')).toBeInTheDocument();
    expect(within(rowOf('An')).getByText('40.000₫')).toBeInTheDocument();
    expect(screen.getByText('By percent · 4 people · 2 owe nothing')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Percent for An'));
    await userEvent.type(screen.getByLabelText('Percent for An'), '50');
    expect(within(rowOf('An')).getByText('50.000₫')).toBeInTheDocument();
    expect(screen.getByText('By percent · 4 people · 10% over')).toBeInTheDocument();
  });

  it('rounds a percent share to whole dong while you type', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '1.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Percent' }));
    await userEvent.type(screen.getByLabelText('Percent for Minh'), '33,33');
    expect(screen.getByText('By percent · 4 people · 3 share the 66.67% left')).toBeInTheDocument();
    // While the split does not work out (here: over 100%), a typed percentage is its part of the total, rounded.
    await userEvent.type(screen.getByLabelText('Percent for An'), '70');
    expect(within(rowOf('Minh')).getByText('333₫')).toBeInTheDocument();
    expect(screen.getByText('By percent · 4 people · 3.33% over')).toBeInTheDocument();
  });

  it('exact amounts say what is left to assign, then balance', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Exact amounts' }));
    expect(screen.getByText('Exact amounts · 4 people · 4 share 100.000₫ left')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Amount for Minh'), '50.000');
    expect(within(rowOf('Minh')).getByText('50.000₫')).toBeInTheDocument();
    expect(screen.getByText('Exact amounts · 4 people · 3 share 50.000₫ left')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Amount for An'), '50.000');
    expect(screen.getByText('Exact amounts · 4 people · 2 owe nothing')).toBeInTheDocument();
    // No "What for" yet: Save stays enabled and points at the field when tapped (GR-4).
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeEnabled();
    await userEvent.type(screen.getByLabelText('Amount for Bình'), '10.000');
    expect(screen.getByText('Exact amounts · 4 people · 10.000₫ over')).toBeInTheDocument();
    expect(within(rowOf('Bình')).getByText('10.000₫')).toBeInTheDocument();
  });

  it('shares and adjust name the mode and count everyone ticked', async () => {
    mockApi({ 'GET /api/trips/t-1': tripView() });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '100.000');
    await userEvent.click(screen.getByRole('radio', { name: 'Shares' }));
    expect(screen.getByText('By shares · 4 people')).toBeInTheDocument();
    for (const name of ['Minh', 'An', 'Bình', 'Chi']) expect(within(rowOf(name)).getByText('25.000₫')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Adjust' }));
    expect(screen.getByText('Equal split with adjustments · 4 people')).toBeInTheDocument();
  });

  it("someone else's expense cannot be edited", async () => {
    mockApi({ 'GET /api/trips/t-1': { ...guestChiView(), me: tripView().me } });
    renderAt(<ExpenseForm />, editRoute);
    expect(await screen.findByText('Only the person who added this expense can edit it.')).toBeInTheDocument();
    expect(screen.queryByLabelText('What for')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    const backs = screen.getAllByRole('button', { name: 'Back' });
    await userEvent.click(backs[backs.length - 1]!);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
  });

  describe('after saving', () => {
    function Harness() {
      const navType = useNavigationType();
      return (
        <>
          <Routes>
            <Route path="/t/:tripId/expenses/:expenseId/edit" element={<ExpenseForm />} />
            <Route path="/t/:tripId/expenses/:expenseId" element={<Link to="/t/t-1/expenses/e-5/edit">Edit it</Link>} />
            <Route path="/t/:tripId" element={<p>The trip</p>} />
          </Routes>
          <div data-testid="nav-type">{navType}</div>
        </>
      );
    }

    it('an edit opened from the details goes back to them instead of adding an entry', async () => {
      const { calls } = mockApi({ 'GET /api/trips/t-1': guestChiView(), 'PATCH /api/trips/t-1/expenses/e-5': null });
      renderAt(<Harness />, { route: '/t/t-1/expenses/e-5' });
      await userEvent.click(await screen.findByRole('link', { name: 'Edit it' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1\/expenses\/e-5$/));
      expect(screen.getByTestId('nav-type')).toHaveTextContent('POP');
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true);
    });

    it('a form opened from a link replaces itself with the trip', async () => {
      mockApi({ 'GET /api/trips/t-1': guestChiView(), 'PATCH /api/trips/t-1/expenses/e-5': null });
      renderAt(<Harness />, { route: editRoute.route });
      await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/t\/t-1$/));
      expect(screen.getByTestId('nav-type')).toHaveTextContent('REPLACE');
    });
  });
});
