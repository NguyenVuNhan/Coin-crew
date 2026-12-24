import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ActivityItem, ExpenseFxMeta, ExpenseHistoryItem, ExpenseView, TripView } from '@cc/core';
import type { ExpensePayView } from '@cc/core-groups';
import { t } from '../../copy';
import { Amount } from '@cc/web-ui/components/Amount';
import { activityLine } from '@cc/web-util/activityText';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseRow } from '../ExpenseRow';
import { ExpenseDetails } from '../ExpenseDetails';
import { ExpenseHistoryList } from '../ExpenseHistoryList';
import { ApprovalItem } from '../ApprovalsCard';
import { ExpensePay } from '../../screens/ExpensePay';
import { billFxMeta, expenseBillText } from '../../lib/remind';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 185 CNY whose VND came from the bank total: the VND is exact. */
const BANK: ExpenseFxMeta = {
  currency: 'CNY',
  amount: 18500,
  rate: 3613.243243,
  rateMode: 'total',
  rateSource: 'manual',
  shares: [
    { participantId: PIDS.M, amount: 6167 },
    { participantId: PIDS.A, amount: 6167 },
    { participantId: PIDS.B, amount: 6166 },
  ],
};
/** The same bill converted at a typed rate: the VND is an estimate. */
const RATE: ExpenseFxMeta = { ...BANK, rate: 3613.24, rateMode: 'rate' };

const expense = (fx: ExpenseFxMeta): ExpenseView => ({
  id: 'e-fx',
  description: 'Lẩu Trùng Khánh',
  amount: 668450,
  spentOn: '2026-10-12',
  payerId: PIDS.M,
  mode: 'equal',
  status: 'approved',
  rejectReason: null,
  disabledByName: null,
  createdById: PIDS.M,
  shares: [
    { participantId: PIDS.M, amount: 222817, inputValue: 1 },
    { participantId: PIDS.A, amount: 222817, inputValue: 1 },
    { participantId: PIDS.B, amount: 222816, inputValue: 1 },
  ],
  meta: { fx },
});

const withFx = (e: ExpenseView, overrides: Partial<TripView> = {}): TripView => {
  const base = tripView();
  return { ...base, expenses: [e, ...base.expenses], ...overrides };
};

const detailsRoute = { route: '/t/t-1/expenses/e-fx', path: '/t/:tripId/expenses/:expenseId' };

describe('Amount currencyDisplay', () => {
  it('shows the ISO code when asked, the symbol by default', () => {
    const { unmount } = render(<Amount value={6167} currency="CNY" currencyDisplay="code" />);
    expect(screen.getByText('61,67 CNY')).toHaveClass('tabular-nums');
    unmount();
    render(<Amount value={6167} currency="CNY" />);
    expect(screen.getByText('61,67 ¥')).toBeInTheDocument();
  });
});

describe('ExpenseRow: codes and exact VND', () => {
  it('a bank-total expense shows the share by code and the VND without ≈', () => {
    const e = expense(BANK);
    renderAt(<ExpenseRow expense={e} view={withFx(e)} />);
    const right = document.querySelector('.fsl-expense-row__right') as HTMLElement;
    const amounts = within(right).getAllByText(/./, { selector: '.fsl-amount' });
    expect(amounts[0]).toHaveTextContent('61,67 CNY');
    expect(amounts[1]).toHaveTextContent(/^222\.817₫$/);
    expect(screen.getByText(/You paid 185,00 CNY \(668\.450₫\)/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('¥');
  });

  it('a rate-mode expense keeps ≈', () => {
    const e = expense(RATE);
    renderAt(<ExpenseRow expense={e} view={withFx(e)} />);
    expect(screen.getByText('≈ 222.817₫')).toBeInTheDocument();
    expect(screen.getByText(/You paid 185,00 CNY \(≈ 668\.450₫\)/)).toBeInTheDocument();
  });

  it('a rounded VND line stays ≈ even from a bank total', () => {
    const e = expense(BANK);
    const base = withFx(e);
    renderAt(<ExpenseRow expense={e} view={{ ...base, trip: { ...base.trip, roundTransfers: true } }} />);
    expect(screen.getByText('≈ 223.000₫')).toBeInTheDocument();
  });
});

describe('ExpenseDetails: codes and exact VND', () => {
  it('a bank-total expense reads exact everywhere and by code', () => {
    mockApi({});
    const e = expense(BANK);
    renderAt(<ExpenseDetails view={withFx(e)} expenseId="e-fx" onClose={() => {}} />, detailsRoute);
    expect(screen.getByText('185,00 CNY')).toBeInTheDocument();
    expect(screen.getByText('668.450₫')).toBeInTheDocument();
    const shares = document.querySelector('.fsl-details__shares') as HTMLElement;
    expect(within(shares).getAllByText('61,67 CNY')).toHaveLength(2);
    expect(within(shares).getAllByText('222.817₫')).toHaveLength(2);
    expect(within(shares).queryByText(/≈/)).toBeNull();
  });

  it('a rate-mode expense keeps ≈', () => {
    mockApi({});
    const e = expense(RATE);
    renderAt(<ExpenseDetails view={withFx(e)} expenseId="e-fx" onClose={() => {}} />, detailsRoute);
    expect(screen.getByText('≈ 668.450₫')).toBeInTheDocument();
  });
});

describe('ExpenseHistoryList: codes and exact VND', () => {
  const version = (fx: ExpenseFxMeta): ExpenseHistoryItem => ({
    id: 'h-1',
    description: 'Lẩu Trùng Khánh',
    amount: 668450,
    spentOn: '2026-10-12',
    payerId: PIDS.M,
    mode: 'equal',
    createdById: PIDS.M,
    createdAt: '2026-10-12T10:00',
    shares: expense(fx).shares,
    meta: { fx },
  });

  it('a bank-total version reads exact, by code', () => {
    const e = { ...expense(BANK), history: [version(BANK)] };
    renderAt(<ExpenseHistoryList view={withFx(e)} expense={e} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('185,00 CNY')).toBeInTheDocument();
    expect(within(item).getByText('668.450₫')).toBeInTheDocument();
    expect(item).toHaveTextContent('61,67 CNY');
  });

  it('a rate-mode version keeps ≈', () => {
    const e = { ...expense(RATE), history: [version(RATE)] };
    renderAt(<ExpenseHistoryList view={withFx(e)} expense={e} />);
    expect(within(screen.getByRole('listitem')).getByText('≈ 668.450₫')).toBeInTheDocument();
  });
});

describe('ApprovalItem: codes and exact VND', () => {
  it('names the foreign total by code; a bank total has no ≈ before the VND', () => {
    const pending = { ...expense(BANK), status: 'pending' as const, createdById: PIDS.C };
    const view = withFx(pending, { approvals: [{ kind: 'expense', expenseId: 'e-fx' }] });
    renderAt(<ApprovalItem view={view} approval={{ kind: 'expense', expenseId: 'e-fx' }} />);
    const sub = document.querySelector('.fsl-approval__sub') as HTMLElement;
    expect(sub).toHaveTextContent('185,00 CNY (668.450₫, 1 CNY ≈ 3.613,24₫)');
  });

  it('a rate-mode approval keeps ≈', () => {
    const pending = { ...expense(RATE), status: 'pending' as const, createdById: PIDS.C };
    const view = withFx(pending, { approvals: [{ kind: 'expense', expenseId: 'e-fx' }] });
    renderAt(<ApprovalItem view={view} approval={{ kind: 'expense', expenseId: 'e-fx' }} />);
    expect(document.querySelector('.fsl-approval__sub')).toHaveTextContent('185,00 CNY (≈ 668.450₫');
  });
});

describe('ExpensePay on a foreign expense', () => {
  const payView = (row: Partial<ExpensePayView['row']>, paid: ExpensePayView['paid'] = []): ExpensePayView => ({
    expense: {
      id: 'e-fx',
      description: 'Lẩu Trùng Khánh',
      spentOn: '2026-10-12',
      amount: 668450,
      fx: { currency: 'CNY', amount: 18500, rate: BANK.rate, shareAmount: 6167 },
    },
    payer: { id: PIDS.M, name: 'Minh' },
    row: { participantId: PIDS.A, name: 'An', isMember: false, slots: 1, share: 222817, remaining: 222817, tiles: [], ...row },
    viewer: 'self',
    paid,
    pay: null,
  });

  const open = (v: ExpensePayView, fx: ExpenseFxMeta = BANK) => {
    mockApi({
      'GET /api/trips/t-1': withFx(expense(fx)),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/trips/t-1/expenses/e-fx/pay': v,
    });
    renderAt(<ExpensePay />, { route: '/t/t-1/expenses/e-fx/pay', path: '/t/:tripId/expenses/:expenseId/pay' });
  };

  it('names the share once, by code, with its VND (exact from a bank total)', async () => {
    open(payView({}));
    const receipt = await screen.findByTestId('expense-pay-fx');
    expect(receipt).toHaveTextContent('Original bill: 185,00 CNY · rate 1 CNY ≈ 3.613,24₫');
    expect(screen.getAllByText(/An's share/)).toHaveLength(1);
    expect(screen.getByText("An's share: 61,67 CNY = 222.817₫")).toBeInTheDocument();
    expect(document.querySelector('.fsl-expense-pay__left-note')).toBeNull();
    expect(document.body.textContent).not.toContain('¥');
  });

  it('a rate-mode share reads ≈', async () => {
    open(payView({}), RATE);
    expect(await screen.findByText("An's share: 61,67 CNY ≈ 222.817₫")).toBeInTheDocument();
  });

  it('explains a payable lowered by what was already paid', async () => {
    open(
      payView({ remaining: 108000 }, [
        { paymentId: 'p1', amount: 114817, status: 'confirmed', paidBy: 'self', notArrived: false },
      ]),
    );
    expect(await screen.findByText('Left to pay 108.000₫ after the 114.817₫ already paid')).toBeInTheDocument();
  });

  it('explains a payable lowered by other debts with the payer', async () => {
    open(payView({ remaining: 100000 }));
    expect(
      await screen.findByText('Left to pay 100.000₫ after evening out other debts with Minh in this group'),
    ).toBeInTheDocument();
  });

  it('the bill sheet keeps the original bill line', async () => {
    open(payView({}));
    await userEvent.click(await screen.findByRole('button', { name: 'View the bill' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Original bill: 185,00 CNY · rate 1 CNY ≈ 3.613,24₫')).toBeInTheDocument();
  });
});

describe('share and activity text by code', () => {
  it('billFxMeta and expenseBillText name the currency by code', () => {
    const fx = { currency: 'CNY' as const, amount: 18500, rate: BANK.rate };
    expect(billFxMeta('en', fx)).toBe('Original bill: 185,00 CNY · rate 1 CNY ≈ 3.613,24₫');
    const text = expenseBillText('en', { description: 'Lẩu', total: 668450, shares: [{ name: 'An', amount: 222817 }], link: 'L', fx });
    expect(text).toContain('185,00 CNY');
    expect(text).not.toContain('¥');
  });

  it('activityLine names the currency by code', () => {
    const item = {
      id: 'a1',
      action: 'expense_added',
      actorName: 'Chi',
      details: { description: 'Hotpot', amount: 668450, fxCurrency: 'JPY', fxAmount: 1200 },
      createdAt: '2026-12-01T10:00:00Z',
    } as unknown as ActivityItem;
    const line = activityLine(item, undefined, t);
    expect(line).toContain('1.200 JPY');
    expect(line).not.toContain('¥');
  });
});
