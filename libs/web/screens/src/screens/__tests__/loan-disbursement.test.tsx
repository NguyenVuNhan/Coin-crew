import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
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

describe('LoanScreen disbursements', () => {
  it('opens the sheet, POSTs a disbursement, lists it in history, and confirms before DELETE', async () => {
    const user = userEvent.setup();
    let currentLoan: ContractLoanView = { ...mainLoanView, disbursements: [] };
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

    renderVi('/loans/loan-main');

    const openBtn = await screen.findByTestId('loan-disburse-more');
    // The history always shows the first disbursement; no extra draws yet.
    expect(screen.queryByTestId('loan-disbursement-item-disb-1')).toBeNull();

    await user.click(openBtn);
    const sheet = await screen.findByTestId('loan-disburse-sheet');
    expect(screen.getByTestId('loan-disburse-save')).toBeDisabled();
    expect(within(sheet).getByTestId('loan-disburse-wallet')).toHaveTextContent('Quỹ nhà');

    const amountInput = within(within(sheet).getByTestId('loan-disburse-amount')).getByRole('textbox');
    await user.type(amountInput, '200000000');
    expect(screen.getByTestId('loan-disburse-save')).toBeEnabled();

    await user.click(screen.getByTestId('loan-disburse-save'));

    await waitFor(() => {
      const posts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/disbursements',
      );
      expect(posts).toHaveLength(1);
      expect(posts[0]?.body).toMatchObject({
        amount: 200_000_000,
        walletId: 'w-house',
      });
    });

    const history = await screen.findByTestId('loan-disbursements');
    expect(history).toHaveTextContent('Lần đầu');
    expect(history).toHaveTextContent('2.800.000.000₫');
    expect(history).toHaveTextContent('+200.000.000₫');
    expect(history).toHaveTextContent('Tổng đã vay: 3.000.000.000₫');

    await user.click(within(history).getByTestId('loan-disbursement-delete-disb-1'));
    const confirmModal = await screen.findByTestId('loan-disbursement-delete-modal');
    expect(confirmModal).toHaveTextContent('khoản thu trong ví Quỹ nhà sẽ bị xóa');
    expect(deleteCount).toBe(0);

    await user.click(within(confirmModal).getByTestId('loan-disbursement-delete-confirm'));
    await waitFor(() => {
      expect(deleteCount).toBe(1);
      expect(screen.queryByTestId('loan-disbursement-item-disb-1')).toBeNull();
    });
  });
});
