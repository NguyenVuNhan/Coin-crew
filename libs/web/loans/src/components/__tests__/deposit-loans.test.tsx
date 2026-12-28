import { useState, type JSX } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ContractLoanBase, TermDepositView } from '@cc/core';
import type { LoanSavingsPlan } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { DepositLoanRow } from '../DepositLoanRow';
import {
  joinNames,
  loansAddUp,
  loansForSaveAgain,
  loansFromDeposit,
  loansInput,
  NO_LOANS,
  sameLoans,
  type DepositLoans,
} from '../depositLoans';

const today = '2026-12-28';
const walletId = 'w-sav';

function makeLoan(id: string, name: string, over: Partial<ContractLoanBase> = {}): ContractLoanBase {
  return {
    id,
    name,
    lender: 'Bank',
    principal: 500_000_000,
    totalDisbursed: 500_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'fixed', rateBps: 750, dueDay: 15, everyMonths: 1 },
    principalMode: 'annuity',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    minPrincipalPerYear: 0,
    paidBy: 'self',
    fundWalletId: null,
    archivedAt: null,
    rates: [],
    fees: [],
    figures: [],
    state: 'active',
    createdAt: today,
    updatedAt: today,
    ...over,
  } as ContractLoanBase;
}

function makeD1Plan(names = { h: 'House loan', c: 'Car loan' }): LoanSavingsPlan {
  return {
    today,
    loans: [
      {
        id: 'loan-h',
        name: names.h,
        outstandingPrincipal: 500_000_000,
        bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }],
      },
      {
        id: 'loan-c',
        name: names.c,
        outstandingPrincipal: 300_000_000,
        bills: [{ id: 'b-c', date: '2027-09-01', amount: 85_000_000 }],
      },
    ],
    savings: [],
    returned: [],
  };
}

function makeD3Plan(names = { h: 'House loan', c: 'Car loan' }): LoanSavingsPlan {
  return {
    today,
    loans: [
      {
        id: 'loan-h',
        name: names.h,
        outstandingPrincipal: 500_000_000,
        bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }],
      },
      {
        id: 'loan-c',
        name: names.c,
        outstandingPrincipal: 300_000_000,
        bills: [{ id: 'b-c', date: '2027-06-01', amount: 85_000_000 }],
      },
    ],
    savings: [],
    returned: [],
  };
}

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'dep-1',
    walletId,
    cashWalletId: null,
    amount: 100_000_000,
    rateBps: 520,
    startDate: '2026-12-28',
    endDate: '2027-06-28',
    note: null,
    loanId: null,
    status: 'active',
    interest: 2_600_000,
    returnAmount: 102_600_000,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...over,
  };
}

function mockMe(routes: Parameters<typeof mockApi>[0]) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: '2026-01-01' } },
    ...routes,
  });
}

function ControlledRow({
  initial = NO_LOANS,
  initialAmount = 100_000_000,
  endDate = '2027-06-28',
  onChangeSpy,
}: {
  initial?: DepositLoans;
  initialAmount?: number;
  endDate?: string | null;
  onChangeSpy?: (next: DepositLoans) => void;
}): JSX.Element {
  const [value, setValue] = useState<DepositLoans>(initial);
  const [amount, setAmount] = useState<number>(initialAmount);
  return (
    <div>
      <button
        type="button"
        data-testid="set-amount-120"
        onClick={() => setAmount(120_000_000)}
      >
        Set 120M
      </button>
      <DepositLoanRow
        value={value}
        onChange={(next) => {
          setValue(next);
          onChangeSpy?.(next);
        }}
        amount={amount}
        walletId={walletId}
        startDate={today}
        endDate={endDate}
        ownCashUsed={amount}
      />
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0, 0));
  setLang('en');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('depositLoans helpers', () => {
  it('loansInput formats none, one, automatic, and typed links', () => {
    expect(loansInput(NO_LOANS)).toEqual({ loanId: null, loans: [] });
    expect(
      loansInput({ mode: 'auto', loans: [{ loanId: 'loan-h', amountText: '' }] }),
    ).toEqual({ loanId: 'loan-h', loans: [{ loanId: 'loan-h' }] });
    expect(
      loansInput({
        mode: 'auto',
        loans: [
          { loanId: 'loan-h', amountText: '' },
          { loanId: 'loan-c', amountText: '' },
        ],
      }),
    ).toEqual({
      loanId: 'loan-h',
      loans: [{ loanId: 'loan-h' }, { loanId: 'loan-c' }],
    });
    expect(
      loansInput({
        mode: 'typed',
        loans: [
          { loanId: 'loan-h', amountText: '30000000' },
          { loanId: 'loan-c', amountText: '70000000' },
        ],
      }),
    ).toEqual({
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 30_000_000 },
        { loanId: 'loan-c', amount: 70_000_000 },
      ],
    });
  });

  it('loansFromDeposit reads old loanId and new loanLinks', () => {
    expect(loansFromDeposit(makeDeposit({ loanId: null }))).toEqual(NO_LOANS);
    expect(loansFromDeposit(makeDeposit({ loanId: 'loan-h' }))).toEqual({
      mode: 'auto',
      loans: [{ loanId: 'loan-h', amountText: '' }],
    });
    expect(
      loansFromDeposit(
        makeDeposit({
          loanId: 'loan-h',
          loanLinks: [
            { loanId: 'loan-h', typedAmount: null, finalAmount: null },
            { loanId: 'loan-c', typedAmount: null, finalAmount: null },
          ],
        }),
      ),
    ).toEqual({
      mode: 'auto',
      loans: [
        { loanId: 'loan-h', amountText: '' },
        { loanId: 'loan-c', amountText: '' },
      ],
    });
    expect(
      loansFromDeposit(
        makeDeposit({
          loanId: 'loan-h',
          loanLinks: [
            { loanId: 'loan-h', typedAmount: 30_000_000, finalAmount: null },
            { loanId: 'loan-c', typedAmount: 70_000_000, finalAmount: null },
          ],
        }),
      ),
    ).toEqual({
      mode: 'typed',
      loans: [
        { loanId: 'loan-h', amountText: '30000000' },
        { loanId: 'loan-c', amountText: '70000000' },
      ],
    });
  });

  it('loansForSaveAgain keeps active loans and splits typed final shares proportionally', () => {
    const active = new Set(['loan-h', 'loan-c']);
    const typedDep = makeDeposit({
      status: 'matured',
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 50_000_000, finalAmount: 50_000_000 },
        { loanId: 'loan-x', typedAmount: 30_000_000, finalAmount: 30_000_000 },
        { loanId: 'loan-c', typedAmount: 20_000_000, finalAmount: 20_000_000 },
      ],
    });
    expect(loansForSaveAgain(typedDep, active, 70_000_000)).toEqual({
      mode: 'typed',
      loans: [
        { loanId: 'loan-h', amountText: '50000000' },
        { loanId: 'loan-c', amountText: '20000000' },
      ],
    });
    // One active loan left drops back to automatic
    expect(loansForSaveAgain(typedDep, new Set(['loan-h']), 70_000_000)).toEqual({
      mode: 'auto',
      loans: [{ loanId: 'loan-h', amountText: '' }],
    });
    // Automatic stays automatic
    const autoDep = makeDeposit({
      status: 'matured',
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: 60_000_000 },
        { loanId: 'loan-c', typedAmount: null, finalAmount: 40_000_000 },
      ],
    });
    expect(loansForSaveAgain(autoDep, active, 102_600_000)).toEqual({
      mode: 'auto',
      loans: [
        { loanId: 'loan-h', amountText: '' },
        { loanId: 'loan-c', amountText: '' },
      ],
    });
  });

  it('loansAddUp, sameLoans, and joinNames work across edge cases', () => {
    expect(loansAddUp(NO_LOANS, 0)).toBe(true);
    expect(
      loansAddUp({ mode: 'typed', loans: [{ loanId: 'loan-h', amountText: '' }] }, 100),
    ).toBe(true);
    expect(
      loansAddUp(
        {
          mode: 'typed',
          loans: [
            { loanId: 'loan-h', amountText: '60000000' },
            { loanId: 'loan-c', amountText: '40000000' },
          ],
        },
        100_000_000,
      ),
    ).toBe(true);
    expect(
      loansAddUp(
        {
          mode: 'typed',
          loans: [
            { loanId: 'loan-h', amountText: '60000000' },
            { loanId: 'loan-c', amountText: '30000000' },
          ],
        },
        100_000_000,
      ),
    ).toBe(false);

    expect(
      sameLoans(
        { mode: 'auto', loans: [{ loanId: 'loan-h', amountText: '' }] },
        { mode: 'typed', loans: [{ loanId: 'loan-h', amountText: '50' }] },
      ),
    ).toBe(true);
    expect(
      sameLoans(
        {
          mode: 'auto',
          loans: [
            { loanId: 'loan-h', amountText: '' },
            { loanId: 'loan-c', amountText: '' },
          ],
        },
        {
          mode: 'auto',
          loans: [
            { loanId: 'loan-c', amountText: '' },
            { loanId: 'loan-h', amountText: '' },
          ],
        },
      ),
    ).toBe(false);

    expect(joinNames([], 'en')).toBe('');
    expect(joinNames(['House'], 'en')).toBe('House');
    expect(joinNames(['House', 'Car'], 'en')).toBe('House and Car');
    expect(joinNames(['House', 'Car', 'Study'], 'en')).toBe('House, Car and Study');
    expect(joinNames(['Vay nhà', 'Vay xe', 'Vay học'], 'vi')).toBe('Vay nhà, Vay xe và Vay học');
  });
});

describe('DepositLoanRow — card and picker', () => {
  it('shows the D1 card and changing the amount updates shares without a new request', async () => {
    const api = mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });

    const user = userEvent.setup();
    renderAt(<ControlledRow initialAmount={100_000_000} />);

    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(screen.getByTestId('deposit-loans-done'));

    const card = await screen.findByTestId('deposit-loans-card');
    expect(card).toHaveTextContent('Saving for 2 loans');
    expect(card).toHaveTextContent('House loan');
    expect(card).toHaveTextContent('payment due 15/07/2027');
    expect(screen.getByTestId('deposit-loans-share-loan-h')).toHaveTextContent('60.000.000₫');
    expect(card).toHaveTextContent('Car loan');
    expect(card).toHaveTextContent('payment due 01/09/2027');
    expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('40.000.000₫');
    expect(card).toHaveTextContent(
      'Divided automatically: the payment that comes first is filled first. Every đồng counts once.',
    );

    const planCallsBefore = api.calls.filter((c) => c.path === '/api/me/personal/loan-savings').length;
    expect(planCallsBefore).toBe(1);

    await user.click(screen.getByTestId('set-amount-120'));
    expect(screen.getByTestId('deposit-loans-share-loan-h')).toHaveTextContent('60.000.000₫');
    expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('60.000.000₫');
    expect(api.calls.filter((c) => c.path === '/api/me/personal/loan-savings')).toHaveLength(
      planCallsBefore,
    );
  });

  it('handles typed amounts that are short, over, zero, and exact', async () => {
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });

    const user = userEvent.setup();
    renderAt(
      <ControlledRow
        initial={{
          mode: 'auto',
          loans: [
            { loanId: 'loan-h', amountText: '' },
            { loanId: 'loan-c', amountText: '' },
          ],
        }}
        initialAmount={100_000_000}
      />,
    );

    await screen.findByTestId('deposit-loans-share-loan-h');
    await user.click(screen.getByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loans-mode-typed'));

    const houseInput = await screen.findByTestId('deposit-loans-amount-loan-h');
    const carInput = screen.getByTestId('deposit-loans-amount-loan-c');
    expect(houseInput).toHaveValue('60.000.000');
    expect(carInput).toHaveValue('40.000.000');
    expect(screen.getByTestId('deposit-loans-done')).toBeEnabled();

    // Short: 30M + 40M = 70M (30M left)
    await user.clear(houseInput);
    await user.type(houseInput, '30000000');
    const sumEl = screen.getByTestId('deposit-loans-sum');
    expect(sumEl).toHaveAttribute('role', 'status');
    expect(sumEl).toHaveTextContent('30.000.000₫ left to divide.');
    expect(screen.getByTestId('deposit-loans-done')).toBeDisabled();

    // Over: 80M + 40M = 120M (20M more)
    await user.clear(houseInput);
    await user.type(houseInput, '80000000');
    expect(sumEl).toHaveTextContent('20.000.000₫ more than the saving.');
    expect(screen.getByTestId('deposit-loans-done')).toBeDisabled();

    // Zero / empty: 100M + 0
    await user.clear(houseInput);
    await user.type(houseInput, '100000000');
    await user.clear(carInput);
    await user.type(carInput, '0');
    expect(sumEl).toHaveTextContent('Type an amount for Car loan, or untick it.');
    expect(screen.getByTestId('deposit-loans-done')).toBeDisabled();

    // Exact: 30M + 70M = 100M
    await user.clear(houseInput);
    await user.type(houseInput, '30000000');
    await user.clear(carInput);
    await user.type(carInput, '70000000');
    expect(screen.getByTestId('deposit-loans-done')).toBeEnabled();

    await user.click(screen.getByTestId('deposit-loans-done'));
    expect(screen.getByTestId('deposit-loans-share-loan-h')).toHaveTextContent('30.000.000₫');
    expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('70.000.000₫');
    expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent(
      'Divided by the amounts you typed. Every đồng counts once.',
    );

    // Changing saving amount after typing shows mismatch and Divide again reopens picker
    await user.click(screen.getByTestId('set-amount-120'));
    const mismatch = screen.getByTestId('deposit-loans-mismatch');
    expect(mismatch).toHaveAttribute('role', 'status');
    expect(mismatch).toHaveTextContent(
      'You divided 100.000.000₫, but the saving is 120.000.000₫. Divide it again before saving.',
    );
    await user.click(within(mismatch).getByRole('button', { name: 'Divide again' }));
    expect(await screen.findByTestId('deposit-loans-done')).toBeDisabled();
  });

  it('closing without Done discards changes and returns focus to the card', async () => {
    const onChangeSpy = vi.fn();
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });

    const user = userEvent.setup();
    renderAt(
      <ControlledRow
        initial={{
          mode: 'auto',
          loans: [
            { loanId: 'loan-h', amountText: '' },
            { loanId: 'loan-c', amountText: '' },
          ],
        }}
        onChangeSpy={onChangeSpy}
      />,
    );

    const trigger = await screen.findByTestId('deposit-loan-row');
    await user.click(trigger);

    // Untick Car loan, then press Escape
    await user.click(await screen.findByTestId('deposit-loan-option-loan-c'));
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByTestId('deposit-loans-done')).not.toBeInTheDocument(),
    );
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent('Saving for 2 loans');
    expect(screen.getByTestId('deposit-loan-row')).toHaveFocus();

    // Reopen: Car loan is still ticked; close via Close button
    await user.click(screen.getByTestId('deposit-loan-row'));
    const carBox = await screen.findByRole('checkbox', { name: /^Car loan,/ });
    expect(carBox).toBeChecked();
    await user.click(carBox);
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() =>
      expect(screen.queryByTestId('deposit-loans-done')).not.toBeInTheDocument(),
    );
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent('Saving for 2 loans');
    expect(screen.getByTestId('deposit-loan-row')).toHaveFocus();
  });

  it('unticking everything and tapping Done removes the link', async () => {
    const onChangeSpy = vi.fn();
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });

    const user = userEvent.setup();
    renderAt(
      <ControlledRow
        initial={{
          mode: 'auto',
          loans: [
            { loanId: 'loan-h', amountText: '' },
            { loanId: 'loan-c', amountText: '' },
          ],
        }}
        onChangeSpy={onChangeSpy}
      />,
    );

    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(screen.getByTestId('deposit-loans-done'));

    expect(onChangeSpy).toHaveBeenCalledWith(NO_LOANS);
    expect(screen.queryByTestId('deposit-loans-card')).not.toBeInTheDocument();
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('None');
  });

  it('enforces the limit of 10 loans', async () => {
    const elevenLoans = Array.from({ length: 11 }, (_, i) =>
      makeLoan(`loan-${i + 1}`, `Loan ${i + 1}`),
    );
    const plan: LoanSavingsPlan = {
      today,
      loans: elevenLoans.map((l) => ({
        id: l.id,
        name: l.name,
        outstandingPrincipal: 100_000_000,
        bills: [],
      })),
      savings: [],
      returned: [],
    };
    mockMe({
      'GET /api/me/personal/loans': { loans: elevenLoans },
      'GET /api/me/personal/loan-savings': plan,
    });

    const user = userEvent.setup();
    renderAt(<ControlledRow />);

    await user.click(await screen.findByTestId('deposit-loan-row'));
    for (let i = 1; i <= 10; i++) {
      await user.click(await screen.findByTestId(`deposit-loan-option-loan-${i}`));
    }

    const eleventhCheckbox = screen.getByRole('checkbox', { name: /^Loan 11,/ });
    expect(eleventhCheckbox).toBeDisabled();
    expect(screen.getByText('Choose up to 10 loans.')).toBeVisible();

    // Unticking one re-enables the 11th
    await user.click(screen.getByTestId('deposit-loan-option-loan-10'));
    expect(eleventhCheckbox).toBeEnabled();
    expect(screen.queryByText('Choose up to 10 loans.')).not.toBeInTheDocument();
  });

  it("shows D3's warning in both English and Vietnamese, and none for an ended saving", async () => {
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD3Plan(),
    });

    const initial: DepositLoans = {
      mode: 'auto',
      loans: [
        { loanId: 'loan-h', amountText: '' },
        { loanId: 'loan-c', amountText: '' },
      ],
    };

    const first = renderAt(<ControlledRow initial={initial} endDate="2027-06-28" />);
    const enWarning = await screen.findByTestId('deposit-loan-warning');
    expect(enWarning).toHaveAttribute('role', 'status');
    expect(enWarning).toHaveTextContent(
      'Ends after the payment for Car loan (01/06/2027). It will be too late for that payment. House loan: still on time.',
    );
    first.unmount();

    // Vietnamese names and copy
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'Vay mua nhà'), makeLoan('loan-c', 'Vay mua xe')],
      },
      'GET /api/me/personal/loan-savings': makeD3Plan({ h: 'Vay mua nhà', c: 'Vay mua xe' }),
    });
    const second = renderAt(<ControlledRow initial={initial} endDate="2027-06-28" />);
    act(() => {
      setLang('vi');
    });
    const viWarning = await screen.findByTestId('deposit-loan-warning');
    expect(viWarning).toHaveTextContent(
      'Đáo hạn sau kỳ của Vay mua xe (01/06/2027). Khoản gửi không kịp trả kỳ đó. Vay mua nhà vẫn kịp.',
    );
    second.unmount();

    // Ended saving shows no warning
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD3Plan(),
    });
    renderAt(<ControlledRow initial={initial} endDate={today} />);
    await screen.findByTestId('deposit-loans-share-loan-h');
    expect(screen.queryByTestId('deposit-loan-warning')).not.toBeInTheDocument();
  });

  it('names each checkbox with the loan and what it still needs in both languages', async () => {
    const plan: LoanSavingsPlan = {
      today,
      loans: [
        {
          id: 'loan-h',
          name: 'House loan',
          outstandingPrincipal: 500_000_000,
          bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }],
        },
        {
          id: 'loan-c',
          name: 'Car loan',
          outstandingPrincipal: 300_000_000,
          bills: [{ id: 'b-c', date: '2027-09-01', amount: 50_000_000 }],
        },
        {
          id: 'loan-r',
          name: 'Repair loan',
          outstandingPrincipal: 100_000_000,
          bills: [],
        },
      ],
      savings: [
        {
          id: 'sav-c',
          walletId,
          amount: 50_000_000,
          endDate: '2027-08-01',
          createdAt: '2026-12-01T00:00:00.000Z',
          links: [{ loanId: 'loan-c', typedAmount: null }],
        },
      ],
      returned: [],
    };
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [
          makeLoan('loan-h', 'House loan'),
          makeLoan('loan-c', 'Car loan'),
          makeLoan('loan-r', 'Repair loan'),
        ],
      },
      'GET /api/me/personal/loan-savings': plan,
    });

    const user = userEvent.setup();
    renderAt(<ControlledRow />);

    await user.click(await screen.findByTestId('deposit-loan-row'));
    expect(
      await screen.findByRole('checkbox', { name: 'House loan, 60.000.000₫ short' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Car loan, covered' })).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Repair loan, no payment planned' }),
    ).toBeInTheDocument();

    act(() => {
      setLang('vi');
    });
    expect(
      screen.getByRole('checkbox', { name: 'House loan, còn thiếu 60.000.000₫' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Car loan, đã đủ' })).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Repair loan, chưa có kỳ trả' }),
    ).toBeInTheDocument();
  });

  it('works with keyboard only: Tab order, Space to tick, arrows for mode, Enter to apply, focus back to card', async () => {
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });

    const user = userEvent.setup();
    renderAt(<ControlledRow initialAmount={100_000_000} />);

    const opener = await screen.findByTestId('deposit-loan-row');
    opener.focus();
    expect(opener).toHaveFocus();
    await user.keyboard('{Enter}');

    const houseBox = await screen.findByRole('checkbox', { name: 'House loan, 60.000.000₫ short' });
    const carBox = screen.getByRole('checkbox', { name: 'Car loan, 85.000.000₫ short' });

    // Move past the sheet close button if it took initial focus
    if (document.activeElement !== houseBox) {
      await user.tab();
    }
    expect(houseBox).toHaveFocus();
    await user.keyboard(' ');
    expect(houseBox).toBeChecked();

    await user.tab();
    expect(carBox).toHaveFocus();
    await user.keyboard(' ');
    expect(carBox).toBeChecked();

    await user.tab();
    expect(screen.getByTestId('deposit-loans-mode-auto')).toHaveFocus();
    // Radix moves focus after the key press and selects only while the key is down.
    await user.keyboard('{ArrowRight>}');
    await waitFor(() => expect(screen.getByTestId('deposit-loans-mode-typed')).toBeChecked());
    await user.keyboard('{/ArrowRight}');

    await user.tab();
    expect(screen.getByTestId('deposit-loans-amount-loan-h')).toHaveFocus();

    await user.tab();
    expect(screen.getByTestId('deposit-loans-amount-loan-c')).toHaveFocus();

    await user.tab();
    expect(screen.getByTestId('deposit-loans-done')).toHaveFocus();
    await user.keyboard('{Enter}');

    await waitFor(() =>
      expect(screen.queryByTestId('deposit-loans-done')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent('Saving for 2 loans');
    expect(screen.getByTestId('deposit-loan-row')).toHaveFocus();
  });

  it('shows names without shares before an amount is typed, skeletons while loading, and previewError on failure', async () => {
    const initial: DepositLoans = {
      mode: 'auto',
      loans: [
        { loanId: 'loan-h', amountText: '' },
        { loanId: 'loan-c', amountText: '' },
      ],
    };

    // 1) Amount 0: names only, Type amounts disabled with amountFirst
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': makeD1Plan(),
    });
    const user = userEvent.setup();
    const first = renderAt(<ControlledRow initial={initial} initialAmount={0} />);
    const cardZero = await screen.findByTestId('deposit-loans-card');
    await waitFor(() => expect(cardZero).toHaveTextContent('House loan'));
    expect(cardZero).toHaveTextContent('Car loan');
    expect(screen.queryByTestId('deposit-loans-share-loan-h')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('deposit-loan-row'));
    expect(await screen.findByTestId('deposit-loans-mode-typed')).toBeDisabled();
    expect(screen.getByText('Enter the saving amount first, then divide it.')).toBeVisible();
    first.unmount();

    // 2) Plan loading: skeletons shown until plan resolves
    let resolvePlan!: (res: Response) => void;
    const pendingPlan = new Promise<Response>((resolve) => {
      resolvePlan = resolve;
    });
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': () => pendingPlan,
    });
    const second = renderAt(<ControlledRow initial={initial} initialAmount={100_000_000} />);
    const loadingCard = await screen.findByTestId('deposit-loans-card');
    await waitFor(() =>
      expect(loadingCard.querySelectorAll('.fsl-skeleton').length).toBeGreaterThan(0),
    );
    expect(screen.queryByTestId('deposit-loans-share-loan-h')).not.toBeInTheDocument();
    resolvePlan(Response.json(makeD1Plan()));
    expect(await screen.findByTestId('deposit-loans-share-loan-h')).toHaveTextContent(
      '60.000.000₫',
    );
    second.unmount();

    // 3) Plan fails to load: previewError shown
    mockMe({
      'GET /api/me/personal/loans': {
        loans: [makeLoan('loan-h', 'House loan'), makeLoan('loan-c', 'Car loan')],
      },
      'GET /api/me/personal/loan-savings': () =>
        Response.json({ error: 'boom' }, { status: 500 }),
    });
    renderAt(<ControlledRow initial={initial} initialAmount={100_000_000} />);
    await waitFor(() =>
      expect(screen.getByTestId('deposit-loans-card')).toHaveTextContent(
        "Couldn't load the division. You can still save, and it will be divided later.",
      ),
    );
    expect(screen.queryByTestId('deposit-loans-share-loan-h')).not.toBeInTheDocument();
  });
});
