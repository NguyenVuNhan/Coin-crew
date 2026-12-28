import type { TermDepositView } from '@cc/core';

export const MAX_SAVING_LOANS = 10;

export interface PlanBill {
  id: string;
  date: string;
  amount: number;
}

export interface PlanLoan {
  id: string;
  name: string;
  outstandingPrincipal: number;
  bills: PlanBill[];
}

export interface SavingLink {
  loanId: string;
  typedAmount: number | null;
}

export interface PlanSaving {
  id: string;
  walletId: string;
  amount: number;
  endDate: string;
  createdAt: string;
  links: SavingLink[];
}

export interface PlanReturned {
  depositId: string;
  loanId: string;
  walletId: string;
  amount: number;
  returnedOn: string;
}

export interface LoanSavingsPlan {
  today: string;
  loans: PlanLoan[];
  savings: PlanSaving[];
  returned: PlanReturned[];
}

export interface SavingShare {
  loanId: string;
  amount: number;
  billDate: string | null;
}

export interface DividedSaving {
  shares: SavingShare[];
  incomplete: boolean;
}

export interface SavingDraft {
  amount: number;
  endDate: string | null;
  walletId: string;
  links: SavingLink[];
  /** Cash this saving takes from its own wallet; 0 when another wallet pays. */
  ownCashUsed: number;
  /** When editing, the saved deposit id to leave out. */
  replacesDepositId?: string;
}

export interface SavingPreview {
  shares: SavingShare[];
  incomplete: boolean;
  /** Ticked loans whose first uncovered bill is before endDate. */
  late: { loanId: string; date: string }[];
}

interface ActiveBill {
  id: string;
  date: string;
  day: string;
  amount: bigint;
  cumAmount: bigint;
}

interface LoanState {
  id: string;
  principal: bigint;
  bills: ActiveBill[];
  byDate: Map<string, bigint>;
  total: bigint;
}

interface NormalizedSaving {
  saving: PlanSaving;
  amount: bigint;
  links: SavingLink[];
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function exactVnd(amount: number): bigint {
  if (!Number.isSafeInteger(amount) || amount < 0) {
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

function billDay(date: string, today: string): string {
  return date < today ? today : date;
}

function addMoney(loan: LoanState, availableOn: string, amount: bigint): void {
  if (amount === 0n) return;
  loan.byDate.set(availableOn, (loan.byDate.get(availableOn) ?? 0n) + amount);
  loan.total += amount;
}

function moneyAvailableBy(loan: LoanState, day: string): bigint {
  let sum = 0n;
  for (const [date, amount] of loan.byDate) {
    if (date <= day) sum += amount;
  }
  return sum;
}

function firstUncoveredBill(loan: LoanState): ActiveBill | null {
  for (const bill of loan.bills) {
    if (bill.cumAmount > moneyAvailableBy(loan, bill.day)) return bill;
  }
  return null;
}

function compareSavings(a: NormalizedSaving, b: NormalizedSaving): number {
  return (
    cmpStr(a.saving.endDate, b.saving.endDate) ||
    a.links.length - b.links.length ||
    cmpStr(a.saving.createdAt, b.saving.createdAt) ||
    cmpStr(a.saving.id, b.saving.id)
  );
}

function activeLinksFor(
  links: readonly SavingLink[],
  loanState: ReadonlyMap<string, LoanState>,
): SavingLink[] {
  const seen = new Set<string>();
  const active: SavingLink[] = [];
  for (const link of links) {
    if (link.typedAmount !== null) exactVnd(link.typedAmount);
    if (!loanState.has(link.loanId) || seen.has(link.loanId)) continue;
    seen.add(link.loanId);
    active.push(link);
  }
  return active;
}

function runDivide(plan: LoanSavingsPlan): {
  divided: Map<string, DividedSaving>;
  loanState: Map<string, LoanState>;
} {
  const loanState = new Map<string, LoanState>();
  for (const loan of plan.loans) {
    const principal = exactVnd(loan.outstandingPrincipal);
    const parsedBills: Omit<ActiveBill, 'cumAmount'>[] = [];
    for (const bill of loan.bills) {
      const amount = exactVnd(bill.amount);
      if (principal > 0n && amount > 0n) {
        parsedBills.push({
          id: bill.id,
          date: bill.date,
          day: billDay(bill.date, plan.today),
          amount,
        });
      }
    }
    parsedBills.sort(
      (a, b) => cmpStr(a.day, b.day) || cmpStr(a.date, b.date) || cmpStr(a.id, b.id),
    );
    let cum = 0n;
    const bills: ActiveBill[] = parsedBills.map((bill) => {
      cum += bill.amount;
      return { ...bill, cumAmount: cum };
    });
    loanState.set(loan.id, {
      id: loan.id,
      principal,
      bills,
      byDate: new Map(),
      total: 0n,
    });
  }

  for (const ret of plan.returned) {
    const amount = exactVnd(ret.amount);
    const loan = loanState.get(ret.loanId);
    if (loan && amount > 0n) addMoney(loan, ret.returnedOn, amount);
  }

  const divided = new Map<string, DividedSaving>();
  const fixed: NormalizedSaving[] = [];
  const auto: NormalizedSaving[] = [];

  for (const saving of plan.savings) {
    const amount = exactVnd(saving.amount);
    const links = activeLinksFor(saving.links, loanState);
    if (links.length === 0) {
      divided.set(saving.id, { shares: [], incomplete: false });
      continue;
    }
    const entry: NormalizedSaving = { saving, amount, links };
    if (links.length === 1 || links.some((link) => link.typedAmount !== null)) {
      fixed.push(entry);
    } else {
      auto.push(entry);
    }
  }

  fixed.sort(compareSavings);
  auto.sort(compareSavings);

  for (const { saving, amount, links } of fixed) {
    if (links.length === 1) {
      const link = links[0]!;
      const loan = loanState.get(link.loanId)!;
      const billDate = amount > 0n ? firstUncoveredBill(loan)?.date ?? null : null;
      addMoney(loan, saving.endDate, amount);
      divided.set(saving.id, {
        shares: [{ loanId: link.loanId, amount: safeVnd(amount), billDate }],
        incomplete: false,
      });
      continue;
    }

    let rem = amount;
    let typedSum = 0n;
    let hasNull = false;
    const shares: SavingShare[] = [];
    for (const link of links) {
      const loan = loanState.get(link.loanId)!;
      if (link.typedAmount === null) hasNull = true;
      const wanted = link.typedAmount === null ? 0n : exactVnd(link.typedAmount);
      typedSum += wanted;
      const take = rem < wanted ? rem : wanted;
      rem -= take;
      const billDate = take > 0n ? firstUncoveredBill(loan)?.date ?? null : null;
      addMoney(loan, saving.endDate, take);
      shares.push({ loanId: link.loanId, amount: safeVnd(take), billDate });
    }
    divided.set(saving.id, { shares, incomplete: hasNull || typedSum !== amount });
  }

  for (const { saving, amount, links } of auto) {
    const shareAmt: bigint[] = links.map(() => 0n);
    const shareBill: (string | null)[] = links.map(() => null);
    let rem = amount;

    const onTime: { tickIdx: number; loan: LoanState; bill: ActiveBill }[] = [];
    const late: { tickIdx: number; loan: LoanState; bill: ActiveBill }[] = [];

    for (let tickIdx = 0; tickIdx < links.length; tickIdx++) {
      const link = links[tickIdx]!;
      const loan = loanState.get(link.loanId)!;
      for (const bill of loan.bills) {
        if (saving.endDate <= bill.day) onTime.push({ tickIdx, loan, bill });
        else late.push({ tickIdx, loan, bill });
      }
    }

    const compareEntries = (
      a: { tickIdx: number; bill: ActiveBill },
      b: { tickIdx: number; bill: ActiveBill },
    ): number =>
      cmpStr(a.bill.day, b.bill.day) ||
      cmpStr(a.bill.date, b.bill.date) ||
      a.tickIdx - b.tickIdx ||
      cmpStr(a.bill.id, b.bill.id);

    onTime.sort(compareEntries);
    late.sort(compareEntries);

    for (const entry of onTime) {
      if (rem <= 0n) break;
      const lacks = entry.bill.cumAmount - moneyAvailableBy(entry.loan, entry.bill.day);
      if (lacks <= 0n) continue;
      const take = rem < lacks ? rem : lacks;
      rem -= take;
      shareAmt[entry.tickIdx] = shareAmt[entry.tickIdx]! + take;
      if (shareBill[entry.tickIdx] === null) shareBill[entry.tickIdx] = entry.bill.date;
      addMoney(entry.loan, saving.endDate, take);
    }

    for (const entry of late) {
      if (rem <= 0n) break;
      const lacks = entry.bill.cumAmount - entry.loan.total;
      if (lacks <= 0n) continue;
      const take = rem < lacks ? rem : lacks;
      rem -= take;
      shareAmt[entry.tickIdx] = shareAmt[entry.tickIdx]! + take;
      if (shareBill[entry.tickIdx] === null) shareBill[entry.tickIdx] = entry.bill.date;
      addMoney(entry.loan, saving.endDate, take);
    }

    if (rem > 0n) {
      const noBillOrder: number[] = [];
      const withBillOrder: number[] = [];
      for (let tickIdx = 0; tickIdx < links.length; tickIdx++) {
        const loan = loanState.get(links[tickIdx]!.loanId)!;
        if (loan.bills.length === 0) noBillOrder.push(tickIdx);
        else withBillOrder.push(tickIdx);
      }
      for (const tickIdx of [...noBillOrder, ...withBillOrder]) {
        if (rem <= 0n) break;
        const loan = loanState.get(links[tickIdx]!.loanId)!;
        const lacks = loan.principal - loan.total;
        if (lacks <= 0n) continue;
        const take = rem < lacks ? rem : lacks;
        rem -= take;
        shareAmt[tickIdx] = shareAmt[tickIdx]! + take;
        addMoney(loan, saving.endDate, take);
      }
    }

    if (rem > 0n) {
      let targetIdx = links.findIndex((link) => loanState.get(link.loanId)!.principal > 0n);
      if (targetIdx < 0) targetIdx = 0;
      const loan = loanState.get(links[targetIdx]!.loanId)!;
      shareAmt[targetIdx] = shareAmt[targetIdx]! + rem;
      addMoney(loan, saving.endDate, rem);
      rem = 0n;
    }

    const shares: SavingShare[] = links.map((link, tickIdx) => {
      const amt = shareAmt[tickIdx]!;
      return {
        loanId: link.loanId,
        amount: safeVnd(amt),
        billDate: amt > 0n ? shareBill[tickIdx]! : null,
      };
    });
    divided.set(saving.id, { shares, incomplete: false });
  }

  return { divided, loanState };
}

/** Divides every saving in the plan over its linked loans. Key: saving id. */
export function divideSavings(plan: LoanSavingsPlan): Map<string, DividedSaving> {
  return runDivide(plan).divided;
}

/** Splits `total` proportionally by `shares` out of `whole` using exact cumulative floors. */
export function splitByShares(total: number, shares: readonly number[], whole: number): number[] {
  const t = exactVnd(total);
  const w = exactVnd(whole);
  const shareVals = shares.map((share) => exactVnd(share));
  if (shareVals.length === 0) return [];
  if (w === 0n) {
    if (t === 0n && shareVals.every((share) => share === 0n)) return shareVals.map(() => 0);
    throw new RangeError('Invalid whole VND amount');
  }
  const result: number[] = [];
  let cum = 0n;
  let prev = 0n;
  for (const share of shareVals) {
    cum += share;
    const next = (t * cum) / w;
    result.push(safeVnd(next - prev));
    prev = next;
  }
  return result;
}

/** Shortfall of the loan's next unpaid bill; null when it has none. */
export function loanMissing(plan: LoanSavingsPlan, loanId: string): number | null {
  const { loanState } = runDivide(plan);
  const loan = loanState.get(loanId);
  if (!loan) return null;
  const firstBill = loan.bills[0];
  if (!firstBill) return null;
  const lacks = firstBill.amount - moneyAvailableBy(loan, firstBill.day);
  return lacks > 0n ? safeVnd(lacks) : 0;
}

/**
 * Section 3, "opening a new saving": which returned money is used, oldest first within each loan,
 * loan by loan in ticked order. `limits` = fixed shares per loan, null when automatic.
 */
export function spendReturned<T extends { loanId: string; amount: number; returnedOn: string }>(
  lots: readonly T[],
  amount: number,
  loanIds: readonly string[],
  limits: ReadonlyMap<string, number> | null,
): { lots: T[]; used: number } {
  const totalWanted = exactVnd(amount);
  const left: bigint[] = lots.map((lot) => exactVnd(lot.amount));
  let remaining = totalWanted;

  const uniqueLoanIds: string[] = [];
  const seen = new Set<string>();
  for (const loanId of loanIds) {
    if (seen.has(loanId)) continue;
    seen.add(loanId);
    uniqueLoanIds.push(loanId);
  }

  function takeFromLoan(loanId: string, cap: bigint): void {
    let want = cap < remaining ? cap : remaining;
    if (want <= 0n) return;
    const indices: number[] = [];
    for (let i = 0; i < lots.length; i++) {
      if (lots[i]!.loanId === loanId && left[i]! > 0n) indices.push(i);
    }
    indices.sort((a, b) => cmpStr(lots[a]!.returnedOn, lots[b]!.returnedOn) || a - b);
    for (const idx of indices) {
      if (want <= 0n) break;
      const avail = left[idx]!;
      const use = want < avail ? want : avail;
      left[idx] = avail - use;
      want -= use;
      remaining -= use;
    }
  }

  if (limits !== null) {
    for (const loanId of uniqueLoanIds) {
      if (remaining <= 0n) break;
      const rawLimit = limits.get(loanId);
      if (rawLimit === undefined) continue;
      takeFromLoan(loanId, exactVnd(rawLimit));
    }
  }

  for (const loanId of uniqueLoanIds) {
    if (remaining <= 0n) break;
    takeFromLoan(loanId, remaining);
  }

  const outLots: T[] = [];
  for (let i = 0; i < lots.length; i++) {
    const rem = left[i]!;
    if (rem <= 0n) continue;
    outLots.push({ ...lots[i]!, amount: safeVnd(rem) });
  }
  return { lots: outLots, used: safeVnd(totalWanted - remaining) };
}

/** The plan without the edited saving, and without the returned money the draft spends. */
export function planWithoutDraft(plan: LoanSavingsPlan, draft: SavingDraft): LoanSavingsPlan {
  const draftAmount = exactVnd(draft.amount);
  exactVnd(draft.ownCashUsed);
  const savings = draft.replacesDepositId
    ? plan.savings.filter((saving) => saving.id !== draft.replacesDepositId)
    : [...plan.savings];

  const uniqueLinks: SavingLink[] = [];
  const seen = new Set<string>();
  for (const link of draft.links) {
    if (link.typedAmount !== null) exactVnd(link.typedAmount);
    if (seen.has(link.loanId)) continue;
    seen.add(link.loanId);
    uniqueLinks.push(link);
  }

  if (draft.ownCashUsed === 0 || uniqueLinks.length === 0) {
    return {
      today: plan.today,
      loans: plan.loans,
      savings,
      returned: plan.returned.map((ret) => ({ ...ret })),
    };
  }

  const loanIds = uniqueLinks.map((link) => link.loanId);
  let limits: Map<string, number> | null = null;
  if (uniqueLinks.length === 1) {
    limits = new Map([[uniqueLinks[0]!.loanId, safeVnd(draftAmount)]]);
  } else if (uniqueLinks.some((link) => link.typedAmount !== null)) {
    limits = new Map();
    let rem = draftAmount;
    for (const link of uniqueLinks) {
      const wanted = link.typedAmount === null ? 0n : exactVnd(link.typedAmount);
      const share = rem < wanted ? rem : wanted;
      rem -= share;
      limits.set(link.loanId, safeVnd(share));
    }
  }

  const walletLots: PlanReturned[] = [];
  const otherLots: PlanReturned[] = [];
  for (const ret of plan.returned) {
    if (ret.walletId === draft.walletId) walletLots.push(ret);
    else otherLots.push({ ...ret });
  }
  const spent = spendReturned(walletLots, draft.ownCashUsed, loanIds, limits);

  return {
    today: plan.today,
    loans: plan.loans,
    savings,
    returned: [...otherLots, ...spent.lots],
  };
}

function newestCreatedAt(savings: readonly PlanSaving[]): string {
  let max = '';
  for (const saving of savings) {
    if (saving.createdAt > max) max = saving.createdAt;
  }
  return max ? `${max}\uffff` : '9999-12-31T23:59:59.999Z';
}

function uniqueDraftId(savings: readonly PlanSaving[]): string {
  const existing = new Set(savings.map((saving) => saving.id));
  let id = '__draft__';
  while (existing.has(id)) id += '_';
  return id;
}

export function previewSaving(plan: LoanSavingsPlan, draft: SavingDraft): SavingPreview {
  const base = planWithoutDraft(plan, draft);
  const late: { loanId: string; date: string }[] = [];

  if (draft.endDate !== null && draft.links.length > 0) {
    const { loanState } = runDivide(base);
    const seen = new Set<string>();
    for (const link of draft.links) {
      if (seen.has(link.loanId)) continue;
      seen.add(link.loanId);
      const loan = loanState.get(link.loanId);
      if (!loan) continue;
      const uncovered = firstUncoveredBill(loan);
      if (uncovered && uncovered.date < draft.endDate) {
        late.push({ loanId: loan.id, date: uncovered.date });
      }
    }
  }

  const replaced = draft.replacesDepositId
    ? plan.savings.find((saving) => saving.id === draft.replacesDepositId)
    : undefined;
  const draftId = replaced?.id ?? draft.replacesDepositId ?? uniqueDraftId(base.savings);
  const createdAt = replaced?.createdAt ?? newestCreatedAt(base.savings);

  const draftSaving: PlanSaving = {
    id: draftId,
    walletId: draft.walletId,
    amount: draft.amount,
    endDate: draft.endDate ?? plan.today,
    createdAt,
    links: draft.links,
  };

  const divided = divideSavings({
    ...base,
    savings: [...base.savings, draftSaving],
  }).get(draftId);

  return {
    shares: divided?.shares ?? [],
    incomplete: divided?.incomplete ?? false,
    late,
  };
}

export function depositLinks(
  d: Pick<TermDepositView, 'loanId' | 'loanLinks'>,
): { loanId: string; typedAmount: number | null; finalAmount: number | null }[] {
  if (d.loanLinks !== undefined) return d.loanLinks.map((link) => ({ ...link }));
  if (d.loanId) return [{ loanId: d.loanId, typedAmount: null, finalAmount: null }];
  return [];
}
