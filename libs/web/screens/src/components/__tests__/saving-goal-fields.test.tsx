import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatMoney, formatVnd, type ReportData, type ReportQuery, type WalletDetailView } from '@cc/core';
import type { AllocPlanView } from '@cc/core-allocation';
import type { ApiClientError } from '@cc/web-data-access/client';
import type { ReportHookOptions } from '@cc/web-data-access/reports';
import { mockApi as mockUnauthenticatedApi, renderAt } from '../../test/render';
import { SavingGoalFields, goalDraftFrom, readGoalDraft } from '../SavingGoalFields';
import { WalletForm } from '../WalletForm';

const mockUsePersonalReport = vi.fn<
  (
    query: ReportQuery,
    opts?: ReportHookOptions,
  ) => {
    data: ReportData | undefined;
    tagFirstDates: Record<string, string> | undefined;
    isPending: boolean;
    error: ApiClientError | null;
    source: 'copy' | 'server' | 'pending';
    refetch: () => void;
  }
>();

vi.mock('@cc/web-data-access/reports', () => ({
  usePersonalReport: (query: ReportQuery, opts?: ReportHookOptions) =>
    mockUsePersonalReport(query, opts),
}));

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': { user: { id: 'saving-owner', name: 'Owner', consentAt: '2026-01-01' }, personalArea: true },
    ...routes,
  });
}

function makePlan(o: Partial<AllocPlanView> = {}): AllocPlanView {
  return {
    id: 'plan-1',
    name: 'Monthly',
    isCurrent: true,
    sortOrder: 0,
    leanPreset: 'normal',
    roundStep: 10_000,
    trigger: { ruleId: null, categoryId: null, walletId: null, dayOfMonth: 5 },
    fixed: [],
    kinds: [],
    walletIds: ['w-save'],
    ...o,
  };
}

function makeReportData(previousSpent: number): ReportData {
  return {
    period: {
      mode: 'month',
      from: '2027-01-01',
      to: '2027-01-31',
      effectiveTo: '2027-01-05',
      inProgress: true,
      granularity: 'day',
      previous: { from: '2026-12-01', to: '2026-12-31', effectiveTo: '2026-12-31' },
      baselines: [],
    },
    currency: 'VND',
    approximate: false,
    singleWallet: null,
    totals: { spent: previousSpent, income: 0, net: -previousSpent },
    perCurrency: [],
    previousDelta: {
      previousSpent,
      previousIncome: 0,
      spentDiff: 0,
      incomeDiff: 0,
      spentPct: null,
      incomePct: null,
    },
    baseline3m: {
      previousSpent,
      previousIncome: 0,
      spentDiff: 0,
      incomeDiff: 0,
      spentPct: null,
      incomePct: null,
      historyCount: 3,
    },
    unratedWallets: [],
    countedCount: 0,
    hasAnyUnratedOnly: false,
    healthSeries: [],
    spendingByCategory: [],
    incomeByCategory: [],
    tags: { expense: [], income: [], hasMultiTagOverlap: false },
    walletBalance: null,
    countedRows: [],
  };
}

function savingWallet(over: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'w-save',
    name: 'Quỹ dự phòng',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 0,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bg-avatar-2',
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    savingGoal: null,
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 5, 10, 0, 0));
  mockUsePersonalReport.mockReturnValue({
    data: makeReportData(10_000_000),
    tagFirstDates: undefined,
    isPending: false,
    error: null,
    source: 'server',
    refetch: vi.fn(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mockUsePersonalReport.mockReset();
});

describe('goalDraftFrom / readGoalDraft', () => {
  it('reads disabled draft as valid null input', () => {
    expect(readGoalDraft({ enabled: false, amountText: '', date: '' }, 'VND')).toEqual({
      valid: true,
      input: null,
    });
  });

  it('rejects empty, zero, and malformed date when enabled', () => {
    expect(readGoalDraft({ enabled: true, amountText: '', date: '' }, 'VND')).toEqual({
      valid: false,
      input: null,
    });
    expect(readGoalDraft({ enabled: true, amountText: '0', date: '' }, 'VND')).toEqual({
      valid: false,
      input: null,
    });
    expect(readGoalDraft({ enabled: true, amountText: '1000000', date: '2027-1-1' }, 'VND')).toEqual({
      valid: false,
      input: null,
    });
  });

  it('accepts valid amount with empty date as null targetDate and never includes restart', () => {
    const res = readGoalDraft({ enabled: true, amountText: '12000000', date: '' }, 'VND');
    expect(res).toEqual({
      valid: true,
      input: { targetAmount: 12_000_000, targetDate: null },
    });
    expect(res.input).not.toHaveProperty('restart');
  });

  it('round-trips a stored goal with a null date', () => {
    const draft = goalDraftFrom(
      { targetAmount: 50_000_000, targetDate: null, reached: false, saved: 10_000_000 },
      'VND',
    );
    expect(draft.enabled).toBe(true);
    expect(draft.date).toBe('');
    expect(readGoalDraft(draft, 'VND')).toEqual({
      valid: true,
      input: { targetAmount: 50_000_000, targetDate: null },
    });
  });
});

describe('WalletForm & SavingGoalFields', () => {
  it('an empty date is valid and sent as null', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
    });
    const onClose = vi.fn();

    renderAt(<WalletForm open onClose={onClose} />);

    await user.type(screen.getByTestId('wallet-form-name'), 'Emergency');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    await user.click(screen.getByTestId('wallet-form-goal-target'));
    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');

    expect(screen.getByTestId('wallet-form-goal-date')).toHaveValue('');
    expect(screen.queryByTestId('wallet-form-goal-clear-date')).not.toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-submit')).toBeEnabled();

    await user.click(screen.getByTestId('wallet-form-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());

    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/personal/wallets/add');
    expect(post?.body).toMatchObject({
      kind: 'saving',
      savingGoal: { targetAmount: 50_000_000, targetDate: null },
    });
    expect((post?.body as { savingGoal?: Record<string, unknown> })?.savingGoal).not.toHaveProperty('restart');
  });

  it('the clear button empties the date', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={savingWallet({
      savingGoal: { targetAmount: 12_000_000, targetDate: '2027-06-20', reached: false, saved: 0 },
    })} />);

    expect(screen.getByTestId('wallet-form-goal-date')).toHaveValue('2027-06-20');
    const clearBtn = screen.getByTestId('wallet-form-goal-clear-date');
    await user.click(clearBtn);

    expect(screen.getByTestId('wallet-form-goal-date')).toHaveValue('');
    expect(screen.queryByTestId('wallet-form-goal-clear-date')).not.toBeInTheDocument();
  });

  it('a zero or empty amount cannot be saved', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    await user.type(screen.getByTestId('wallet-form-name'), 'Laptop');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    await user.click(screen.getByTestId('wallet-form-goal-target'));

    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();

    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '0');
    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();
  });

  it('the info icon opens the tips, and no tip is a button', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} initialKind="saving" />);

    const tipsBtn = screen.getByTestId('wallet-form-goal-tips');
    expect(tipsBtn).toHaveAttribute('aria-label', 'Goal tips');
    await user.click(tipsBtn);

    const dialog = (await screen.findByText('Buying something?')).closest<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toContainElement(screen.getByTestId('wallet-form-name'));
    expect(dialog).toHaveTextContent('Emergency fund?');
    expect(dialog).toHaveTextContent(`about 6 months of spending (≈ ${formatVnd(60_000_000)})`);
    expect(dialog).toHaveTextContent('Investing or bank saving?');
    expect(dialog).toHaveTextContent('Paying a loan?');
    expect(within(dialog).queryAllByRole('button')).toHaveLength(0);
    expect(within(dialog).queryAllByRole('link')).toHaveLength(0);
  });

  it('spending is requested only after opening', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} initialKind="saving" />);

    expect(mockUsePersonalReport).toHaveBeenCalled();
    expect(mockUsePersonalReport.mock.calls.every(([, opts]) => opts?.enabled === false)).toBe(true);

    await user.click(screen.getByTestId('wallet-form-goal-tips'));
    await waitFor(() => {
      expect(mockUsePersonalReport.mock.calls.some(([, opts]) => opts?.enabled === true)).toBe(true);
    });
  });

  it('the payday line follows the draft', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} initialKind="saving" />);

    await user.click(screen.getByTestId('wallet-form-goal-target'));
    expect(screen.queryByTestId('wallet-form-goal-payday')).not.toBeInTheDocument();

    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '12000000');
    await user.type(screen.getByTestId('wallet-form-goal-date'), '2027-06-20');

    const line = await screen.findByTestId('wallet-form-goal-payday');
    expect(line).toHaveTextContent(
      `Each payday will suggest about ${formatMoney(2_000_000, 'VND')} until 20/06/2027`,
    );
  });

  it('the form shows no plan link', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [] },
    });

    renderAt(
      <WalletForm
        open
        onClose={() => {}}
        wallet={savingWallet({
          savingGoal: { targetAmount: 12_000_000, targetDate: null, reached: false, saved: 0 },
        })}
      />,
    );

    const line = await screen.findByTestId('wallet-form-goal-payday');
    expect(line).toHaveTextContent("You have no allocation plan yet, so payday won't add to it");
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('saving a finished goal unchanged sends the same amount and date, without restart', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      balance: 0,
      vndValue: 0,
      savingGoal: { targetAmount: 12_000_000, targetDate: '2027-06-20', reached: true, saved: 0 },
    });
    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
      'PATCH /api/me/personal/wallets/w-save': { wallet },
    });
    const onClose = vi.fn();

    renderAt(<WalletForm open onClose={onClose} wallet={wallet} />);

    const line = await screen.findByTestId('wallet-form-goal-payday');
    expect(line).toHaveTextContent("Goal reached, so payday won't add more");

    await user.click(screen.getByTestId('wallet-form-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());

    const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-save');
    expect(patch?.body).toMatchObject({
      savingGoal: { targetAmount: 12_000_000, targetDate: '2027-06-20' },
    });
    expect((patch?.body as { savingGoal?: Record<string, unknown> })?.savingGoal).not.toHaveProperty('restart');
  });

  it('treats a finished goal as not reached once the draft amount or date changes', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      balance: 0,
      vndValue: 0,
      savingGoal: { targetAmount: 12_000_000, targetDate: '2027-06-20', reached: true, saved: 0 },
    });
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);

    expect(await screen.findByTestId('wallet-form-goal-payday')).toHaveTextContent(
      "Goal reached, so payday won't add more",
    );

    const amountInput = screen.getByTestId('wallet-form-goal-amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '18000000');

    expect(await screen.findByTestId('wallet-form-goal-payday')).toHaveTextContent(
      `Each payday will suggest about ${formatMoney(3_000_000, 'VND')} until 20/06/2027`,
    );
  });

  it('the "Use for allocation" block is gone for every wallet type', () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    for (const kind of ['everyday', 'investment', 'saving'] as const) {
      const { unmount } = renderAt(<WalletForm open onClose={() => {}} initialKind={kind} />);
      expect(screen.queryByTestId('wallet-alloc-section')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('with hideSwitch, hides the switch and always shows the fields, label and info icon', () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    renderAt(
      <SavingGoalFields
        draft={{ enabled: true, amountText: '', date: '' }}
        onChange={() => {}}
        currency="VND"
        walletId="w-save"
        saved={0}
        reached={false}
        rate={{ currency: 'VND', balance: 0, vndValue: 0 }}
        hideSwitch
      />,
    );

    expect(screen.queryByTestId('wallet-form-goal-target')).not.toBeInTheDocument();
    expect(screen.getByText('Goal tips')).toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-goal-tips')).toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-goal-amount-input')).toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-goal-date')).toBeInTheDocument();
  });

  it('queries active deposits only for an existing saving wallet without a goal while open', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
      'GET /api/me/personal/deposits': {
        deposits: [
          {
            id: 'dep-1',
            walletId: 'w-save',
            amount: 40_000_000,
            status: 'active',
            startDate: '2026-12-01',
            endDate: '2027-06-01',
            rateBps: 500,
            autoRenew: false,
            expectedInterest: 1_000_000,
            closedOn: null,
            actualInterest: null,
            reservationId: null,
          },
        ],
      },
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={savingWallet({ balance: 10_000_000, savingGoal: null })} />);

    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/me/personal/deposits')).toBe(true);
    });

    await user.click(screen.getByTestId('wallet-form-goal-target'));
    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');

    expect(await screen.findByTestId('wallet-form-goal-payday')).toHaveTextContent(
      'Full for now. Payday adds to it again if you use some',
    );
  });
});
