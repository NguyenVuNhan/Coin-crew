import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  AllocPlanView,
  ContractLoanBase,
  ContractLoanFundView,
  ContractLoanPartDefaultsResponse,
  ContractLoanPlannerResponse,
  ContractLoanRateResponse,
  ContractLoanView,
  TagView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { LoanRateSheet } from '../../components/loans/LoanRateSheet';
import { hideUndo } from '../../components/UndoSnackbarHost';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-full">{`${location.pathname}${location.search}`}</div>;
}

function renderVi(route: string) {
  const res = renderAt(
    <>
      <App />
      <LocationProbe />
    </>,
    { route },
  );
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

const samplePlan: AllocPlanView = {
  id: 'p-1',
  name: 'Lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: null },
  fixed: [],
  kinds: [],
};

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

const wifeLoanBase: ContractLoanBase = {
  ...mainLoanBase,
  id: 'loan-wife',
  name: 'Techcombank – HĐ ưu đãi',
  principal: 1_200_000_000,
  paidBy: 'other',
  fundWalletId: null,
  rates: [{ id: 'r-2', fromDate: '2026-01-01', partAMicro: 65_000, partBMicro: 0 }],
  state: {
    ...mainLoanBase.state,
    principalLeft: 1_150_000_000,
    nextInterestEstimate: 74_750_000,
  },
};

const mainLoanView: ContractLoanView = {
  ...mainLoanBase,
  disbursements: [],
  upcoming: [{ kind: 'interest', date: '2026-12-25', amount: 247_000_000 }],
  schedule: [
    {
      date: '2026-12-25',
      payment: 247_000_000,
      principal: 0,
      interest: 247_000_000,
      balanceAfter: 2_600_000_000,
    },
  ],
  payments: [
    {
      id: 'pay-1',
      date: '2026-11-10',
      part: 'principal',
      amount: 50_000_000,
      transactionId: 'tx-1',
      source: 'wallet',
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ],
  endLump: { date: '2046-12-15', amount: 2_600_000_000 },
};

const wifeLoanView: ContractLoanView = {
  ...wifeLoanBase,
  upcoming: [{ kind: 'interest', date: '2026-12-25', amount: 74_750_000 }],
  disbursements: [],
  schedule: [],
  payments: [
    {
      id: 'pay-w1',
      date: '2026-11-15',
      part: 'principal',
      amount: 10_000_000,
      transactionId: null,
      source: 'other',
      createdAt: '2026-11-15T00:00:00.000Z',
    },
  ],
  endLump: null,
};

const paidOffLoanView: ContractLoanView = {
  ...mainLoanView,
  id: 'loan-done',
  state: {
    ...mainLoanView.state,
    principalLeft: 0,
    interestAccrued: 0,
    nextInterestDate: null,
    nextInterestEstimate: 0,
    paidOff: true,
  },
  upcoming: [],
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
  loans: [
    {
      id: 'loan-main',
      name: 'Techcombank – HĐ chính',
      rateMicro: 95_000,
      principalLeft: 2_600_000_000,
      minPrincipalPerYear: 0,
      fundWalletId: 'w-house',
      saved: 0,
      planLine: {
        planId: 'p-1',
        planName: 'Kế hoạch chính',
        mode: 'fixed',
        amount: 35_000_000,
        bps: null,
        perPayday: 35_000_000,
      },
      result: {
        monthlyAmount: 35_000_000,
        loans: [
          {
            loanId: 'loan-main',
            forDate: '2027-12-25',
            billEstimate: 238_500_000,
            interestSaving: 19_900_000,
            depositBefore: '2027-12-20',
            requiredPrincipal: 0,
            principal: 15_100_000,
          },
        ],
        interestShort: 0,
        requiredShort: 0,
        endDate: '2036-05-26',
        contractEndDate: '2046-12-15',
        totalInterest: 1_340_000_000,
        contractTotalInterest: 5_000_000_000,
        bills: [
          { loanId: 'loan-main', date: '2026-12-25', estimate: 247_000_000 },
          { loanId: 'loan-main', date: '2027-12-25', estimate: 238_500_000 },
        ],
      },
    },
  ],
};

function setupAllocPlansMocks(loans: ContractLoanBase[]) {
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () => Response.json({ categories: [], recentIds: [] }),
    'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
    'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
    'GET /api/me/personal/loans': () => Response.json({ loans }),
    'GET /api/me/personal/planned': () => Response.json({ items: [] }),
  });
}

function setupLoanDetailMocks(opts?: {
  loan?: ContractLoanView;
  loans?: ContractLoanBase[];
  wallets?: WalletDetailView[];
  fund?: ContractLoanFundView;
  planner?: ContractLoanPlannerResponse;
  loadPlanner?: () => Promise<Response>;
  partDefaults?: ContractLoanPartDefaultsResponse;
  tags?: TagView[];
  onAddRate?: (body: unknown) => ContractLoanRateResponse;
}) {
  const loan = opts?.loan ?? mainLoanView;
  const fund = opts?.fund ?? defaultFund;
  const planner = opts?.planner ?? defaultPlanner;
  const walletList = opts?.wallets ?? wallets;
  let currentLoan = loan;

  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/wallets': () => Response.json({ wallets: walletList }),
    'GET /api/me/personal/categories': () => Response.json({ categories: [], recentIds: [] }),
    'GET /api/me/personal/tags': () => Response.json({ tags: opts?.tags ?? [] }),
    [`GET /api/me/personal/loans/${loan.id}/part-defaults`]: () =>
      Response.json(
        opts?.partDefaults ?? {
          contractTagId: null,
          principal: { categoryId: null, excludeFromReports: true, tags: ['HĐ-x', 'Gốc'] },
          interest: { categoryId: null, excludeFromReports: false, tags: ['HĐ-x', 'Lãi'] },
          fee: { categoryId: null, excludeFromReports: false, tags: ['HĐ-x', 'Phí'] },
        },
      ),
    'GET /api/me/personal/events': () => Response.json({ events: [] }),
    'GET /api/me/personal/loans': () => Response.json({ loans: opts?.loans ?? [currentLoan] }),
    [`GET /api/me/personal/loans/${loan.id}`]: () => Response.json({ loan: currentLoan }),
    'GET /api/me/personal/loans/planner': opts?.loadPlanner ?? (() => Response.json(planner)),
    'GET /api/me/personal/loans/funds/w-house': () => Response.json(fund),
    [`POST /api/me/personal/loans/${loan.id}/rates`]: (init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (opts?.onAddRate) {
        const res = opts.onAddRate(body);
        currentLoan = res.loan;
        return Response.json(res, { status: 201 });
      }
      const updatedLoan: ContractLoanView = {
        ...currentLoan,
        rates: [
          ...currentLoan.rates,
          { id: 'r-new', fromDate: '2027-01-01', partAMicro: 70_000, partBMicro: 40_000 },
        ],
        state: {
          ...currentLoan.state,
          nextInterestEstimate: 286_000_000,
        },
      };
      currentLoan = updatedLoan;
      const res: ContractLoanRateResponse = {
        rate: { id: 'r-new', fromDate: '2027-01-01', partAMicro: 70_000, partBMicro: 40_000 },
        loan: updatedLoan,
        change: {
          nextInterest: [247_000_000, 286_000_000],
          endDate: ['2039-03-15', '2039-08-15'],
          coverShort: [0, 3_400_000],
        },
      };
      return Response.json(res, { status: 201 });
    },
  });
}

describe('Loans in Kế hoạch and LoanScreen', () => {
  it('the Recurring page shows a Khoản vay section with one row per loan (moved from Kế hoạch, B5)', async () => {
    setupAllocPlansMocks([mainLoanBase, wifeLoanBase]);
    renderVi('/recurring');

    const section = await screen.findByTestId('loans-section');
    expect(section).toHaveTextContent('Khoản vay');

    const rows = await within(section).findAllByTestId('loan-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Techcombank – HĐ chính');
    expect(rows[0]).toHaveTextContent('2.600.000.000₫');
    expect(rows[1]).toHaveTextContent('Techcombank – HĐ ưu đãi');
    expect(rows[1]).toHaveTextContent('Người khác trả');
  });

  it('empty state offers Thêm khoản vay', async () => {
    setupAllocPlansMocks([]);
    renderVi('/recurring');

    const section = await screen.findByTestId('loans-section');
    expect(await within(section).findByText('Thêm khoản vay')).toBeInTheDocument();
    expect(within(section).queryAllByTestId('loan-row')).toHaveLength(0);
  });

  it('loan page shows principal left, end date, and planner row text', async () => {
    setupLoanDetailMocks();
    renderVi('/loans/loan-main');

    const principal = await screen.findByTestId('loan-principal-left');
    expect(principal).toHaveTextContent('2.600.000.000₫');

    await waitFor(() => {
      const endDate = screen.getByTestId('loan-end-date');
      expect(endDate).toHaveTextContent('05/2036');
    });

    const planRow = screen.getByTestId('loan-plan-row');
    expect(planRow).toHaveTextContent('35.000.000₫/tháng · xong 05/2036');

    expect(screen.queryByTestId('loan-upcoming')).toBeNull();
    expect(within(screen.getByTestId('loan-next-bill')).getByRole('link')).toHaveAttribute('href', '/entries/new?loan=loan-main&part=interest');
    expect(await screen.findByTestId('loan-cover-status')).toHaveTextContent('Đủ dự phòng');
  });

  it('keeps contract maturity visible while loading the plan and recovers after a failed request', async () => {
    const user = userEvent.setup();
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    const loadPlanner = vi.fn().mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json(defaultPlanner));
    setupLoanDetailMocks({ loadPlanner });
    renderVi('/loans/loan-main');

    const row = await screen.findByTestId('loan-plan-row');
    expect(row).toHaveTextContent('Đang tải');
    expect(screen.getByTestId('loan-end-date')).toHaveTextContent('Đáo hạn hợp đồng');
    finish(Response.json({ error: { message: 'Unavailable' } }, { status: 503 }));
    expect(await screen.findByText('Chưa tải được kế hoạch')).toBeVisible();
    expect(row).not.toHaveTextContent('Chưa đặt');
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(row).toHaveTextContent('35.000.000₫/tháng'));
  });

  it('loan page planner row shows Chưa đặt when planner is unset', async () => {
    setupLoanDetailMocks({
      planner: {
        ...defaultPlanner,
        loans: [
          {
            ...defaultPlanner.loans[0]!,
            planLine: null,
            result: null,
          },
        ],
      },
    });
    renderVi('/loans/loan-main');

    const planRow = await screen.findByTestId('loan-plan-row');
    await waitFor(() => {
      expect(planRow).toHaveTextContent('Chưa đặt');
    });
  });

  it('cover short shows Turmeric pill with the missing amount in words', async () => {
    setupLoanDetailMocks({
      fund: {
        ...defaultFund,
        target: 313_400_000,
        have: 310_000_000,
      },
    });
    renderVi('/loans/loan-main');

    const pill = await screen.findByTestId('loan-cover-status');
    expect(pill).toHaveTextContent('Thiếu dự phòng 3.400.000₫');
    expect(pill.className).toContain('fsl-pill--warning');
  });

  it('other-paid loan shows no plan or cover rows', async () => {
    setupLoanDetailMocks({ loan: wifeLoanView });
    renderVi('/loans/loan-wife');

    const principal = await screen.findByTestId('loan-principal-left');
    expect(principal).toHaveTextContent('1.150.000.000₫');
    expect(screen.getAllByText('Người khác trả').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('loan-cover-status')).toBeNull();
    expect(screen.queryByText('Kế hoạch trả nợ')).toBeNull();
  });

  it('paid-off loan shows Đã trả xong', async () => {
    setupLoanDetailMocks({ loan: paidOffLoanView });
    renderVi('/loans/loan-done');

    expect(await screen.findByText('Đã trả xong')).toBeInTheDocument();
    expect(screen.queryByText('Kế hoạch trả nợ')).toBeNull();
  });

  it('describes the chosen statement day in the app language and clears the hint with the date', async () => {
    const user = userEvent.setup();
    setupLoanDetailMocks();
    renderVi('/loans/loan-main');
    await user.click(await screen.findByTestId('loan-open-bank-figure'));
    const date = screen.getByTestId('bank-figure-date');
    fireEvent.change(date, { target: { value: '2026-12-06' } });
    expect(date).toHaveAccessibleDescription('6 tháng 12, 2026');
    act(() => setLang('en'));
    expect(date).toHaveAccessibleDescription('December 6, 2026');
    fireEvent.change(date, { target: { value: '2026-06-12' } });
    expect(date).toHaveAccessibleDescription('June 12, 2026');
    fireEvent.change(date, { target: { value: '' } });
    expect(date).not.toHaveAttribute('aria-describedby');
    expect(screen.getByTestId('bank-figure-save')).toBeDisabled();
  });

  it('explains missing bank principal and accepts zero', async () => {
    const user = userEvent.setup();
    setupLoanDetailMocks();
    renderVi('/loans/loan-main');
    await user.click(await screen.findByTestId('loan-open-bank-figure'));
    const principal = within(screen.getByTestId('bank-figure-principal')).getByRole('textbox');
    await user.clear(principal);
    await user.tab();
    expect(principal).toBeRequired();
    expect(principal).toHaveAccessibleDescription(/Nhập dư nợ gốc/);
    expect(screen.getByTestId('bank-figure-save')).toBeDisabled();
    await user.type(principal, '0');
    expect(principal).not.toBeInvalid();
    expect(screen.getByTestId('bank-figure-save')).toBeEnabled();
  });

  it('after a rate change the Jade Mist change note shows the before/after interest and end date', async () => {
    const user = userEvent.setup();
    setupLoanDetailMocks();
    renderVi('/loans/loan-main');

    const rateRow = await screen.findByTestId('loan-rate-row');
    await user.click(rateRow);

    const sheet = await screen.findByTestId('loan-rate-sheet');
    const partB = within(sheet).getByTestId('loan-rate-part-b');
    await user.clear(partB);
    await user.type(partB, '4.0');
    await user.click(within(sheet).getByTestId('loan-rate-save'));

    const note = await screen.findByTestId('loan-change-note');
    expect(note.className).toContain('bg-secondary');
    expect(note).toHaveTextContent('247.000.000₫');
    expect(note).toHaveTextContent('286.000.000₫');
    expect(note).toHaveTextContent('03/2039');
    expect(note).toHaveTextContent('08/2039');
  });

  it.each([['Ghi trả gốc', 'principal'], ['Ghi trả lãi', 'interest']])('records the selected payment type: %s', async (label, part) => {
    const user = userEvent.setup();
    setupLoanDetailMocks();
    renderVi('/loans/loan-main');

    const btn = await screen.findByTestId('loan-record-payment');
    expect(btn).toHaveTextContent('Ghi khoản trả');
    await user.click(btn);
    const chooser = await screen.findByRole('dialog');
    await user.click(within(chooser).getByRole('link', { name: label }));

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent(
        `/entries/new?loan=loan-main&part=${part}`,
      );
    });
  });

  it('clicking delete opens the confirm modal and only confirming calls DELETE', async () => {
    const user = userEvent.setup();
    let deleteCount = 0;
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/loans/loan-main': () => Response.json({ loan: mainLoanView }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [] }),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'GET /api/me/personal/categories': () => Response.json({ categories: [], recentIds: [] }),
      'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
      'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'DELETE /api/me/personal/loans/loan-main': () => {
        deleteCount += 1;
        return Response.json({ ok: true });
      },
    });

    renderVi('/loans/loan-main/edit');

    const deleteBtn = await screen.findByTestId('loan-form-delete');
    await user.click(deleteBtn);

    const modal = await screen.findByTestId('loan-delete-modal');
    expect(modal).toHaveTextContent('Xóa khoản vay này?');
    expect(deleteCount).toBe(0);

    await user.click(within(modal).getByTestId('loan-form-delete-confirm'));
    await waitFor(() => {
      expect(deleteCount).toBe(1);
    });
  });

  it('LoanRateSheet keeps typed values when parent re-renders while open', async () => {
    const user = userEvent.setup();
    mockApi({});

    let bumpTick: (() => void) | null = null;
    function Wrapper() {
      const [tick, setTick] = useState(0);
      bumpTick = () => setTick((n) => n + 1);
      return (
        <div data-tick={tick}>
          <LoanRateSheet
            open
            onClose={() => {}}
            loanId="loan-main"
            currentRate={{ partAMicro: 70_000, partBMicro: 25_000 }}
            onSaved={() => {}}
          />
        </div>
      );
    }

    renderAt(<Wrapper />, { route: '/loans/loan-main' });
    act(() => {
      setLang('vi');
    });

    const partB = await screen.findByTestId('loan-rate-part-b');
    await user.clear(partB);
    await user.type(partB, '4.25');
    expect(partB).toHaveValue('4.25');

    act(() => {
      bumpTick?.();
    });
    expect(screen.getByTestId('loan-rate-part-b')).toHaveValue('4.25');
  });

  it('invalid yearly MM-DD shows an inline error and disables save', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    });

    renderVi('/loans/new');

    await user.type(await screen.findByTestId('loan-form-name'), 'HĐ test');
    await user.click(screen.getByRole('radio', { name: 'Năm' }));

    const yearlyInput = await screen.findByTestId('loan-yearly-mmdd');
    await user.clear(yearlyInput);
    await user.type(yearlyInput, '13-45');

    expect(await screen.findByTestId('loan-yearly-error')).toBeInTheDocument();
    expect(screen.getByTestId('loan-form-save')).toBeDisabled();
  });

  it('new loan form starts with empty rate fields and shows inline save-disabled reason', async () => {
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    });

    renderVi('/loans/new');

    const rateA = await screen.findByTestId('loan-form-rate-a');
    const rateB = screen.getByTestId('loan-form-rate-b');
    expect(rateA).toHaveValue('');
    expect(rateB).toHaveValue('');
    expect(screen.getByTestId('loan-form-save')).toBeDisabled();
    expect(screen.getByTestId('loan-form-save-reason')).toBeInTheDocument();
  });

  it('form segmented groups expose role=radiogroup with an accessible name and arrow keys move selection', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    });

    renderVi('/loans/new');

    const scheduleGroup = await screen.findByRole('radiogroup', { name: 'Trả lãi' });
    const monthlyRadio = within(scheduleGroup).getByRole('radio', { name: 'Tháng' });
    const yearlyRadio = within(scheduleGroup).getByRole('radio', { name: 'Năm' });
    expect(monthlyRadio).toHaveAttribute('aria-checked', 'true');

    monthlyRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(yearlyRadio).toHaveAttribute('aria-checked', 'true');
    expect(yearlyRadio).toHaveFocus();

    // "Trả gốc" is a dropdown since spec §18.5
    expect(screen.queryByRole('radiogroup', { name: 'Trả gốc' })).toBeNull();
    expect(screen.getByTestId('loan-form-principal-mode')).toHaveValue('free');
  });

  it('loan page shows the "Lãi phải trả" progress using this loan saved share from planner', async () => {
    setupLoanDetailMocks({
      planner: {
        ...defaultPlanner,
        loans: [
          {
            ...defaultPlanner.loans[0]!,
            saved: 61_750_000,
          },
        ],
      },
    });
    renderVi('/loans/loan-main');

    const progress = await screen.findByTestId('loan-next-bill');
    expect(progress).toHaveTextContent('Lãi phải trả 25/12/2026');
    expect(progress).toHaveTextContent('61.750.000₫');
    expect(progress).toHaveTextContent('247.000.000₫');
    expect(within(progress).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  });

  it('two loans sharing one saving wallet show only this loan share and bill, not the whole wallet', async () => {
    const loanA: ContractLoanView = {
      ...mainLoanView,
      id: 'loan-a',
      name: 'Khoản vay A',
      state: {
        ...mainLoanView.state,
        nextInterestDate: '2026-06-25',
        nextInterestEstimate: 150_000_000,
      },
      upcoming: [{ kind: 'interest', date: '2026-06-25', amount: 150_000_000 }],
    };
    const loanB: ContractLoanView = {
      ...mainLoanView,
      id: 'loan-b',
      name: 'Khoản vay B',
      state: {
        ...mainLoanView.state,
        nextInterestDate: '2026-12-25',
        nextInterestEstimate: 120_000_000,
      },
      upcoming: [{ kind: 'interest', date: '2026-12-25', amount: 120_000_000 }],
    };
    setupLoanDetailMocks({
      loan: loanB,
      loans: [loanA, loanB],
      fund: {
        ...defaultFund,
        have: 200_000_000,
        nextBill: { date: '2026-06-25', amount: 150_000_000, depositBefore: '2026-06-20' },
      },
      planner: {
        ...defaultPlanner,
        loans: [
          {
            ...defaultPlanner.loans[0]!,
            id: 'loan-a',
            name: 'Khoản vay A',
            saved: 150_000_000,
            result: {
              ...defaultPlanner.loans[0]!.result!,
              bills: [{ loanId: 'loan-a', date: '2026-06-25', estimate: 150_000_000 }],
            },
          },
          {
            ...defaultPlanner.loans[0]!,
            id: 'loan-b',
            name: 'Khoản vay B',
            saved: 50_000_000,
            result: {
              ...defaultPlanner.loans[0]!.result!,
              bills: [{ loanId: 'loan-b', date: '2026-12-25', estimate: 120_000_000 }],
            },
          },
        ],
      },
    });
    renderVi('/loans/loan-b');

    const progress = await screen.findByTestId('loan-next-bill');
    expect(progress).toHaveTextContent('Lãi phải trả 25/12/2026');
    expect(progress).toHaveTextContent('50.000.000₫');
    expect(progress).toHaveTextContent('120.000.000₫');
    expect(progress).not.toHaveTextContent('200.000.000₫');
    expect(progress).not.toHaveTextContent('Đã đủ');
    expect(within(progress).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '41');
  });

  it('when loan is missing from planner, falls back to fund.have only if the wallet serves just this loan', async () => {
    setupLoanDetailMocks({
      loans: [mainLoanView],
      planner: { ...defaultPlanner, loans: [] },
      fund: { ...defaultFund, have: 61_750_000 },
    });
    renderVi('/loans/loan-main');

    const progress = await screen.findByTestId('loan-next-bill');
    expect(progress).toHaveTextContent('61.750.000₫');
    expect(progress).toHaveTextContent('247.000.000₫');
  });

  it('when loan is missing from planner and wallet serves multiple loans, hides the bill progress', async () => {
    const secondLoan: ContractLoanBase = {
      ...mainLoanBase,
      id: 'loan-second',
      name: 'Khoản vay 2',
      fundWalletId: 'w-house',
    };
    setupLoanDetailMocks({
      loans: [mainLoanView, secondLoan],
      planner: { ...defaultPlanner, loans: [] },
      fund: { ...defaultFund, have: 200_000_000 },
    });
    renderVi('/loans/loan-main');

    await screen.findByTestId('loan-cover-status');
    expect(screen.queryByTestId('loan-next-bill')).toBeNull();
  });

  it('no next bill means no progress', async () => {
    setupLoanDetailMocks({
      loan: {
        ...mainLoanView,
        state: { ...mainLoanView.state, nextInterestDate: null, nextInterestEstimate: 0 },
        upcoming: [],
      },
      planner: {
        ...defaultPlanner,
        loans: [{ ...defaultPlanner.loans[0]!, planLine: null, result: null }],
      },
    });
    renderVi('/loans/loan-main');
    await screen.findByTestId('loan-cover-status');
    expect(screen.queryByTestId('loan-next-bill')).toBeNull();
  });

  it('fund row shows the saving wallet real name instead of a fixed label', async () => {
    setupLoanDetailMocks({
      wallets: [{ ...wallets[0]!, name: 'Tiết kiệm mua nhà' }],
    });
    renderVi('/loans/loan-main');

    const fundRow = await screen.findByTestId('loan-fund-row');
    await waitFor(() => {
      expect(fundRow).toHaveTextContent('Tiết kiệm mua nhà');
    });
  });

  it('"Xem các khoản đã trả" opens the transactions filtered by contractTagId from part defaults', async () => {
    const user = userEvent.setup();
    setupLoanDetailMocks({
      partDefaults: {
        contractTagId: 'tag-loan',
        principal: { categoryId: null, excludeFromReports: true, tags: ['HĐ-techcombank-hđ-chính', 'Gốc'] },
        interest: { categoryId: null, excludeFromReports: false, tags: ['HĐ-techcombank-hđ-chính', 'Lãi'] },
        fee: { categoryId: null, excludeFromReports: false, tags: ['HĐ-techcombank-hđ-chính', 'Phí'] },
      },
      tags: [],
    });
    renderVi('/loans/loan-main');

    const row = await screen.findByTestId('loan-paid-link');
    expect(row).toHaveTextContent('Xem các khoản đã trả');
    expect(screen.queryByText('Đã trả')).toBeNull();
    expect(screen.queryByTestId('loan-payment-row-pay-1')).toBeNull();

    await user.click(row);
    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/transactions?tag=tag-loan');
    });
  });

  it('hides "Xem các khoản đã trả" when contractTagId is null', async () => {
    setupLoanDetailMocks({
      partDefaults: {
        contractTagId: null,
        principal: { categoryId: null, excludeFromReports: true, tags: ['HĐ-x', 'Gốc'] },
        interest: { categoryId: null, excludeFromReports: false, tags: ['HĐ-x', 'Lãi'] },
        fee: { categoryId: null, excludeFromReports: false, tags: ['HĐ-x', 'Phí'] },
      },
      tags: [{ id: 'tag-x', name: 'HĐ-x', useCount: 1 }],
    });
    renderVi('/loans/loan-main');
    await screen.findByTestId('loan-principal-left');
    await screen.findByTestId('loan-rate-row');
    expect(screen.queryByTestId('loan-paid-link')).toBeNull();
  });

  it('BankFigureSheet lists existing figures and deletes one after confirm', async () => {
    const user = userEvent.setup();
    const deletedFigureIds: string[] = [];
    let currentLoan: ContractLoanView = {
      ...mainLoanView,
      figures: [
        { id: 'fig-1', date: '2026-11-20', principalLeft: 2_550_000_000, interestDue: 240_000_000 },
      ],
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [currentLoan] }),
      'GET /api/me/personal/loans/loan-main': () => Response.json({ loan: currentLoan }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'DELETE /api/me/personal/loans/loan-main/figures/fig-1': () => {
        deletedFigureIds.push('fig-1');
        currentLoan = { ...currentLoan, figures: [] };
        return Response.json({
          ok: true,
          loan: currentLoan,
          change: {
            nextInterest: [240_000_000, 247_000_000],
            endDate: ['2039-03-15', '2039-03-15'],
            coverShort: [0, 0],
          },
        });
      },
    });

    renderVi('/loans/loan-main');

    await user.click(await screen.findByTestId('loan-open-bank-figure'));
    const list = await screen.findByTestId('bank-figure-list');
    expect(within(list).getByTestId('bank-figure-item-fig-1')).toHaveTextContent('2.550.000.000₫');

    await user.click(within(list).getByTestId('bank-figure-delete-fig-1'));
    const modal = await screen.findByTestId('bank-figure-delete-modal');
    expect(deletedFigureIds).toHaveLength(0);

    await user.click(within(modal).getByTestId('bank-figure-delete-confirm'));
    await waitFor(() => {
      expect(deletedFigureIds).toEqual(['fig-1']);
    });
  });

  it('LoanFormScreen sends expected payload on create, hydrates on edit, and hides fee fields in Nâng cao', async () => {
    const user = userEvent.setup();
    const createPayloads: unknown[] = [];
    const editPayloads: unknown[] = [];

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanView] }),
      'GET /api/me/personal/loans/loan-main': () => Response.json({ loan: mainLoanView }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'POST /api/me/personal/loans': (init?: RequestInit) => {
        createPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({ loan: mainLoanView }, { status: 201 });
      },
      'PUT /api/me/personal/loans/loan-main': (init?: RequestInit) => {
        editPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({ loan: mainLoanView }, { status: 200 });
      },
    });

    // 1. Create flow + check Nâng cao hides fee-free-per-year and min-prepay
    renderVi('/loans/new');

    await user.type(await screen.findByTestId('loan-form-name'), 'Vay mua nhà');
    await user.type(screen.getByTestId('loan-form-lender'), 'VCB');
    const principalInput = within(screen.getByTestId('loan-form-principal')).getByRole('textbox');
    await user.type(principalInput, '1500000000');

    const startInput = screen.getByTestId('loan-form-start-date');
    await user.clear(startInput);
    await user.type(startInput, '2026-01-15');
    await user.type(screen.getByTestId('loan-form-end-date'), '2036-01-15');

    const monthlyDayInput = screen.getByLabelText('Ngày trả lãi');
    await user.type(monthlyDayInput, '15');

    await user.type(screen.getByTestId('loan-form-rate-a'), '7.0');
    await user.type(screen.getByTestId('loan-form-rate-b'), '2.5');

    // Open Nâng cao and verify fee fields are hidden
    await user.click(screen.getByRole('button', { name: /Nâng cao/ }));
    expect(screen.queryByText('Miễn phí trả trước / năm')).toBeNull();
    expect(screen.queryByText('Mức trả trước tối thiểu')).toBeNull();
    expect(screen.queryByTestId('loan-day-count-group')).toBeNull();

    await user.click(screen.getByTestId('loan-form-save'));
    await waitFor(() => {
      expect(createPayloads).toHaveLength(1);
    });
    expect(createPayloads[0]).toMatchObject({
      name: 'Vay mua nhà',
      lender: 'VCB',
      principal: 1_500_000_000,
      startDate: '2026-01-15',
      endDate: '2036-01-15',
      interest: { kind: 'monthly', day: 15 },
      principalMode: 'free',
      paidBy: 'owner',
      rates: [{ fromDate: '2026-01-15', partAMicro: 70_000, partBMicro: 25_000 }],
    });

    // 2. Edit hydration flow
    renderVi('/loans/loan-main/edit');
    const nameInput = await screen.findByTestId('loan-form-name');
    await waitFor(() => {
      expect(nameInput).toHaveValue('Techcombank – HĐ chính');
    });
    expect(screen.getByTestId('loan-form-start-date')).toHaveValue('2024-03-15');
    expect(screen.getByTestId('loan-form-end-date')).toHaveValue('2046-12-15');
    expect(screen.getByTestId('loan-yearly-mmdd')).toHaveValue('12-25');

    await user.click(screen.getByTestId('loan-form-save'));
    await waitFor(() => {
      expect(editPayloads).toHaveLength(1);
    });
    expect(editPayloads[0]).toMatchObject({
      name: 'Techcombank – HĐ chính',
      principal: 2_800_000_000,
      startDate: '2024-03-15',
      endDate: '2046-12-15',
      interest: { kind: 'yearly', mmdd: '12-25' },
    });
    expect((editPayloads[0] as Record<string, unknown>).rates).toBeUndefined();
  });

  it('LoanFormScreen sends every: 2 when interval is set to every 2 years', async () => {
    const user = userEvent.setup();
    const createPayloads: unknown[] = [];

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanView] }),
      'GET /api/me/personal/loans/loan-main': () => Response.json({ loan: mainLoanView }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'POST /api/me/personal/loans': (init?: RequestInit) => {
        createPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({ loan: mainLoanView }, { status: 201 });
      },
    });

    renderVi('/loans/new');

    await user.type(await screen.findByTestId('loan-form-name'), 'Vay 2 năm trả lãi');
    const principalInput = within(screen.getByTestId('loan-form-principal')).getByRole('textbox');
    await user.type(principalInput, '1000000000');

    const startInput = screen.getByTestId('loan-form-start-date');
    await user.clear(startInput);
    await user.type(startInput, '2026-01-15');
    await user.type(screen.getByTestId('loan-form-end-date'), '2036-01-15');

    await user.click(screen.getByRole('radio', { name: 'Năm' }));
    await user.type(await screen.findByTestId('loan-yearly-mmdd'), '12-25');
    await user.selectOptions(screen.getByTestId('loan-interest-every'), '2');

    await user.type(screen.getByTestId('loan-form-rate-a'), '7.0');
    await user.type(screen.getByTestId('loan-form-rate-b'), '2.5');

    await user.click(screen.getByTestId('loan-form-save'));
    await waitFor(() => {
      expect(createPayloads).toHaveLength(1);
    });
    expect(createPayloads[0]).toMatchObject({
      interest: { kind: 'yearly', mmdd: '12-25', every: 2 },
    });
  });

  it('loan-next-bill labels saved/needed numbers, names progressbar, and points to the next bill when covered', async () => {
    setupLoanDetailMocks({
      planner: {
        ...defaultPlanner,
        loans: [
          {
            ...defaultPlanner.loans[0]!,
            saved: 310_000_000,
            result: {
              ...defaultPlanner.loans[0]!.result!,
              bills: [
                { loanId: 'loan-main', date: '2026-12-25', estimate: 251_151_370 },
                { loanId: 'loan-main', date: '2027-12-25', estimate: 220_000_000 },
              ],
            },
          },
        ],
      },
    });
    renderVi('/loans/loan-main');

    const billCard = await screen.findByTestId('loan-next-bill');
    expect(billCard).toHaveTextContent('Đã có 310.000.000₫ / cần 251.151.370₫');
    expect(within(billCard).getByTestId('loan-next-bill-after')).toHaveTextContent(
      'Tiền để dành tiếp theo cho kỳ 25/12/2027.',
    );
    const bar = within(billCard).getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-label', 'Lãi phải trả 25/12/2026');
    expect(bar).toHaveAttribute('aria-valuetext', 'Đã có 310.000.000₫ / cần 251.151.370₫');
  });
});
