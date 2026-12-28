import { addDaysUtc } from '@cc/core';
import {
  divideSavings,
  spendReturned,
  splitByShares,
  type DividedSaving,
  type LoanSavingsPlan,
  type PlanLoan,
  type PlanReturned,
  type PlanSaving,
} from '@cc/core-loans';

export interface LinkedSaving {
  id: string;
  walletId: string;
  amount: number;
  startDate: string;
  /** Another wallet paid for it. */
  paidFromOther: boolean;
  /** Principal plus the interest really credited; null while active. */
  returned: { amount: number; date: string } | null;
}
export interface LoanSavingsInput {
  /** Every saving linked to this loan, active and ended. */
  savings: readonly LinkedSaving[];
  /** This loan's payments from a wallet. */
  payments: readonly { walletId: string; date: string; amount: number }[];
  /** Today's balance per wallet. A wallet not listed counts as 0. */
  balances: ReadonlyMap<string, number>;
  today: string;
}
export interface ReturnedSaving { depositId: string; walletId: string; amount: number; returnedOn: string }
export const RETURNED_DAYS = 31;

export interface GroupSaving {
  id: string;
  walletId: string;
  amount: number;
  startDate: string;
  endDate: string;
  createdAt: string;
  paidFromOther: boolean;
  links: { loanId: string; typedAmount: number | null; finalAmount: number | null }[];
  /** Interest really credited; null while active. */
  returned: { date: string; interest: number } | null;
}

export interface GroupInput {
  loans: readonly (PlanLoan & { payments: readonly { walletId: string; date: string; amount: number }[] })[];
  savings: readonly GroupSaving[];
  balances: ReadonlyMap<string, number>;
  today: string;
}

export interface GroupResult {
  plan: LoanSavingsPlan;
  /** Active savings. */
  divided: Map<string, DividedSaving>;
  /** Key: loan id. */
  newThisMonth: Map<string, number>;
}

type GroupSavingLink = { loanId: string; typedAmount: number | null; finalAmount: number | null };

type GroupEvent =
  | {
      kind: 'return';
      date: string;
      id: string;
      walletId: string;
      amount: number;
      savingAmount: bigint;
      allLinks: readonly GroupSavingLink[];
    }
  | {
      kind: 'payment';
      date: string;
      id: string;
      loanId: string;
      walletId: string;
      amount: number;
    }
  | {
      kind: 'opening';
      date: string;
      id: string;
      walletId: string;
      amount: number;
      saving: GroupSaving;
      savingAmount: bigint;
      allLinks: readonly GroupSavingLink[];
    };

interface InternalLot {
  lotIdx: number;
  depositId: string;
  loanId: string;
  walletId: string;
  amount: number;
  returnedOn: string;
  tickIdx: number;
}

const eventOrder = { return: 0, payment: 1, opening: 2 } as const;
const SINGLE_LOAN_ID = '__loan__';

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function exactVnd(amount: number): bigint {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('Invalid whole VND amount');
  }
  return BigInt(amount);
}

function exactSignedVnd(amount: number): bigint {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('Invalid whole VND amount');
  }
  return BigInt(amount);
}

function safeVnd(amount: bigint): number {
  const value = Number(amount);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('VND result exceeds safe integer range');
  }
  return value;
}

function dedupeLinks(links: readonly GroupSavingLink[]): GroupSavingLink[] {
  const seen = new Set<string>();
  const out: GroupSavingLink[] = [];
  for (const link of links) {
    if (link.typedAmount !== null) exactVnd(link.typedAmount);
    if (link.finalAmount !== null) exactVnd(link.finalAmount);
    if (seen.has(link.loanId)) continue;
    seen.add(link.loanId);
    out.push(link);
  }
  return out;
}

function endedPrincipalShares(
  savingAmount: bigint,
  links: readonly GroupSavingLink[],
): { hasFinal: boolean; shares: number[] } {
  const hasFinal = links.some((link) => link.finalAmount !== null);
  if (!hasFinal) {
    const full = safeVnd(savingAmount);
    return {
      hasFinal: false,
      shares: links.map((_, idx) => (idx === 0 ? full : 0)),
    };
  }
  let rem = savingAmount;
  const shares: number[] = [];
  for (const link of links) {
    const wanted = link.finalAmount === null ? 0n : exactVnd(link.finalAmount);
    const take = rem < wanted ? rem : wanted;
    rem -= take;
    shares.push(safeVnd(take));
  }
  return { hasFinal: true, shares };
}

function endedReturnParts(
  savingAmount: bigint,
  totalReturned: number,
  links: readonly GroupSavingLink[],
): number[] {
  if (links.length === 0) return [];
  const { hasFinal, shares } = endedPrincipalShares(savingAmount, links);
  if (!hasFinal) {
    return links.map((_, idx) => (idx === 0 ? totalReturned : 0));
  }
  return splitByShares(totalReturned, shares, safeVnd(savingAmount));
}

function openingSpendSpec(
  saving: GroupSaving,
  savingAmount: bigint,
  allLinks: readonly GroupSavingLink[],
  groupLoanIds: ReadonlySet<string>,
): { loanIds: string[]; limits: Map<string, number> | null } {
  if (saving.returned !== null) {
    const { shares } = endedPrincipalShares(savingAmount, allLinks);
    const loanIds: string[] = [];
    const limits = new Map<string, number>();
    for (let i = 0; i < allLinks.length; i++) {
      const loanId = allLinks[i]!.loanId;
      if (!groupLoanIds.has(loanId)) continue;
      loanIds.push(loanId);
      limits.set(loanId, shares[i]!);
    }
    return { loanIds, limits };
  }

  const activeLinks = allLinks.filter((link) => groupLoanIds.has(link.loanId));
  const loanIds = activeLinks.map((link) => link.loanId);
  if (activeLinks.length === 0) return { loanIds, limits: null };
  if (activeLinks.length === 1) {
    return { loanIds, limits: new Map([[activeLinks[0]!.loanId, safeVnd(savingAmount)]]) };
  }
  if (activeLinks.some((link) => link.typedAmount !== null)) {
    const limits = new Map<string, number>();
    let rem = savingAmount;
    for (const link of activeLinks) {
      const wanted = link.typedAmount === null ? 0n : exactVnd(link.typedAmount);
      const take = rem < wanted ? rem : wanted;
      rem -= take;
      limits.set(link.loanId, safeVnd(take));
    }
    return { loanIds, limits };
  }
  return { loanIds, limits: null };
}

export function groupSavings(input: GroupInput): GroupResult {
  const { today } = input;
  const groupLoanIds = new Set<string>();
  const earliestBillDate = new Map<string, string | null>();
  const planLoans: PlanLoan[] = [];
  const events: GroupEvent[] = [];

  for (const loan of input.loans) {
    const principal = exactVnd(loan.outstandingPrincipal);
    let earliest: string | null = null;
    const bills = loan.bills.map((bill) => {
      const amt = exactVnd(bill.amount);
      if (principal > 0n && amt > 0n && (earliest === null || cmpStr(bill.date, earliest) < 0)) {
        earliest = bill.date;
      }
      return { id: bill.id, date: bill.date, amount: bill.amount };
    });

    if (!groupLoanIds.has(loan.id)) {
      groupLoanIds.add(loan.id);
      earliestBillDate.set(loan.id, earliest);
      planLoans.push({
        id: loan.id,
        name: loan.name,
        outstandingPrincipal: loan.outstandingPrincipal,
        bills,
      });
    }

    for (const payment of loan.payments) {
      exactVnd(payment.amount);
      events.push({
        kind: 'payment',
        date: payment.date,
        id: '',
        loanId: loan.id,
        walletId: payment.walletId,
        amount: payment.amount,
      });
    }
  }

  const linksBySavingId = new Map<string, GroupSavingLink[]>();
  const planSavings: PlanSaving[] = [];
  for (const saving of input.savings) {
    const savingAmount = exactVnd(saving.amount);
    const allLinks = dedupeLinks(saving.links);
    linksBySavingId.set(saving.id, allLinks);

    events.push({
      kind: 'opening',
      date: saving.startDate,
      id: saving.id,
      walletId: saving.walletId,
      amount: saving.amount,
      saving,
      savingAmount,
      allLinks,
    });

    if (saving.returned !== null) {
      const totalReturned = safeVnd(savingAmount + exactSignedVnd(saving.returned.interest));
      events.push({
        kind: 'return',
        date: saving.returned.date,
        id: saving.id,
        walletId: saving.walletId,
        amount: totalReturned,
        savingAmount,
        allLinks,
      });
    } else {
      const activeLinks = allLinks.filter((link) => groupLoanIds.has(link.loanId));
      if (activeLinks.length > 0) {
        planSavings.push({
          id: saving.id,
          walletId: saving.walletId,
          amount: saving.amount,
          endDate: saving.endDate,
          createdAt: saving.createdAt,
          links: activeLinks.map((link) => ({
            loanId: link.loanId,
            typedAmount: link.typedAmount,
          })),
        });
      }
    }
  }

  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      eventOrder[a.kind] - eventOrder[b.kind] ||
      a.id.localeCompare(b.id),
  );

  const lots: InternalLot[] = [];
  const freshNewMoney = new Map<string, bigint>();
  const thisMonth = today.slice(0, 7);

  function consumeFromLots(
    walletId: string,
    date: string,
    amount: number,
    loanIds: readonly string[],
    limits: ReadonlyMap<string, number> | null,
    excludeDepositId: string | null,
  ): bigint {
    const total = exactVnd(amount);
    if (total === 0n || loanIds.length === 0) return total;
    const cutoff = addDaysUtc(date, -RETURNED_DAYS);
    const eligible: InternalLot[] = [];
    for (const lot of lots) {
      if (
        lot.amount > 0 &&
        lot.walletId === walletId &&
        lot.returnedOn >= cutoff &&
        lot.depositId !== excludeDepositId
      ) {
        eligible.push(lot);
      }
    }
    if (eligible.length === 0) return total;
    const spent = spendReturned(eligible, amount, loanIds, limits);
    const remainingByIdx = new Map<number, number>();
    for (const lot of spent.lots) remainingByIdx.set(lot.lotIdx, lot.amount);
    for (const lot of eligible) {
      lot.amount = remainingByIdx.get(lot.lotIdx) ?? 0;
    }
    return total - exactVnd(spent.used);
  }

  for (const event of events) {
    if (event.date > today) break;

    if (event.kind === 'return') {
      const parts = endedReturnParts(event.savingAmount, event.amount, event.allLinks);
      for (let tickIdx = 0; tickIdx < event.allLinks.length; tickIdx++) {
        const link = event.allLinks[tickIdx]!;
        const part = parts[tickIdx]!;
        if (!groupLoanIds.has(link.loanId) || part <= 0) continue;
        lots.push({
          lotIdx: lots.length,
          depositId: event.id,
          loanId: link.loanId,
          walletId: event.walletId,
          amount: part,
          returnedOn: event.date,
          tickIdx,
        });
      }
      continue;
    }

    if (event.kind === 'payment') {
      consumeFromLots(event.walletId, event.date, event.amount, [event.loanId], null, null);
      continue;
    }

    let remaining = event.savingAmount;
    if (!event.saving.paidFromOther) {
      const { loanIds, limits } = openingSpendSpec(
        event.saving,
        event.savingAmount,
        event.allLinks,
        groupLoanIds,
      );
      remaining = consumeFromLots(
        event.walletId,
        event.date,
        event.amount,
        loanIds,
        limits,
        event.id,
      );
    }
    if (event.date.startsWith(thisMonth)) {
      freshNewMoney.set(event.id, remaining);
    }
  }

  // Unused returns cancel only their own new contribution, before balance caps.
  const unusedBySaving = new Map<string, Map<string, bigint>>();
  for (const lot of lots) {
    if (lot.amount <= 0) continue;
    let byLoan = unusedBySaving.get(lot.depositId);
    if (!byLoan) {
      byLoan = new Map();
      unusedBySaving.set(lot.depositId, byLoan);
    }
    byLoan.set(lot.loanId, (byLoan.get(lot.loanId) ?? 0n) + exactVnd(lot.amount));
  }

  const available = new Map<string, bigint>();
  for (const [walletId, balance] of input.balances) {
    const bal = exactSignedVnd(balance);
    available.set(walletId, bal > 0n ? bal : 0n);
  }

  function compareFirstBill(aLoanId: string, bLoanId: string): number {
    const aDate = earliestBillDate.get(aLoanId) ?? null;
    const bDate = earliestBillDate.get(bLoanId) ?? null;
    if (aDate === bDate) return 0;
    if (aDate === null) return 1;
    if (bDate === null) return -1;
    return cmpStr(aDate, bDate);
  }

  const sortedLots = [...lots].sort(
    (a, b) =>
      b.returnedOn.localeCompare(a.returnedOn) ||
      compareFirstBill(a.loanId, b.loanId) ||
      a.depositId.localeCompare(b.depositId) ||
      a.tickIdx - b.tickIdx ||
      a.loanId.localeCompare(b.loanId),
  );

  const cutoff = addDaysUtc(today, -RETURNED_DAYS);
  const planReturned: PlanReturned[] = [];
  for (const lot of sortedLots) {
    if (lot.amount <= 0 || lot.returnedOn < cutoff) continue;
    const bal = available.get(lot.walletId) ?? 0n;
    const lotAmt = exactVnd(lot.amount);
    const take = bal < lotAmt ? bal : lotAmt;
    if (take <= 0n) continue;
    planReturned.push({
      depositId: lot.depositId,
      loanId: lot.loanId,
      walletId: lot.walletId,
      amount: safeVnd(take),
      returnedOn: lot.returnedOn,
    });
    available.set(lot.walletId, bal - take);
  }

  const plan: LoanSavingsPlan = {
    today,
    loans: planLoans,
    savings: planSavings,
    returned: planReturned,
  };
  const divided = divideSavings(plan);

  const newThisMonthBig = new Map<string, bigint>();
  for (const loan of planLoans) newThisMonthBig.set(loan.id, 0n);

  for (const saving of input.savings) {
    const freshAmt = freshNewMoney.get(saving.id);
    if (freshAmt === undefined || freshAmt === 0n) continue;
    const savingAmount = exactVnd(saving.amount);
    if (savingAmount === 0n) continue;

    const unusedForSaving = unusedBySaving.get(saving.id);
    let shareLoanIds: string[];
    let shareAmounts: number[];

    if (saving.returned === null) {
      const div = divided.get(saving.id);
      if (!div || div.shares.length === 0) continue;
      shareLoanIds = div.shares.map((share) => share.loanId);
      shareAmounts = div.shares.map((share) => share.amount);
    } else {
      const allLinks = linksBySavingId.get(saving.id)!;
      if (allLinks.length === 0) continue;
      const { hasFinal, shares } = endedPrincipalShares(savingAmount, allLinks);
      if (!hasFinal) {
        const firstLoanId = allLinks[0]!.loanId;
        if (groupLoanIds.has(firstLoanId)) {
          const unused = unusedForSaving?.get(firstLoanId) ?? 0n;
          const cancel = unused < freshAmt ? unused : freshAmt;
          newThisMonthBig.set(
            firstLoanId,
            (newThisMonthBig.get(firstLoanId) ?? 0n) + (freshAmt - cancel),
          );
        }
        continue;
      }
      shareLoanIds = allLinks.map((link) => link.loanId);
      shareAmounts = shares;
    }

    const freshParts = splitByShares(safeVnd(freshAmt), shareAmounts, safeVnd(savingAmount));
    for (let i = 0; i < shareLoanIds.length; i++) {
      const loanId = shareLoanIds[i]!;
      if (!groupLoanIds.has(loanId)) continue;
      const part = exactVnd(freshParts[i]!);
      const unused = unusedForSaving?.get(loanId) ?? 0n;
      const cancel = unused < part ? unused : part;
      newThisMonthBig.set(loanId, (newThisMonthBig.get(loanId) ?? 0n) + (part - cancel));
    }
  }

  const newThisMonth = new Map<string, number>();
  for (const [loanId, sum] of newThisMonthBig) {
    newThisMonth.set(loanId, safeVnd(sum));
  }

  return { plan, divided, newThisMonth };
}

export function loanSavings(input: LoanSavingsInput): { newThisMonth: number; returned: ReturnedSaving[] } {
  const result = groupSavings({
    loans: [
      {
        id: SINGLE_LOAN_ID,
        name: '',
        outstandingPrincipal: 0,
        bills: [],
        payments: input.payments,
      },
    ],
    savings: input.savings.map((saving) => {
      exactVnd(saving.amount);
      if (saving.returned) exactVnd(saving.returned.amount);
      return {
        id: saving.id,
        walletId: saving.walletId,
        amount: saving.amount,
        startDate: saving.startDate,
        endDate: input.today,
        createdAt: '',
        paidFromOther: saving.paidFromOther,
        links: [{ loanId: SINGLE_LOAN_ID, typedAmount: null, finalAmount: null }],
        returned: saving.returned
          ? { date: saving.returned.date, interest: saving.returned.amount - saving.amount }
          : null,
      };
    }),
    balances: input.balances,
    today: input.today,
  });

  return {
    newThisMonth: result.newThisMonth.get(SINGLE_LOAN_ID) ?? 0,
    returned: result.plan.returned.map(({ depositId, walletId, amount, returnedOn }) => ({
      depositId,
      walletId,
      amount,
      returnedOn,
    })),
  };
}
