import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { ExpenseFxMeta, ExpenseHistoryItem, ExpenseView, TripView } from '@cc/core';
import type { ExpensePayView } from '@cc/core-groups';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseRow } from '../ExpenseRow';
import { ExpenseDetails } from '../ExpenseDetails';
import { ExpenseHistoryList } from '../ExpenseHistoryList';
import { ApprovalItem } from '../ApprovalsCard';
import { ExpensePay } from '../../screens/ExpensePay';
import { expenseBillText } from '../../lib/remind';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 185 CNY paid by Minh, split three ways; the rate came from a bank total, so the VND reads exact (no "≈") while the rounded rate keeps "≈". */
const FX: ExpenseFxMeta = {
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

const hotpot: ExpenseView = {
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
  meta: { fx: FX },
};

const withFx = (overrides: Partial<TripView> = {}, expense: ExpenseView = hotpot): TripView => {
  const base = tripView();
  return { ...base, expenses: [expense, ...base.expenses], ...overrides };
};

describe('ExpenseRow on a foreign expense', () => {
  it('puts my share in the paid currency first, the VND under it, and the foreign total in the payer line', () => {
    const view = withFx();
    renderAt(<ExpenseRow expense={hotpot} view={view} />);
    const right = document.querySelector('.fsl-expense-row__right') as HTMLElement;
    const amounts = within(right).getAllByText(/./, { selector: '.fsl-amount' });
    expect(amounts[0]).toHaveTextContent('61,67 CNY');
    expect(amounts[0]).toHaveClass('tabular-nums');
    expect(amounts[1]).toHaveTextContent('222.817₫');
    expect(screen.getByText(/You paid 185,00 CNY \(668\.450₫\)/)).toBeInTheDocument();
  });

  it('rounds only the VND line when the group rounds transfers', () => {
    const base = withFx();
    const view = { ...base, trip: { ...base.trip, roundTransfers: true } };
    renderAt(<ExpenseRow expense={hotpot} view={view} />);
    expect(screen.getByText('61,67 CNY')).toBeInTheDocument();
    expect(screen.getByText('≈ 223.000₫')).toBeInTheDocument();
  });

  it('a VND expense renders as before', () => {
    const view = tripView();
    const e = view.expenses.find((x) => x.id === 'e-1')!;
    renderAt(<ExpenseRow expense={e} view={view} />);
    expect(screen.getByText('800.000₫')).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).toBeNull();
  });
});

describe('ExpenseDetails on a foreign expense', () => {
  it('shows the foreign total, the VND under it, the rate fact and stacked shares', () => {
    mockApi({});
    const view = withFx();
    renderAt(<ExpenseDetails view={view} expenseId="e-fx" onClose={() => {}} />, {
      route: '/t/t-1/expenses/e-fx',
      path: '/t/:tripId/expenses/:expenseId',
    });
    expect(screen.getByText('185,00 CNY')).toBeInTheDocument();
    expect(screen.getAllByText('668.450₫').length).toBeGreaterThan(0);
    expect(screen.queryByText('≈ 668.450₫')).toBeNull();
    const facts = document.querySelector('.fsl-details__facts') as HTMLElement;
    expect(within(facts).getByText('Rate')).toBeInTheDocument();
    expect(within(facts).getByText('1 CNY ≈ 3.613,24₫')).toBeInTheDocument();
    const shares = document.querySelector('.fsl-details__shares') as HTMLElement;
    expect(within(shares).getAllByText('61,67 CNY')).toHaveLength(2);
    expect(within(shares).getByText('61,66 CNY')).toBeInTheDocument();
    expect(within(shares).getAllByText('222.817₫')).toHaveLength(2);
    expect(within(shares).getByText('222.816₫')).toBeInTheDocument();
  });

  it('a whole-number rate reads "="', () => {
    mockApi({});
    const e = { ...hotpot, amount: 666000, meta: { fx: { ...FX, rate: 3600, rateMode: 'rate' as const } } };
    renderAt(<ExpenseDetails view={withFx({}, e)} expenseId="e-fx" onClose={() => {}} />, {
      route: '/t/t-1/expenses/e-fx',
      path: '/t/:tripId/expenses/:expenseId',
    });
    expect(screen.getByText('1 CNY = 3.600₫')).toBeInTheDocument();
  });
});

describe('ExpenseHistoryList with fx', () => {
  const version = (extra: Partial<ExpenseHistoryItem>): ExpenseHistoryItem => ({
    id: 'h-1',
    description: hotpot.description,
    amount: hotpot.amount,
    spentOn: hotpot.spentOn,
    payerId: hotpot.payerId,
    mode: 'equal',
    createdById: PIDS.M,
    createdAt: '2026-10-12T10:00',
    shares: hotpot.shares.map((s) => ({ ...s, inputValue: 1 })),
    meta: { fx: FX },
    ...extra,
  });

  it('a version with the same VND but another rate is a different state (roll back shows)', () => {
    const other = version({ meta: { fx: { ...FX, rate: 3613.24, rateMode: 'rate' } } });
    const e = { ...hotpot, history: [other] };
    renderAt(<ExpenseHistoryList view={withFx({}, e)} expense={e} />);
    expect(screen.getByRole('button', { name: 'Roll back to this update' })).toBeInTheDocument();
  });

  it('an identical version hides roll back and shows foreign + exact VND', () => {
    const e = { ...hotpot, history: [version({})] };
    renderAt(<ExpenseHistoryList view={withFx({}, e)} expense={e} />);
    expect(screen.queryByRole('button', { name: 'Roll back to this update' })).toBeNull();
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('185,00 CNY')).toBeInTheDocument();
    expect(within(item).getByText('668.450₫')).toBeInTheDocument();
  });
});

describe('ExpenseApproval with fx', () => {
  it('names the foreign total, the VND and the rate', () => {
    const pending = { ...hotpot, status: 'pending' as const, createdById: PIDS.C };
    const view = withFx({ approvals: [{ kind: 'expense', expenseId: 'e-fx' }] }, pending);
    renderAt(<ApprovalItem view={view} approval={{ kind: 'expense', expenseId: 'e-fx' }} />);
    const sub = document.querySelector('.fsl-approval__sub') as HTMLElement;
    expect(sub).toHaveTextContent('185,00 CNY');
    expect(sub).toHaveTextContent('(668.450₫');
    expect(sub).toHaveTextContent('1 CNY ≈ 3.613,24₫');
  });
});

describe('ExpensePay and the bill text with fx', () => {
  const payView: ExpensePayView = {
    expense: {
      id: 'e-fx',
      description: hotpot.description,
      spentOn: hotpot.spentOn,
      amount: hotpot.amount,
      fx: { currency: 'CNY', amount: 18500, rate: FX.rate, shareAmount: 6167 },
    },
    payer: { id: PIDS.M, name: 'Minh' },
    row: { participantId: PIDS.A, name: 'An', isMember: false, slots: 1, share: 222817, remaining: 222817, tiles: [] },
    viewer: 'self',
    paid: [],
    pay: null,
  };

  it('keeps the VND payable primary and adds the receipt as context', async () => {
    mockApi({
      'GET /api/trips/t-1': withFx(),
      'GET /api/trips/t-1/version': { version: 3 },
      'GET /api/trips/t-1/expenses/e-fx/pay': payView,
    });
    renderAt(<ExpensePay />, { route: '/t/t-1/expenses/e-fx/pay', path: '/t/:tripId/expenses/:expenseId/pay' });
    const receipt = await screen.findByTestId('expense-pay-fx');
    expect(receipt).toHaveTextContent('185,00 CNY');
    expect(document.body).toHaveTextContent(/61,67 CNY = 222\.817₫/);
    expect(receipt).toHaveTextContent('1 CNY ≈ 3.613,24₫');
    expect(screen.getByText('222.817₫')).toBeInTheDocument();
  });

  it('expenseBillText notes the foreign bill and rate', () => {
    const text = expenseBillText('en', {
      description: 'Lẩu',
      total: 668450,
      shares: [{ name: 'An', amount: 222817 }],
      link: 'https://x/l',
      fx: { currency: 'CNY', amount: 18500, rate: FX.rate },
    });
    expect(text).toContain('668.450₫');
    expect(text).toContain('185,00 CNY');
    expect(text).toContain('1 CNY ≈ 3.613,24₫');
    expect(text.endsWith('https://x/l')).toBe(true);
  });

  it('expenseBillText without fx is unchanged', () => {
    const text = expenseBillText('en', { description: 'Lẩu', total: 600000, shares: [{ name: 'An', amount: 300000 }], link: 'L' });
    expect(text).not.toContain('¥');
  });
});
