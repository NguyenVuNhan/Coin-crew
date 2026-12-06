import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  formatMoney,
  planLoanMonthly,
  vnDate,
  type AlreadySaved,
  type ContractLoanBase,
  type ContractLoanPlannerLoanView,
  type ContractLoanPlannerResponse,
  type PlannerLoan,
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

const today = vnDate(new Date());
const nextYear = String(Number(today.slice(0, 4)) + 1);

const mainLoanBase: ContractLoanBase = {
  id: 'loan-main',
  name: 'Vay mua nhà',
  lender: 'Techcombank',
  principal: 2_800_000_000,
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
  rates: [{ id: 'r-1', fromDate: '2024-03-15', partAMicro: 70_000, partBMicro: 25_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_600_000_000,
    interestAccrued: 180_000_000,
    interestOverdue: 0,
    lastInterestDate:
      `${today.slice(0, 4)}-12-25` <= today ? `${today.slice(0, 4)}-12-25` : '2025-12-25',
    nextInterestDate: `${nextYear}-12-25`,
    nextInterestEstimate: 247_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function toPlannerLoan(loan: ContractLoanBase, saved: AlreadySaved | null): PlannerLoan {
  return {
    id: loan.id,
    name: loan.name,
    terms: {
      principal: loan.principal,
      startDate: loan.startDate,
      endDate: loan.endDate,
      interest: loan.interest,
      principalMode: loan.principalMode,
      graceEnd: loan.graceEnd,
      shortenOnPrepay: loan.shortenOnPrepay,
      dayCount: loan.dayCount,
      rates: loan.rates,
      fees: loan.fees,
      feeFreePerYear: loan.feeFreePerYear,
      minPrepay: loan.minPrepay,
    },
    state: loan.state,
    alreadySaved: saved,
  };
}

function makeInPlanLoan(opts?: {
  id?: string;
  name?: string;
  planName?: string;
  mode?: 'fixed' | 'percent';
  amount?: number;
  bps?: number;
  incomeAmount?: number;
  paydayDay?: number;
  saved?: number;
}): ContractLoanPlannerLoanView {
  const id = opts?.id ?? mainLoanBase.id;
  const name = opts?.name ?? mainLoanBase.name;
  const planName = opts?.planName ?? 'Lương tháng';
  const mode = opts?.mode ?? 'fixed';
  const incomeAmount = opts?.incomeAmount ?? 58_400_000;
  const paydayDay = opts?.paydayDay ?? 26;
  const amount = mode === 'fixed' ? (opts?.amount ?? 35_000_000) : null;
  const bps = mode === 'percent' ? (opts?.bps ?? 3000) : null;
  const perPayday =
    mode === 'fixed' ? (amount ?? 0) : Math.round((incomeAmount * (bps ?? 0)) / 10_000);

  const saved = opts?.saved ?? 0;
  const forDate = mainLoanBase.state.nextInterestDate!;
  const alreadySaved: AlreadySaved | null = saved > 0 ? { amount: saved, forDate } : null;

  const baseLoan = { ...mainLoanBase, id, name };
  const result =
    perPayday > 0
      ? planLoanMonthly({
          loans: [toPlannerLoan(baseLoan, alreadySaved)],
          today,
          paydayDay,
          setting: { mode: 'fixed', amount: perPayday, percent: 0 },
          income: incomeAmount,
        })
      : null;

  return {
    id,
    name,
    rateMicro: 95_000,
    principalLeft: baseLoan.state.principalLeft,
    minPrincipalPerYear: 0,
    fundWalletId: 'w-house',
    saved,
    planLine: {
      planId: 'p-1',
      planName,
      mode,
      amount,
      bps,
      perPayday,
    },
    result,
  };
}

function makeNotInPlanLoan(opts?: { id?: string; name?: string }): ContractLoanPlannerLoanView {
  return {
    id: opts?.id ?? 'loan-car',
    name: opts?.name ?? 'Vay mua xe',
    rateMicro: 85_000,
    principalLeft: 300_000_000,
    minPrincipalPerYear: 0,
    fundWalletId: 'w-house',
    saved: 0,
    planLine: null,
    result: null,
  };
}

function makePlannerResponse(
  loans: ContractLoanPlannerLoanView[],
  opts?: { incomeAmount?: number; paydayDay?: number },
): ContractLoanPlannerResponse {
  return {
    incomeEstimate: {
      amount: opts?.incomeAmount ?? 58_400_000,
      months: ['2026-09', '2026-10', '2026-11'],
    },
    paydayDay: opts?.paydayDay ?? 26,
    loans,
  };
}

describe('LoanPlannerScreen (/loans/plans)', () => {
  it('not-in-plan card with link', async () => {
    const response = makePlannerResponse([makeNotInPlanLoan()]);
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
    });

    renderVi('/loans/plans');

    const card = await screen.findByTestId('planner-loan-card-loan-car');
    expect(within(card).getByText('Vay mua xe')).toBeInTheDocument();
    expect(within(card).getByText('Chưa trong kế hoạch')).toBeInTheDocument();
    expect(
      within(card).getByText('Thêm vào “Số cố định” hoặc “Tỷ lệ mong muốn” để bật kế hoạch.'),
    ).toBeInTheDocument();

    const addLink = within(card).getByRole('link', { name: 'Thêm vào kế hoạch phân bổ' });
    expect(addLink).toHaveAttribute('href', '/allocation/plans');

    // Old amount card controls are removed
    expect(screen.queryByTestId('planner-mode-group')).toBeNull();
    expect(screen.queryByTestId('planner-amount-input')).toBeNull();
    expect(screen.queryByTestId('planner-percent-input')).toBeNull();
  });

  it('in-plan card shows per-payday amount, end date, and upcoming bills', async () => {
    const fixedLoan = makeInPlanLoan({
      id: 'loan-main',
      name: 'Vay mua nhà',
      planName: 'Lương tháng',
      mode: 'fixed',
      amount: 35_000_000,
      saved: 26_000_000,
    });
    const pctLoan = makeInPlanLoan({
      id: 'loan-pct',
      name: 'Vay phụ',
      planName: 'Lương tháng',
      mode: 'percent',
      bps: 3000,
      incomeAmount: 58_400_000,
    });
    const response = makePlannerResponse([fixedLoan, pctLoan]);

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
    });

    renderVi('/loans/plans');

    const card = await screen.findByTestId('planner-loan-card-loan-main');
    expect(within(card).getByText('Trong kế hoạch “Lương tháng”')).toBeInTheDocument();
    expect(within(card).getByText('Mỗi kỳ: 35.000.000₫ (số cố định)')).toBeInTheDocument();

    const editLink = within(card).getByRole('link', { name: /Sửa trong kế hoạch/i });
    expect(editLink).toHaveAttribute('href', '/allocation/plans');

    const lm = fixedLoan.result!.loans[0]!;
    const expectedEnd = `${fixedLoan.result!.endDate!.slice(5, 7)}/${fixedLoan.result!.endDate!.slice(0, 4)}`;
    expect(within(card).getByTestId('planner-projected-end-loan-main')).toHaveTextContent(
      expectedEnd,
    );

    // Saving per payday & upcoming bills
    expect(within(card).getByTestId('planner-interest-saving-loan-main')).toHaveTextContent(
      formatMoney(lm.interestSaving, 'VND'),
    );
    expect(within(card).getByTestId('planner-upcoming-bills-loan-main')).toBeInTheDocument();

    // Percent mode loan card
    const pctCard = screen.getByTestId('planner-loan-card-loan-pct');
    expect(within(pctCard).getByText('Mỗi kỳ: 30% thu nhập ≈ 17.520.000₫')).toBeInTheDocument();
  });

  it('quick calculator sheet compares Lãi tiết kiệm vs Lãi vay tiết kiệm được without saving', async () => {
    const user = userEvent.setup();
    const initial = makePlannerResponse([makeInPlanLoan()]);

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
    });

    renderVi('/loans/plans');

    await user.click(await screen.findByTestId('planner-open-quick-calc'));
    const sheet = await screen.findByTestId('loan-quick-calc-sheet');
    expect(within(sheet).getByTestId('quick-calc-loan-rate')).toHaveValue('9,5');

    const amountInput = within(sheet).getByTestId('quick-calc-amount');
    await user.clear(amountInput);
    await user.type(amountInput, '100.000.000');

    const savingsRateInput = within(sheet).getByTestId('quick-calc-savings-rate');
    await user.clear(savingsRateInput);
    await user.type(savingsRateInput, '6');

    const termInput = within(sheet).getByTestId('quick-calc-term');
    await user.clear(termInput);
    await user.type(termInput, '12');

    expect(within(sheet).getByTestId('quick-calc-savings-result')).toHaveTextContent('6.000.000₫');
    expect(within(sheet).getByTestId('quick-calc-loan-result')).toHaveTextContent('9.500.000₫');
  });
});
