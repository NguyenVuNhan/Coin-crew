import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  formatMoney,
  planLoanMonthly,
  vnDate,
  type ContractLoanBase,
  type ContractLoanPlannerInput,
  type ContractLoanPlannerResponse,
  type PlannerLoan,
  type PlannerSetting,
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
  name: 'Techcombank – HĐ chính',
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
    lastInterestDate: `${today.slice(0, 4)}-12-25` <= today ? `${today.slice(0, 4)}-12-25` : '2025-12-25',
    nextInterestDate: `${nextYear}-12-25`,
    nextInterestEstimate: 247_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function toPlannerLoan(
  loan: ContractLoanBase,
  alreadySaved: Record<string, { amount: number; forDate: string }> = {},
): PlannerLoan {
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
    alreadySaved: alreadySaved[loan.id] ?? null,
  };
}

function makePlannerResponse(opts?: {
  setting?: PlannerSetting | null;
  alreadySaved?: Record<string, { amount: number; forDate: string }>;
  incomeAmount?: number;
  paydayDay?: number;
}): ContractLoanPlannerResponse {
  const setting: PlannerSetting | null =
    opts?.setting !== undefined ? opts.setting : { mode: 'fixed', amount: 35_000_000, percent: 0 };
  const alreadySaved = opts?.alreadySaved ?? {};
  const incomeAmount = opts?.incomeAmount ?? 58_400_000;
  const paydayDay = opts?.paydayDay ?? 26;

  const result = setting
    ? planLoanMonthly({
        loans: [toPlannerLoan(mainLoanBase, alreadySaved)],
        today,
        paydayDay,
        setting,
        income: incomeAmount,
      })
    : null;

  return {
    incomeEstimate: { amount: incomeAmount, months: ['2026-09', '2026-10', '2026-11'] },
    paydayDay,
    loans: [
      {
        id: mainLoanBase.id,
        name: mainLoanBase.name,
        rateMicro: 95_000,
        principalLeft: mainLoanBase.state.principalLeft,
        planLine: setting
          ? {
              planId: 'p-1',
              planName: 'Kế hoạch chính',
              mode: setting.mode,
              amount: setting.mode === 'fixed' ? setting.amount : null,
              bps: setting.mode === 'percent' ? setting.percent * 100 : null,
              perPayday:
                setting.mode === 'fixed'
                  ? setting.amount
                  : Math.round((incomeAmount * setting.percent) / 100),
            }
          : null,
        counted: { forDate: mainLoanBase.state.nextInterestDate, total: 0, transfers: [] },
        typed: alreadySaved[mainLoanBase.id] ?? null,
        result,
      },
    ],
  };
}

describe('LoanPlannerScreen (/loans/plans)', () => {
  it('renders segmented control and amount, with no plan cards or Áp dụng anywhere', async () => {
    const initial = makePlannerResponse();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
    });

    renderVi('/loans/plans');

    const modeGroup = await screen.findByRole('radiogroup', { name: /Mỗi tháng dành cho khoản vay/i });
    expect(within(modeGroup).getByRole('radio', { name: 'Số cố định' })).toHaveAttribute('aria-checked', 'true');
    expect(within(modeGroup).getByRole('radio', { name: '% thu nhập' })).toHaveAttribute('aria-checked', 'false');

    const amountInput = screen.getByTestId('planner-amount-input');
    expect(amountInput).toHaveValue('35.000.000');

    expect(screen.queryByText(/Áp dụng/i)).toBeNull();
    expect(screen.queryByTestId('loan-plans-radiogroup')).toBeNull();
    expect(screen.queryByText('Thoải mái')).toBeNull();
    expect(screen.queryByText('Nhanh nhất')).toBeNull();
  });

  it('typing 35.000.000 live-computes Để dành lãi, Trả gốc, and an end date, and saves on blur', async () => {
    const user = userEvent.setup();
    const putPayloads: ContractLoanPlannerInput[] = [];
    let current = makePlannerResponse({ setting: null });

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(current),
      'PUT /api/me/personal/loans/planner': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as ContractLoanPlannerInput;
        putPayloads.push(body);
        return Response.json(current);
      },
    });

    renderVi('/loans/plans');

    const amountInput = await screen.findByTestId('planner-amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '35.000.000');

    const expected = planLoanMonthly({
      loans: [toPlannerLoan(mainLoanBase)],
      today,
      paydayDay: 26,
      setting: { mode: 'fixed', amount: 35_000_000, percent: 0 },
      income: 58_400_000,
    });
    const loanSplit = expected.loans[0]!;
    const expectedEnd = `${expected.endDate!.slice(5, 7)}/${expected.endDate!.slice(0, 4)}`;

    // Live recompute before blur (no PUT yet)
    expect(putPayloads).toHaveLength(0);
    expect(screen.getByText('Để dành lãi')).toBeInTheDocument();
    expect(screen.getByTestId('planner-interest-saving-loan-main')).toHaveTextContent(
      formatMoney(loanSplit.interestSaving, 'VND'),
    );
    expect(screen.getByText('Trả gốc')).toBeInTheDocument();
    expect(screen.getByTestId('planner-principal-loan-main')).toHaveTextContent(
      formatMoney(loanSplit.principal, 'VND'),
    );
    expect(screen.getByTestId('planner-projected-end')).toHaveTextContent(expectedEnd);

    // Blur saves to server
    await user.tab();
    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toMatchObject({ mode: 'fixed', amount: 35_000_000 });
  });

  it('percent mode shows the estimated income line', async () => {
    const user = userEvent.setup();
    const initial = makePlannerResponse();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
      'PUT /api/me/personal/loans/planner': () => Response.json(initial),
    });

    renderVi('/loans/plans');

    const pctRadio = await screen.findByRole('radio', { name: '% thu nhập' });
    await user.click(pctRadio);

    const incomeLine = await screen.findByTestId('planner-income-line');
    expect(incomeLine).toHaveTextContent('58.400.000₫');
    expect(screen.getByTestId('planner-percent-input')).toBeInTheDocument();
  });

  it('5.000.000 shows Chưa đủ để dành lãi warning and no end date', async () => {
    const user = userEvent.setup();
    const initial = makePlannerResponse();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
      'PUT /api/me/personal/loans/planner': () => Response.json(initial),
    });

    renderVi('/loans/plans');

    const amountInput = await screen.findByTestId('planner-amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '5.000.000');

    const warning = await screen.findByTestId('planner-short-interest');
    expect(warning).toHaveTextContent('Chưa đủ để dành lãi');
    expect(screen.queryByTestId('planner-projected-end')).toBeNull();
  });

  it('editing Đã để dành cho kỳ này PUTs alreadySaved', async () => {
    const user = userEvent.setup();
    const putPayloads: ContractLoanPlannerInput[] = [];
    let current = makePlannerResponse();
    const expectedForDate = current.loans[0]!.result!.loans[0]!.forDate;

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(current),
      'PUT /api/me/personal/loans/planner': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as ContractLoanPlannerInput;
        putPayloads.push(body);
        const nextSaved: Record<string, { amount: number; forDate: string }> = {};
        if (current.loans[0]?.typed) {
          nextSaved[mainLoanBase.id] = current.loans[0].typed;
        }
        if (body.alreadySaved) {
          for (const [k, v] of Object.entries(body.alreadySaved)) {
            if (v === null) delete nextSaved[k];
            else nextSaved[k] = v;
          }
        }
        current = makePlannerResponse({ alreadySaved: nextSaved });
        return Response.json(current);
      },
    });

    renderVi('/loans/plans');

    const savedInput = await screen.findByTestId('planner-already-saved-loan-main');
    await user.clear(savedInput);
    await user.type(savedInput, '50.000.000{Enter}');

    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toEqual({
      alreadySaved: {
        'loan-main': { amount: 50_000_000, forDate: expectedForDate },
      },
    });
  });

  it('quick calculator sheet compares Lãi tiết kiệm vs Lãi vay tiết kiệm được without saving', async () => {
    const user = userEvent.setup();
    let putCalled = false;
    const initial = makePlannerResponse();

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(initial),
      'PUT /api/me/personal/loans/planner': () => {
        putCalled = true;
        return Response.json(initial);
      },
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
    expect(putCalled).toBe(false);
  });
});
