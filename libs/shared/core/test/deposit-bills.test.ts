import { describe, expect, it } from 'vitest';
import type { ContractLoanTerms } from '../src/contractLoan';
import {
  pairDepositsWithBills,
  type DepositBillDeposit,
  type DepositBillLoan,
} from '../src/depositBills';

// 365M at 10% (100_000 micro) => exactly 100_000 VND per day.
// 30-day period = 3_000_000, 31-day period = 3_100_000, 28-day period = 2_800_000.
function makeTerms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: 365_000_000,
    startDate: '2026-01-25',
    endDate: '2028-01-25',
    interest: { kind: 'monthly', day: 25 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    rates: [{ fromDate: '2026-01-25', partAMicro: 100_000, partBMicro: 0 }],
    fees: [],
    feeFreePerYear: 0,
    minPrepay: 0,
    ...over,
  };
}

function makeLoan(over: Partial<DepositBillLoan> = {}): DepositBillLoan {
  return {
    loanId: 'loan-1',
    loanName: 'Home Loan',
    walletId: 'w-save',
    terms: makeTerms(),
    principalLeft: 365_000_000,
    nextInterestDate: '2026-12-25',
    nextInterestEstimate: 3_000_000,
    ...over,
  };
}

function makeDeposit(over: Partial<DepositBillDeposit> = {}): DepositBillDeposit {
  return {
    depositId: 'dep-1',
    walletId: 'w-save',
    endDate: '2026-12-20',
    returnAmount: 3_000_000,
    ...over,
  };
}

describe('pairDepositsWithBills', () => {
  const today = '2026-12-10';

  it('pairs a deposit with the first bill on or after its end date (including exact same date)', () => {
    const loan = makeLoan();
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-before', endDate: '2026-12-20', returnAmount: 1_000_000 }),
        makeDeposit({ depositId: 'dep-on', endDate: '2026-12-25', returnAmount: 2_000_000 }),
      ],
    });

    expect(pairings).toEqual([
      {
        depositId: 'dep-before',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 1_000_000,
          covered: true,
        },
        reason: null,
      },
      {
        depositId: 'dep-on',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 2_000_000,
          covered: true,
        },
        reason: null,
      },
    ]);

    expect(bills).toEqual([
      {
        loanId: 'loan-1',
        loanName: 'Home Loan',
        walletId: 'w-save',
        date: '2026-12-25',
        estimate: 3_000_000,
        deposits: [
          { depositId: 'dep-before', endDate: '2026-12-20', amount: 1_000_000 },
          { depositId: 'dep-on', endDate: '2026-12-25', amount: 2_000_000 },
        ],
        total: 3_000_000,
        short: 0,
      },
    ]);
  });

  it('sends a deposit ending after bill N to bill N+1, not N', () => {
    const loan = makeLoan();
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-late', endDate: '2026-12-26', returnAmount: 3_100_000 }),
      ],
    });

    // Dec 25 -> Jan 25 is 31 days => 3_100_000
    expect(pairings).toEqual([
      {
        depositId: 'dep-late',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2027-01-25',
          estimate: 3_100_000,
          amount: 3_100_000,
          covered: true,
        },
        reason: null,
      },
    ]);

    expect(bills).toHaveLength(1);
    expect(bills[0]!.date).toBe('2027-01-25');
    expect(bills[0]!.short).toBe(0);
  });

  it('rolls leftover from a big deposit into the next bill while pairing points at the first', () => {
    const loan = makeLoan();
    // Dec 25 = 3_000_000; Jan 25 (31d) = 3_100_000; deposit = 4_500_000 -> 3_000_000 + 1_500_000
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-big', endDate: '2026-12-20', returnAmount: 4_500_000 }),
      ],
    });

    expect(pairings).toEqual([
      {
        depositId: 'dep-big',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 3_000_000,
          covered: true,
        },
        reason: null,
      },
    ]);

    expect(bills).toEqual([
      {
        loanId: 'loan-1',
        loanName: 'Home Loan',
        walletId: 'w-save',
        date: '2026-12-25',
        estimate: 3_000_000,
        deposits: [{ depositId: 'dep-big', endDate: '2026-12-20', amount: 3_000_000 }],
        total: 3_000_000,
        short: 0,
      },
      {
        loanId: 'loan-1',
        loanName: 'Home Loan',
        walletId: 'w-save',
        date: '2027-01-25',
        estimate: 3_100_000,
        deposits: [{ depositId: 'dep-big', endDate: '2026-12-20', amount: 1_500_000 }],
        total: 1_500_000,
        short: 1_600_000,
      },
    ]);
  });

  it('marks covered true for both pairings when a second deposit tops up the bill (preserving input order)', () => {
    const loan = makeLoan();
    // Pass deposits out of chronological order to verify pairings preserve input order
    // while assignment happens in (endDate, depositId) order.
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-2', endDate: '2026-12-22', returnAmount: 2_000_000 }),
        makeDeposit({ depositId: 'dep-1', endDate: '2026-12-15', returnAmount: 1_000_000 }),
      ],
    });

    expect(pairings.map((p) => p.depositId)).toEqual(['dep-2', 'dep-1']);
    expect(pairings[0]!.bill).toMatchObject({
      date: '2026-12-25',
      amount: 2_000_000,
      covered: true,
    });
    expect(pairings[1]!.bill).toMatchObject({
      date: '2026-12-25',
      amount: 1_000_000,
      covered: true,
    });

    expect(bills[0]!.deposits).toEqual([
      { depositId: 'dep-1', endDate: '2026-12-15', amount: 1_000_000 },
      { depositId: 'dep-2', endDate: '2026-12-22', amount: 2_000_000 },
    ]);
    expect(bills[0]!.total).toBe(3_000_000);
    expect(bills[0]!.short).toBe(0);
  });

  it('gives covered false and short > 0 for a partial deposit', () => {
    const loan = makeLoan();
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-part', endDate: '2026-12-20', returnAmount: 1_200_000 }),
      ],
    });

    expect(pairings).toEqual([
      {
        depositId: 'dep-part',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 1_200_000,
          covered: false,
        },
        reason: null,
      },
    ]);

    expect(bills[0]!.total).toBe(1_200_000);
    expect(bills[0]!.short).toBe(1_800_000);
  });

  it('interleaves bills by (date, loanId) when two loans share one wallet', () => {
    const loanA = makeLoan({
      loanId: 'loan-a',
      loanName: 'Loan A',
      terms: makeTerms({ interest: { kind: 'monthly', day: 25 } }),
      nextInterestDate: '2026-12-25',
      nextInterestEstimate: 3_000_000,
    });
    const loanB = makeLoan({
      loanId: 'loan-b',
      loanName: 'Loan B',
      terms: makeTerms({ startDate: '2026-01-15', interest: { kind: 'monthly', day: 15 } }),
      nextInterestDate: '2026-12-15',
      nextInterestEstimate: 2_000_000,
    });

    // Bills in order: loan-b 2026-12-15 (2M), loan-a 2026-12-25 (3M), loan-b 2027-01-15 (3.1M)
    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loanA, loanB],
      deposits: [
        makeDeposit({ depositId: 'dep-1', endDate: '2026-12-14', returnAmount: 6_000_000 }),
      ],
    });

    expect(pairings[0]!.bill).toEqual({
      loanId: 'loan-b',
      loanName: 'Loan B',
      date: '2026-12-15',
      estimate: 2_000_000,
      amount: 2_000_000,
      covered: true,
    });

    expect(bills.map((b) => ({ loanId: b.loanId, date: b.date, total: b.total, short: b.short }))).toEqual([
      { loanId: 'loan-b', date: '2026-12-15', total: 2_000_000, short: 0 },
      { loanId: 'loan-a', date: '2026-12-25', total: 3_000_000, short: 0 },
      { loanId: 'loan-b', date: '2027-01-15', total: 1_000_000, short: 2_100_000 },
    ]);
  });

  it('returns no_loan when no loan uses the wallet, and no_bill when no bill in range needs the deposit', () => {
    const paidOffLoan = makeLoan({
      loanId: 'loan-paid',
      walletId: 'w-paid',
      nextInterestDate: null,
      nextInterestEstimate: 0,
    });
    const shortLoan = makeLoan({
      loanId: 'loan-short',
      walletId: 'w-short',
      terms: makeTerms({ endDate: '2026-12-25' }),
      nextInterestDate: '2026-12-25',
      nextInterestEstimate: 3_000_000,
    });

    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [paidOffLoan, shortLoan],
      deposits: [
        makeDeposit({ depositId: 'dep-no-loan', walletId: 'w-other', endDate: '2026-12-20', returnAmount: 1_000_000 }),
        makeDeposit({ depositId: 'dep-paid-off', walletId: 'w-paid', endDate: '2026-12-20', returnAmount: 1_000_000 }),
        makeDeposit({ depositId: 'dep-after-end', walletId: 'w-short', endDate: '2026-12-26', returnAmount: 1_000_000 }),
      ],
    });

    expect(pairings).toEqual([
      { depositId: 'dep-no-loan', bill: null, reason: 'no_loan' },
      { depositId: 'dep-paid-off', bill: null, reason: 'no_bill' },
      { depositId: 'dep-after-end', bill: null, reason: 'no_bill' },
    ]);
    expect(bills).toEqual([]);
  });

  it('uses estimateOverrides over nextInterestEstimate and periodInterest', () => {
    const loan = makeLoan();
    const overrides = new Map<string, number>([
      ['loan-1|2026-12-25', 2_500_000],
      ['loan-1|2027-01-25', 2_000_000],
    ]);

    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan],
      deposits: [
        makeDeposit({ depositId: 'dep-1', endDate: '2026-12-20', returnAmount: 4_500_000 }),
      ],
      estimateOverrides: overrides,
    });

    expect(pairings[0]!.bill).toEqual({
      loanId: 'loan-1',
      loanName: 'Home Loan',
      date: '2026-12-25',
      estimate: 2_500_000,
      amount: 2_500_000,
      covered: true,
    });

    expect(bills).toEqual([
      {
        loanId: 'loan-1',
        loanName: 'Home Loan',
        walletId: 'w-save',
        date: '2026-12-25',
        estimate: 2_500_000,
        deposits: [{ depositId: 'dep-1', endDate: '2026-12-20', amount: 2_500_000 }],
        total: 2_500_000,
        short: 0,
      },
      {
        loanId: 'loan-1',
        loanName: 'Home Loan',
        walletId: 'w-save',
        date: '2027-01-25',
        estimate: 2_000_000,
        deposits: [{ depositId: 'dep-1', endDate: '2026-12-20', amount: 2_000_000 }],
        total: 2_000_000,
        short: 0,
      },
    ]);
  });

  it('isolates wallets so deposits in another wallet never touch these bills', () => {
    const loan1 = makeLoan({ loanId: 'loan-1', walletId: 'w-1' });
    const loan2 = makeLoan({ loanId: 'loan-2', walletId: 'w-2' });

    const { pairings, bills } = pairDepositsWithBills({
      today,
      loans: [loan1, loan2],
      deposits: [
        makeDeposit({ depositId: 'dep-w1', walletId: 'w-1', endDate: '2026-12-20', returnAmount: 1_000_000 }),
        makeDeposit({ depositId: 'dep-w2', walletId: 'w-2', endDate: '2026-12-20', returnAmount: 3_000_000 }),
      ],
    });

    expect(pairings).toEqual([
      {
        depositId: 'dep-w1',
        bill: {
          loanId: 'loan-1',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 1_000_000,
          covered: false,
        },
        reason: null,
      },
      {
        depositId: 'dep-w2',
        bill: {
          loanId: 'loan-2',
          loanName: 'Home Loan',
          date: '2026-12-25',
          estimate: 3_000_000,
          amount: 3_000_000,
          covered: true,
        },
        reason: null,
      },
    ]);

    expect(bills).toHaveLength(2);
    expect(bills[0]).toMatchObject({ loanId: 'loan-1', walletId: 'w-1', total: 1_000_000, short: 2_000_000 });
    expect(bills[1]).toMatchObject({ loanId: 'loan-2', walletId: 'w-2', total: 3_000_000, short: 0 });
  });
});
