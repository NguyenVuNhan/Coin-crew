import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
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
  type UpdateWalletInput,
  type WalletDetailView,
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
  minPrincipalPerYear?: number;
  fundWalletId?: string | null;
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
    minPrincipalPerYear: opts?.minPrincipalPerYear ?? 0,
    fundWalletId: opts?.fundWalletId === undefined ? 'w-house' : opts.fundWalletId,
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

const houseWallet: WalletDetailView = {
  id: 'w-house',
  name: 'Tiết kiệm nhà',
  currency: 'VND',
  balance: 40_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 40_000_000,
  icon: 'house',
  sortOrder: 0,
  archived: false,
  entryCount: 2,
  excludeFromReports: false,
};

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
      within(card).getByText('Chọn số cố định hoặc tỷ lệ để dành mỗi kỳ.'),
    ).toBeInTheDocument();

    expect(within(card).getByTestId('planner-open-quick-calc').previousElementSibling)
      .toBe(within(card).getByTestId('planner-upcoming-bills-loan-car'));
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
    expect(editLink).toHaveAttribute('href', '/allocation/plans?plan=p-1&loan=loan-main');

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
    const initial = makePlannerResponse([
      makeInPlanLoan(),
      { ...makeNotInPlanLoan(), rateMicro: 70_000 },
    ]);

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
    });

    renderVi('/loans/plans');

    const shortcut = await screen.findByTestId('planner-open-quick-calc');
    expect(shortcut.previousElementSibling).toBe(screen.getByTestId('planner-upcoming-bills-loan-main'));
    await user.click(shortcut);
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
    await user.type(termInput, '601');
    expect(termInput).toHaveAttribute('aria-invalid', 'true');
    expect(termInput).toHaveAccessibleDescription(/600 tháng/);
    expect(within(sheet).queryByTestId('quick-calc-loan-result')).toBeNull();
    await user.clear(termInput);
    await user.type(termInput, '12');
    expect(termInput).not.toHaveAttribute('aria-invalid', 'true');

    expect(within(sheet).getByTestId('quick-calc-savings-result')).toHaveTextContent('6.000.000₫');
    expect(within(sheet).getByTestId('quick-calc-loan-result')).toHaveTextContent('9.500.000₫');
    await user.selectOptions(within(sheet).getByRole('combobox'), 'loan-car');
    expect(within(sheet).getByTestId('quick-calc-loan-rate')).toHaveValue('7,0');
    expect(within(sheet).getByTestId('quick-calc-loan-result')).toHaveTextContent('7.000.000₫');
  });

  it('keeps the known bill visible when income cannot fund a percentage forecast', async () => {
    const loan = makeInPlanLoan({ mode: 'percent', incomeAmount: 0, saved: 100_000 });
    const response = makePlannerResponse([{
      ...loan,
      result: null,
      nextInterestBill: { date: '2027-01-15', estimate: 400_000 },
    }], { incomeAmount: 0 });
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
    });
    renderVi('/loans/plans');
    const card = await screen.findByTestId('planner-loan-card-loan-main');
    expect(card).toHaveTextContent('15/01/2027');
    expect(card).toHaveTextContent('Còn thiếu 300.000₫');
    expect(card).toHaveTextContent('Thu nhập ước tính bằng 0');
    expect(card.querySelector('a[href="/entries/new?type=income"]')).toBeInTheDocument();
  });

  it('the old progress, counted list and typed field are gone; the minimum principal shows when set', async () => {
    const response = makePlannerResponse([
      makeInPlanLoan({ saved: 26_000_000, minPrincipalPerYear: 120_000_000 }),
      makeInPlanLoan({ id: 'loan-pct', name: 'Vay phụ', mode: 'percent', bps: 3000 }),
    ]);
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
      'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet] }),
    });

    renderVi('/loans/plans');

    const card = await screen.findByTestId('planner-loan-card-loan-main');
    expect(within(card).getByTestId('planner-min-principal-loan-main')).toHaveTextContent(
      'Gốc tối thiểu: 120.000.000₫/năm',
    );
    expect(within(card).queryByRole('progressbar')).toBeNull();
    expect(within(card).queryByText('Bạn nhập thêm (ngoài app)')).toBeNull();
    expect(within(card).queryByText(/chuyển khoản đã xác nhận/)).toBeNull();

    const pctCard = screen.getByTestId('planner-loan-card-loan-pct');
    expect(within(pctCard).queryByTestId('planner-min-principal-loan-pct')).toBeNull();
  });

  it('a loan with no fund wallet says so and links to the loan edit page', async () => {
    const response = makePlannerResponse([makeInPlanLoan({ fundWalletId: null })]);
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
      'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet] }),
    });

    renderVi('/loans/plans');

    const card = await screen.findByTestId('planner-loan-card-loan-main');
    expect(within(card).getByText('Chưa chọn ví tiết kiệm')).toBeInTheDocument();
    expect(within(card).getByTestId('planner-pick-fund-loan-main')).toHaveAttribute(
      'href',
      '/loans/loan-main/edit',
    );
    expect(within(card).queryByTestId('planner-record-saved-loan-main')).toBeNull();
  });

  it('"Ghi số đã để dành trước đây" sets the saving wallet start amount', async () => {
    const user = userEvent.setup();
    const patches: UpdateWalletInput[] = [];
    const response = makePlannerResponse([makeInPlanLoan()]);
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
      'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet] }),
      'PATCH /api/me/personal/wallets/w-house': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as UpdateWalletInput;
        patches.push(body);
        return Response.json({ wallet: { ...houseWallet, startAmount: body.startAmount ?? 0 } });
      },
    });

    renderVi('/loans/plans');

    const btn = await screen.findByTestId('planner-record-saved-loan-main');
    expect(btn).toHaveTextContent('Ghi số đã để dành trước đây');
    await user.click(btn);

    const sheet = await screen.findByTestId('planner-saved-before-sheet');
    expect(within(sheet).getByText('Số đã có trong Tiết kiệm nhà')).toBeInTheDocument();
    const input = within(within(sheet).getByTestId('planner-saved-before-amount')).getByRole(
      'textbox',
    );
    await user.clear(input);
    const save = within(sheet).getByTestId('planner-saved-before-save');
    expect(save).toBeDisabled();
    await user.type(input, '0');
    expect(save).toBeEnabled();
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    await user.type(input, '26000000');
    await user.click(within(sheet).getByTestId('planner-saved-before-save'));

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ startAmount: 26_000_000, startDate: '2026-01-01' });
    await waitFor(() => expect(screen.queryByTestId('planner-saved-before-sheet')).toBeNull());
  });

  it('shows covered-bill message, saved-now wallet link, and Đã đủ pill when first bill is covered', async () => {
    const baseLoan = makeInPlanLoan({ saved: 310_000_000 });
    const coveredLoan = {
      ...baseLoan,
      result: {
        ...baseLoan.result!,
        loans: [
          {
            ...baseLoan.result!.loans[0]!,
            forDate: '2027-12-25',
            depositBefore: '2027-12-20',
          },
        ],
        bills: [
          { loanId: 'loan-main', date: '2026-12-25', estimate: 251_151_370 },
          { loanId: 'loan-main', date: '2027-12-25', estimate: 220_000_000 },
        ],
      },
    };
    const response = makePlannerResponse([coveredLoan]);
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans/planner': () => Response.json(response),
      'GET /api/me/personal/wallets': () => Response.json({ wallets: [houseWallet] }),
    });

    renderVi('/loans/plans');

    const card = await screen.findByTestId('planner-loan-card-loan-main');
    const savedNow = within(card).getByTestId('planner-saved-now-loan-main');
    expect(savedNow).toHaveTextContent('Đang có trong Tiết kiệm nhà');
    expect(savedNow).toHaveTextContent('310.000.000₫');
    expect(within(savedNow).getByRole('link')).toHaveAttribute('href', '/wallets/w-house');

    expect(within(card).getByTestId('planner-covered-next-loan-main')).toHaveTextContent(
      'Tiền để dành mỗi kỳ sẽ dùng cho kỳ lãi 25/12/2027.',
    );

    const bills = within(card).getByTestId('planner-upcoming-bills-loan-main');
    expect(bills).toHaveTextContent('Đã đủ');
  });
});
