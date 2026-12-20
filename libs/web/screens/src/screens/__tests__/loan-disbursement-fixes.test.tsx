import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ContractLoanBase,
  ContractLoanDisbursementDeleteResponse,
  ContractLoanDisbursementInput,
  ContractLoanDisbursementResponse,
  ContractLoanFundView,
  ContractLoanPlannerResponse,
  ContractLoanView,
  WalletDetailView,
} from '@cc/core';
import {
  PERSONAL_BUDGETS_KEY,
  PERSONAL_ENTRY_KEY,
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_LIST_KEY,
} from '@cc/web-data-access/personalMoney';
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
  vi.restoreAllMocks();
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

const wallets: WalletDetailView[] = [
  {
    id: 'w-house',
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 310_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 310_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 310_000_000,
    icon: 'house',
    sortOrder: 0,
    archived: false,
    entryCount: 2,
    excludeFromReports: false,
  },
  {
    id: 'w-main',
    name: 'Ví chính',
    currency: 'VND',
    balance: 50_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 50_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 50_000_000,
    icon: 'wallet',
    sortOrder: 1,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const mainLoanBase: ContractLoanBase = {
  id: 'loan-main',
  name: 'Techcombank – HĐ chính',
  lender: 'Techcombank',
  principal: 2_800_000_000,
  totalDisbursed: 2_800_000_000,
  startDate: '2024-03-15',
  endDate: '2046-12-15',
  interest: { kind: 'yearly', mmdd: '12-25' },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: 'w-house',
  archivedAt: null,
  rates: [{ id: 'r-1', fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_600_000_000,
    interestAccrued: 180_000_000,
    interestOverdue: 0,
    lastInterestDate: '2025-12-25',
    nextInterestDate: '2026-12-25',
    nextInterestEstimate: 247_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const mainLoanView: ContractLoanView = {
  ...mainLoanBase,
  disbursements: [],
  upcoming: [{ kind: 'interest', date: '2026-12-25', amount: 247_000_000 }],
  schedule: [],
  payments: [],
  endLump: { date: '2046-12-15', amount: 2_600_000_000 },
};

const defaultFund: ContractLoanFundView = {
  coverMonths: 12,
  stressMicro: 20_000,
  cover: 300_000_000,
  target: 300_000_000,
  have: 310_000_000,
  nextBill: null,
};

const defaultPlanner: ContractLoanPlannerResponse = {
  incomeEstimate: { amount: 58_400_000, months: ['2026-09', '2026-10', '2026-11'] },
  paydayDay: 26,
  loans: [],
};

function setupLoanApi(initialLoan: ContractLoanView) {
  let currentLoan = initialLoan;
  let deleteCount = 0;

  const api = mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () => Response.json({ categories: [], recentIds: [] }),
    'GET /api/me/personal/tags': () => Response.json({ tags: [] }),
    'GET /api/me/personal/loans/loan-main/part-defaults': () =>
      Response.json({
        contractTagId: null,
        principal: { categoryId: null, excludeFromReports: true, tags: [] },
        interest: { categoryId: null, excludeFromReports: false, tags: [] },
        fee: { categoryId: null, excludeFromReports: false, tags: [] },
      }),
    'GET /api/me/personal/events': () => Response.json({ events: [] }),
    'GET /api/me/personal/loans': () => Response.json({ loans: [currentLoan] }),
    'GET /api/me/personal/loans/loan-main': () => Response.json({ loan: currentLoan }),
    'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
    'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
    'POST /api/me/personal/loans/loan-main/disbursements': (init?: RequestInit) => {
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as ContractLoanDisbursementInput;
      const disbursement = {
        id: 'disb-1',
        date: body.date,
        amount: body.amount,
        transactionId: 'tx-disb-1',
        createdAt: '2026-12-20T00:00:00.000Z',
      };
      currentLoan = {
        ...currentLoan,
        totalDisbursed: currentLoan.totalDisbursed + body.amount,
        state: {
          ...currentLoan.state,
          principalLeft: currentLoan.state.principalLeft + body.amount,
        },
        disbursements: [disbursement, ...currentLoan.disbursements],
      };
      const res: ContractLoanDisbursementResponse = {
        disbursement,
        entry: {
          id: 'tx-disb-1',
          type: 'income',
          amount: body.amount,
          currency: 'VND',
          walletId: body.walletId,
          categoryId: 'u-me:borrow',
          date: body.date,
          time: null,
          note: body.note ?? null,
          excludeFromReports: false,
          tags: [],
          transferId: null,
          counterpartWalletId: null,
          source: 'manual',
          beforeStart: false,
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        loan: currentLoan,
      };
      return Response.json(res, { status: 201 });
    },
    'DELETE /api/me/personal/loans/loan-main/disbursements/disb-1': () => {
      deleteCount += 1;
      const removed = currentLoan.disbursements.find((d) => d.id === 'disb-1');
      currentLoan = {
        ...currentLoan,
        totalDisbursed: currentLoan.totalDisbursed - (removed?.amount ?? 0),
        state: {
          ...currentLoan.state,
          principalLeft: currentLoan.state.principalLeft - (removed?.amount ?? 0),
        },
        disbursements: currentLoan.disbursements.filter((d) => d.id !== 'disb-1'),
      };
      const res: ContractLoanDisbursementDeleteResponse = { loan: currentLoan };
      return Response.json(res);
    },
  });

  return {
    api,
    getDeleteCount: () => deleteCount,
  };
}

describe('LoanScreen disbursement critique fixes', () => {
  it('shows the quieter entry point inside the history section even with no later disbursements', async () => {
    setupLoanApi({ ...mainLoanView, disbursements: [] });

    renderVi('/loans/loan-main');

    const history = await screen.findByTestId('loan-disbursements');
    expect(history).toHaveTextContent('Lần đầu');
    expect(history).toHaveTextContent('giải ngân 15/03/2024');
    expect(history).toHaveTextContent('2.800.000.000₫');

    const section = history.closest('section');
    expect(section).not.toBeNull();
    const openBtn = within(section!).getByTestId('loan-disburse-more');
    expect(openBtn).toHaveTextContent('Nhận thêm tiền vay');
  });

  it('parses "200tr" shorthand, shows preview, invalidates personal money list keys, and supports Undo', async () => {
    const user = userEvent.setup();
    const invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const { api, getDeleteCount } = setupLoanApi({ ...mainLoanView, disbursements: [] });

    renderVi('/loans/loan-main');

    await user.click(await screen.findByTestId('loan-disburse-more'));
    const sheet = await screen.findByTestId('loan-disburse-sheet');

    // Defaults to everyday VND wallet ("Ví chính"), not the saving fund wallet ("Quỹ nhà")
    expect(within(sheet).getByTestId('loan-disburse-wallet')).toHaveTextContent('Ví chính');

    const amountInput = within(within(sheet).getByTestId('loan-disburse-amount')).getByRole('textbox');
    await user.type(amountInput, '500');
    expect(screen.getByTestId('loan-disburse-save')).toBeDisabled();
    expect(screen.getByTestId('loan-disburse-amount-min')).toHaveTextContent('1.000₫');

    await user.clear(amountInput);
    await user.type(amountInput, '200tr');

    const preview = screen.getByTestId('loan-disburse-preview');
    expect(preview).toHaveTextContent(
      'Còn nợ gốc: 2.600.000.000₫ → 2.800.000.000₫ · Ví chính +200.000.000₫',
    );
    const saveBtn = screen.getByTestId('loan-disburse-save');
    expect(saveBtn).toBeEnabled();
    expect(saveBtn).toHaveTextContent('Ghi 200.000.000₫ vào Ví chính');

    await user.click(saveBtn);

    await waitFor(() => {
      const posts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/disbursements',
      );
      expect(posts).toHaveLength(1);
      expect(posts[0]?.body).toMatchObject({
        amount: 200_000_000,
        walletId: 'w-main',
      });
    });

    // Fix 1: personal money list, entry, budgets and holdings keys are invalidated
    const invalidatedKeys = invalidateSpy.mock.calls.map((args) => args[0]?.queryKey);
    expect(invalidatedKeys).toContainEqual(PERSONAL_LIST_KEY);
    expect(invalidatedKeys).toContainEqual(PERSONAL_ENTRY_KEY);
    expect(invalidatedKeys).toContainEqual(PERSONAL_BUDGETS_KEY);
    expect(invalidatedKeys).toContainEqual(PERSONAL_HOLDINGS_KEY);

    // Fix 4: snackbar shows detail message and Undo deletes the created disbursement
    const undoBtn = await screen.findByRole('button', { name: 'Hoàn tác' });
    expect(document.querySelector('.fsl-snackbar')).toHaveTextContent(
      'Đã ghi 200.000.000₫, còn nợ gốc 2.800.000.000₫',
    );

    await user.click(undoBtn);
    await waitFor(() => {
      expect(getDeleteCount()).toBe(1);
    });
  });

  it('uses an accessible delete label naming amount and date on disbursement rows and links to the entry', async () => {
    setupLoanApi({
      ...mainLoanView,
      totalDisbursed: 3_000_000_000,
      state: {
        ...mainLoanView.state,
        principalLeft: 2_800_000_000,
      },
      disbursements: [
        {
          id: 'disb-1',
          date: '2026-12-20',
          amount: 200_000_000,
          transactionId: 'tx-disb-1',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    });

    renderVi('/loans/loan-main');

    const row = await screen.findByTestId('loan-disbursement-item-disb-1');
    expect(row).toHaveTextContent('Lần 2');
    expect(row).toHaveTextContent('20/12/2026');
    expect(row).toHaveTextContent('+200.000.000₫');

    const entryLink = within(row).getByRole('link');
    expect(entryLink).toHaveAttribute('href', '/entries/tx-disb-1');

    const deleteBtn = within(row).getByTestId('loan-disbursement-delete-disb-1');
    expect(deleteBtn).toHaveAttribute(
      'aria-label',
      'Xóa lần nhận 200.000.000₫ ngày 20/12/2026',
    );
  });
});
