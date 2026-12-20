import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoryView, ContractLoanView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '../../components/UndoSnackbarHost';

function renderVi(route: string) {
  const res = renderAt(<App />, { route });
  act(() => {
    setLang('vi');
  });
  return res;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

function wallet(
  id: string,
  name: string,
  kind: WalletDetailView['kind'],
  savingGoal: WalletDetailView['savingGoal'] = null,
): WalletDetailView {
  return {
    id,
    name,
    currency: 'VND',
    balance: 10_000_000,
    isDefault: false,
    kind,
    startAmount: 10_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 10_000_000,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
    savingGoal,
  };
}

const wallets: WalletDetailView[] = [
  wallet('w-bank', 'Ví ngân hàng', 'everyday'),
  wallet('w-save', 'Tiết kiệm nhà', 'saving'),
];

const borrowCategory: CategoryView = {
  id: 'cat-borrow',
  parentId: null,
  type: 'income',
  name: 'Đi vay',
  icon: 'banknote',
  hidden: false,
  sortOrder: 1,
  systemKey: 'borrow',
};

const loan: ContractLoanView = {
  id: 'loan-main',
  name: 'Vay mua xe',
  lender: 'Techcombank',
  principal: 50_000_000,
  totalDisbursed: 50_000_000,
  disbursements: [],
  startDate: '2026-12-01',
  endDate: '2028-12-01',
  interest: { kind: 'monthly', day: 15 },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: true,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: 'w-bank',
  archivedAt: null,
  rates: [{ id: 'r-1', fromDate: '2026-12-01', partAMicro: 70_000, partBMicro: 25_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 50_000_000,
    interestAccrued: 0,
    interestOverdue: 0,
    lastInterestDate: null,
    nextInterestDate: '2027-01-15',
    nextInterestEstimate: 0,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  upcoming: [],
  schedule: [],
  payments: [],
  endLump: null,
};

function setup(opts?: {
  onCreateLoan?: (b: unknown) => void;
  onCreateEntry?: (b: unknown) => void;
  failEntry?: boolean;
}) {
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () =>
      Response.json({ categories: [borrowCategory], recentIds: [] }),
    'GET /api/me/personal/loans': () => Response.json({ loans: [loan] }),
    'GET /api/me/personal/loans/loan-main': () => Response.json({ loan }),
    'GET /api/me/personal/loans/planner': () =>
      Response.json({ incomeEstimate: { amount: 0, months: [] }, paydayDay: 1, loans: [] }),
    'GET /api/me/personal/loans/funds/w-bank': () =>
      Response.json({ coverMonths: 12, stressMicro: 20_000, cover: 0, target: 0, have: 0, nextBill: null }),
    'GET /api/me/personal/loans/funds/w-save': () =>
      Response.json({ coverMonths: 12, stressMicro: 20_000, cover: 0, target: 0, have: 0, nextBill: null }),
    'GET /api/me/personal/tags': () => Response.json({ tags: [] }),
    'POST /api/me/personal/loans': (init?: RequestInit) => {
      opts?.onCreateLoan?.(JSON.parse(String(init?.body ?? '{}')));
      return Response.json({ loan }, { status: 201 });
    },
    'POST /api/me/personal/transactions': (init?: RequestInit) => {
      opts?.onCreateEntry?.(JSON.parse(String(init?.body ?? '{}')));
      if (opts?.failEntry) {
        return Response.json({ error: 'entry failed' }, { status: 500 });
      }
      return Response.json({ entries: [] }, { status: 201 });
    },
  });
}

async function fillRemainingRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByTestId('loan-form-name'), 'Vay mua xe');
  await user.type(screen.getByTestId('loan-form-end-date'), '2028-12-01');
  await user.type(screen.getByLabelText('Ngày trả lãi'), '15');
  await user.type(screen.getByTestId('loan-form-rate-a'), '7.0');
  await user.type(screen.getByTestId('loan-form-rate-b'), '2.5');
}

describe('LoanFormScreen disbursement handover', () => {
  it('prefills from query params and creates both loan and borrow income entry on save', async () => {
    const user = userEvent.setup();
    const loansCreated: unknown[] = [];
    const entriesCreated: unknown[] = [];
    setup({
      onCreateLoan: (b) => loansCreated.push(b),
      onCreateEntry: (b) => entriesCreated.push(b),
    });

    renderVi('/loans/new?amount=50000000&date=2026-12-01&wallet=w-bank&disburse=1');

    await waitFor(() =>
      expect(screen.getByTestId('loan-form-fund-wallet')).toHaveTextContent('Ví ngân hàng'),
    );

    const principalInput = within(screen.getByTestId('loan-form-principal')).getByRole('textbox');
    expect(principalInput).toHaveValue('50000000');
    expect(screen.getByTestId('loan-form-start-date')).toHaveValue('2026-12-01');

    const disburseSwitch = screen.getByTestId('loan-disburse-switch');
    expect(disburseSwitch).toHaveAttribute('aria-checked', 'true');

    await fillRemainingRequired(user);
    await user.click(screen.getByTestId('loan-form-save'));

    await waitFor(() => expect(loansCreated).toHaveLength(1));
    await waitFor(() => expect(entriesCreated).toHaveLength(1));

    expect(entriesCreated[0]).toEqual({
      type: 'income',
      walletId: 'w-bank',
      amount: 50_000_000,
      categoryId: 'cat-borrow',
      date: '2026-12-01',
      note: 'Vay mua xe',
      tags: [],
      excludeFromReports: false,
    });

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/loans/loan-main'),
    );
  });

  it('plain /loans/new has switch off and does not POST transactions', async () => {
    const user = userEvent.setup();
    const loansCreated: unknown[] = [];
    const entriesCreated: unknown[] = [];
    setup({
      onCreateLoan: (b) => loansCreated.push(b),
      onCreateEntry: (b) => entriesCreated.push(b),
    });

    renderVi('/loans/new');

    await user.type(await screen.findByTestId('loan-form-name'), 'Vay mua xe');
    const principalInput = within(screen.getByTestId('loan-form-principal')).getByRole('textbox');
    await user.type(principalInput, '50000000');
    const startInput = screen.getByTestId('loan-form-start-date');
    await user.clear(startInput);
    await user.type(startInput, '2026-12-01');
    await user.type(screen.getByTestId('loan-form-end-date'), '2028-12-01');
    await user.type(screen.getByLabelText('Ngày trả lãi'), '15');
    await user.type(screen.getByTestId('loan-form-rate-a'), '7.0');
    await user.type(screen.getByTestId('loan-form-rate-b'), '2.5');

    expect(screen.queryByTestId('loan-disburse-switch')).toBeNull();

    await user.click(screen.getByTestId('loan-form-save'));

    await waitFor(() => expect(loansCreated).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/loans/loan-main'),
    );
    expect(entriesCreated).toHaveLength(0);
  });

  it('still navigates to the loan page if the entry POST fails', async () => {
    const user = userEvent.setup();
    const loansCreated: unknown[] = [];
    const entriesCreated: unknown[] = [];
    setup({
      onCreateLoan: (b) => loansCreated.push(b),
      onCreateEntry: (b) => entriesCreated.push(b),
      failEntry: true,
    });

    renderVi('/loans/new?amount=50000000&date=2026-12-01&wallet=w-bank&disburse=1');

    await waitFor(() =>
      expect(screen.getByTestId('loan-form-fund-wallet')).toHaveTextContent('Ví ngân hàng'),
    );
    await fillRemainingRequired(user);
    await user.click(screen.getByTestId('loan-form-save'));

    await waitFor(() => expect(loansCreated).toHaveLength(1));
    await waitFor(() => expect(entriesCreated).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/loans/loan-main'),
    );
  });
});
