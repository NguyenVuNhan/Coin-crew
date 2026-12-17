import { addDays, interestDates, periodInterest, type ContractLoanTerms } from './contractLoan';

export interface DepositBillLoan {
  loanId: string;
  loanName: string;
  walletId: string; // the loan's fund (saving) wallet
  terms: ContractLoanTerms;
  principalLeft: number; // balance today
  nextInterestDate: string | null; // null = paid off / no bills
  nextInterestEstimate: number;
}

export interface DepositBillDeposit {
  depositId: string;
  walletId: string;
  endDate: string; // YYYY-MM-DD
  returnAmount: number; // principal + estimated interest
}

export interface DepositBillShare {
  depositId: string;
  endDate: string;
  amount: number;
}

export interface DepositBill {
  loanId: string;
  loanName: string;
  walletId: string;
  date: string;
  estimate: number;
  deposits: DepositBillShare[]; // in assignment order
  total: number; // sum of deposits[].amount
  short: number; // max(0, estimate - total)
}

export interface DepositPairing {
  depositId: string;
  /** First bill this deposit puts money into; null when it puts money into none. */
  bill: {
    loanId: string;
    loanName: string;
    date: string;
    estimate: number;
    amount: number; // this deposit's share of that bill
    covered: boolean; // that bill's short === 0 after ALL deposits are assigned
  } | null;
  /** Why bill is null: 'no_loan' = no loan uses this wallet; 'no_bill' = loans exist but no bill in range needs it. null when bill is set. */
  reason: 'no_loan' | 'no_bill' | null;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function pairDepositsWithBills(input: {
  today: string;
  deposits: DepositBillDeposit[];
  loans: DepositBillLoan[];
  /** Optional better estimates, key `${loanId}|${date}` (e.g. the planner's projected bills). */
  estimateOverrides?: Map<string, number>;
}): { pairings: DepositPairing[]; bills: DepositBill[] } {
  const { today, deposits, loans, estimateOverrides } = input;

  const loansByWallet = new Map<string, DepositBillLoan[]>();
  for (const loan of loans) {
    let list = loansByWallet.get(loan.walletId);
    if (!list) {
      list = [];
      loansByWallet.set(loan.walletId, list);
    }
    list.push(loan);
  }

  type IndexedDeposit = { index: number; deposit: DepositBillDeposit };
  const depositsByWallet = new Map<string, IndexedDeposit[]>();
  for (let i = 0; i < deposits.length; i++) {
    const deposit = deposits[i]!;
    let list = depositsByWallet.get(deposit.walletId);
    if (!list) {
      list = [];
      depositsByWallet.set(deposit.walletId, list);
    }
    list.push({ index: i, deposit });
  }

  const allAssignedBills: DepositBill[] = [];
  const pairings: DepositPairing[] = new Array(deposits.length);

  for (const [walletId, walletDeposits] of depositsByWallet) {
    const walletLoans = loansByWallet.get(walletId) ?? [];

    if (walletLoans.length === 0) {
      for (const { index, deposit } of walletDeposits) {
        pairings[index] = { depositId: deposit.depositId, bill: null, reason: 'no_loan' };
      }
      continue;
    }

    let latestEndDate = walletDeposits[0]!.deposit.endDate;
    for (let i = 1; i < walletDeposits.length; i++) {
      const d = walletDeposits[i]!.deposit.endDate;
      if (d > latestEndDate) latestEndDate = d;
    }
    const horizon = addDays(latestEndDate, 400);

    const walletBills: DepositBill[] = [];
    for (const loan of walletLoans) {
      if (loan.nextInterestDate === null) continue;

      const to = loan.terms.endDate < horizon ? loan.terms.endDate : horizon;
      const dates = interestDates(loan.terms, today, to);
      if (!dates.includes(loan.nextInterestDate)) {
        dates.push(loan.nextInterestDate);
        dates.sort(cmpStr);
      }

      const balanceChanges = [{ date: today, principalLeft: loan.principalLeft }];
      for (let i = 0; i < dates.length; i++) {
        const date = dates[i]!;
        const override = estimateOverrides?.get(`${loan.loanId}|${date}`);
        let estimate: number;
        if (override !== undefined) {
          estimate = override;
        } else if (date === loan.nextInterestDate) {
          estimate = loan.nextInterestEstimate;
        } else {
          const prevDate = i > 0 ? dates[i - 1]! : today;
          estimate = periodInterest(loan.terms, balanceChanges, prevDate, date);
        }

        walletBills.push({
          loanId: loan.loanId,
          loanName: loan.loanName,
          walletId: loan.walletId,
          date,
          estimate,
          deposits: [],
          total: 0,
          short: 0,
        });
      }
    }

    walletBills.sort((a, b) => cmpStr(a.date, b.date) || cmpStr(a.loanId, b.loanId));
    const sortedDeposits = [...walletDeposits].sort(
      (a, b) =>
        cmpStr(a.deposit.endDate, b.deposit.endDate) ||
        cmpStr(a.deposit.depositId, b.deposit.depositId),
    );

    const firstShares = new Map<number, { bill: DepositBill; amount: number }>();

    for (const { index, deposit } of sortedDeposits) {
      let remaining = deposit.returnAmount;
      if (remaining <= 0) continue;

      for (const bill of walletBills) {
        if (remaining <= 0) break;
        if (bill.date < deposit.endDate) continue;

        const need = bill.estimate - bill.total;
        if (need <= 0) continue;

        const take = Math.min(remaining, need);
        bill.deposits.push({
          depositId: deposit.depositId,
          endDate: deposit.endDate,
          amount: take,
        });
        bill.total += take;
        remaining -= take;

        if (!firstShares.has(index)) {
          firstShares.set(index, { bill, amount: take });
        }
      }
    }

    for (const bill of walletBills) {
      bill.short = Math.max(0, bill.estimate - bill.total);
      if (bill.deposits.length > 0) {
        allAssignedBills.push(bill);
      }
    }

    for (const { index, deposit } of walletDeposits) {
      const first = firstShares.get(index);
      if (first) {
        pairings[index] = {
          depositId: deposit.depositId,
          bill: {
            loanId: first.bill.loanId,
            loanName: first.bill.loanName,
            date: first.bill.date,
            estimate: first.bill.estimate,
            amount: first.amount,
            covered: first.bill.short === 0,
          },
          reason: null,
        };
      } else {
        pairings[index] = { depositId: deposit.depositId, bill: null, reason: 'no_bill' };
      }
    }
  }

  allAssignedBills.sort((a, b) => cmpStr(a.date, b.date) || cmpStr(a.loanId, b.loanId));

  return { pairings, bills: allAssignedBills };
}
