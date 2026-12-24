/**
 * Contract (bank) loans — monthly interest-saving / principal split, end-date projection,
 * and upcoming interest bills.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §8.
 */

import type { LoanWithState } from './contractLoanPlan';
import { clampedDate, parts } from '@cc/core';
import { addDays, type ContractLoanTerms, interestDates, periodInterest, rateOn } from './contractLoan';
import { buildSchedule, diffDays, solveAnnuityPayment } from './contractLoanSchedule';

export type PlannerMode = 'fixed' | 'percent';
export interface PlannerSetting {
  mode: PlannerMode;
  amount: number;
  percent: number; // 0..100
}
export interface AlreadySaved {
  amount: number;
  forDate: string;
}
export interface PlannerLoan extends LoanWithState {
  name: string;
  alreadySaved: AlreadySaved | null;
}
export interface PlannerInput {
  loans: PlannerLoan[]; // own loans only (caller filters paid_by 'other')
  today: string; // 'YYYY-MM-DD'
  paydayDay: number; // 1..28; current plan's fixed day, else 1
  setting: PlannerSetting;
  income: number; // ₫ used for percent mode
}
export interface PlannerLoanMonth {
  loanId: string;
  forDate: string; // interest date this saving is for
  billEstimate: number; // estimated interest of that period
  interestSaving: number; // max(0, bill − alreadySaved) ÷ paydaysLeft, rounded up to 1.000 ₫
  depositBefore: string; // forDate − 5 days
  requiredPrincipal: number; // contract-required principal this month (0 for free loans)
  principal: number; // principal part assigned to this loan
}
export interface PlannerBill {
  loanId: string;
  date: string;
  estimate: number;
}
export interface PlannerResult {
  monthlyAmount: number; // fixed amount, or round(income × percent / 100)
  loans: PlannerLoanMonth[];
  interestShort: number; // Σ savings − amount when positive, else 0
  requiredShort: number; // Σ required − principal part when positive, else 0
  endDate: string | null; // last payday that clears every loan; null when interestShort > 0
  contractEndDate: string; // latest terms.endDate
  totalInterest: number; // remaining interest under the plan
  contractTotalInterest: number; // remaining interest with no extra principal
  bills: PlannerBill[]; // next 2 interest dates per loan, projected with the plan
}

const MAX_ROUNDS = 8;

function clampPaydayDay(paydayDay: number): number {
  return Math.max(1, Math.min(28, Math.trunc(paydayDay)));
}

function nextPaydayOnOrAfter(date: string, paydayDay: number): string {
  const day = clampPaydayDay(paydayDay);
  const [y, m] = parts(date);
  const cand = clampedDate(y, m, day);
  if (cand >= date) return cand;
  const total = y * 12 + m;
  return clampedDate(Math.floor(total / 12), (total % 12) + 1, day);
}

function nextMonthPayday(payday: string, paydayDay: number): string {
  const day = clampPaydayDay(paydayDay);
  const [y, m] = parts(payday);
  const total = y * 12 + m;
  return clampedDate(Math.floor(total / 12), (total % 12) + 1, day);
}

/** Payday dates `p` (day-of-month `paydayDay`) with `fromIncl <= p < toExcl`, ascending. */
export function paydaysBetween(fromIncl: string, toExcl: string, paydayDay: number): string[] {
  if (fromIncl >= toExcl) return [];
  const day = clampPaydayDay(paydayDay);
  const [fy, fm] = parts(fromIncl);
  let ym = fy * 12 + (fm - 1);
  if (clampedDate(fy, fm, day) < fromIncl) ym++;
  const out: string[] = [];
  for (;;) {
    const y = Math.floor(ym / 12);
    const m = (ym % 12) + 1;
    const d = clampedDate(y, m, day);
    if (d >= toExcl) break;
    out.push(d);
    ym++;
  }
  return out;
}

function countPaydaysBetween(fromIncl: string, toExcl: string, paydayDay: number): number {
  if (fromIncl >= toExcl) return 0;
  const day = clampPaydayDay(paydayDay);
  const [fy, fm] = parts(fromIncl);
  let firstYm = fy * 12 + (fm - 1);
  if (clampedDate(fy, fm, day) < fromIncl) firstYm++;
  const [ty, tm] = parts(toExcl);
  let lastYm = ty * 12 + (tm - 1);
  if (clampedDate(ty, tm, day) >= toExcl) lastYm--;
  return lastYm >= firstYm ? lastYm - firstYm + 1 : 0;
}

/** `ceil((numerator / divisor) / 1000) * 1000` in exact integer arithmetic. */
function ceilTo1000(numerator: number, divisor: number): number {
  if (numerator <= 0) return 0;
  const step = Math.max(1, divisor) * 1_000;
  return Math.floor((numerator + step - 1) / step) * 1_000;
}

function computeMonthlyAmount(setting: PlannerSetting, income: number): number {
  if (setting.mode === 'fixed') {
    return Math.max(0, Math.round(setting.amount));
  }
  const pct = Math.max(0, Math.min(100, setting.percent));
  return Math.max(0, Math.round((Math.max(0, income) * pct) / 100));
}

/** Per-payday VND budget for a plan loan line (fixed ₫ or bps of income); never negative. */
export function loanLineAmount(
  line: { mode: 'fixed' | 'percent'; amount: number | null; bps: number | null },
  income: number,
): number {
  if (line.mode === 'fixed') {
    return Math.max(0, Math.round(line.amount ?? 0));
  }
  const inc = Math.max(0, income);
  const bps = Math.max(0, line.bps ?? 0);
  return Math.max(0, Math.round((inc * bps) / 10_000));
}

function isInGrace(t: ContractLoanTerms, dates: string[], idx: number): boolean {
  const isLast = idx === dates.length - 1;
  return !isLast && t.graceEnd !== null && dates[idx]! < t.graceEnd;
}

interface LoanMeta {
  loan: PlannerLoan;
  dates: string[];
  periodDaysAll: number[];
  totalNonGrace: number;
  fixedEqualPrincipal: number;
}

interface LoanSimState {
  meta: LoanMeta;
  periodIdx: number;
  prevDate: string;
  balance: number;
  periodStartBalance: number;
  periodChanges: { date: string; principalLeft: number }[];
  periodExtraApplied: number;
  hadExtraPrevPeriod: boolean;
  hadExtraThisPeriod: boolean;
  remainingNonGrace: number;
  annuityPayment: number | null;
  annuityRate: number | null;
  clearedDate: string | null;
  bills: PlannerBill[];
  actualBills: (number | null)[];
  periodSavings: (number | null)[];
  periodEntered: boolean;
  currentBillEst: number;
  currentSaving: number;
  periodRequiredPrincipal: number;
  currentReqPerPayday: number;
}

function computePeriodInterest(
  s: LoanSimState,
  today: string,
  date: string,
): number {
  const t = s.meta.loan.terms;
  const state = s.meta.loan.state;
  if (s.periodIdx === 0 && state.nextInterestDate === date) {
    if (s.periodExtraApplied === 0) {
      return state.nextInterestEstimate;
    }
    const baseRem = periodInterest(
      t,
      [{ date: today, principalLeft: s.periodStartBalance }],
      today,
      date,
    );
    const newRem = periodInterest(
      t,
      [{ date: today, principalLeft: s.periodStartBalance }, ...s.periodChanges.slice(1)],
      today,
      date,
    );
    return Math.max(0, state.nextInterestEstimate - (baseRem - newRem));
  }
  return periodInterest(t, s.periodChanges, s.prevDate, date);
}

function computeScheduledPrincipal(
  s: LoanSimState,
  date: string,
  billEst: number,
): number {
  const t = s.meta.loan.terms;
  const dates = s.meta.dates;
  const idx = s.periodIdx;
  const isLast = idx === dates.length - 1;
  const inGrace = isInGrace(t, dates, idx);

  if (s.balance <= 0 || t.principalMode === 'free' || inGrace) return 0;

  if (t.principalMode === 'equal') {
    if (isLast || s.remainingNonGrace <= 1) return s.balance;
    if (t.shortenOnPrepay) return Math.min(s.balance, s.meta.fixedEqualPrincipal);
    return Math.min(s.balance, Math.round(s.balance / s.remainingNonGrace));
  }

  // annuity
  if (isLast) return s.balance;
  const curRate = rateOn(t.rates, date);
  const needsSolve =
    s.annuityPayment === null ||
    s.annuityRate !== curRate ||
    (s.hadExtraPrevPeriod && !t.shortenOnPrepay);
  if (needsSolve) {
    const remDays: number[] = [];
    for (let j = idx; j < dates.length; j++) {
      if (!isInGrace(t, dates, j)) remDays.push(s.meta.periodDaysAll[j]!);
    }
    s.annuityPayment = solveAnnuityPayment(s.balance, remDays, curRate, billEst);
    s.annuityRate = curRate;
  }
  return Math.min(s.balance, Math.max(0, s.annuityPayment! - billEst));
}

function finalizePeriod(s: LoanSimState, today: string, applyUnpaidRequired: boolean): number {
  const t = s.meta.loan.terms;
  const dates = s.meta.dates;
  const idx = s.periodIdx;
  const date = dates[idx]!;
  const isLast = idx === dates.length - 1;
  const inGrace = isInGrace(t, dates, idx);

  const actualInterest = computePeriodInterest(s, today, date);
  s.actualBills[idx] = actualInterest;
  if (s.bills.length < 2) {
    s.bills.push({ loanId: s.meta.loan.id, date, estimate: actualInterest });
  }

  if (s.balance > 0) {
    if (isLast) {
      s.balance = 0;
      s.clearedDate = date;
    } else if (applyUnpaidRequired && t.principalMode !== 'free' && !inGrace) {
      const req = s.periodEntered
        ? s.periodRequiredPrincipal
        : computeScheduledPrincipal(s, date, actualInterest);
      const unpaidReq = Math.max(0, req - s.periodExtraApplied);
      if (unpaidReq > 0) {
        s.balance = Math.max(0, s.balance - unpaidReq);
        if (s.balance <= 0) s.clearedDate = date;
      }
    }
  }

  if (!inGrace) s.remainingNonGrace--;
  s.hadExtraPrevPeriod = s.hadExtraThisPeriod;
  s.hadExtraThisPeriod = false;
  s.prevDate = date;
  s.periodIdx++;
  s.periodStartBalance = s.balance;
  s.periodChanges = [{ date: s.prevDate, principalLeft: s.balance }];
  s.periodExtraApplied = 0;
  s.periodEntered = false;

  return actualInterest;
}

interface RoundResult {
  firstPaydayLoans: PlannerLoanMonth[];
  interestShort: number;
  requiredShort: number;
  endDate: string | null;
  totalInterest: number;
  bills: PlannerBill[];
  actualBills: (number | null)[][];
  periodSavings: (number | null)[][];
}

function runRound(
  metas: LoanMeta[],
  today: string,
  paydayDay: number,
  nextPayday: string,
  monthlyAmount: number,
  prevBills: (number | null)[][],
): RoundResult {
  const sims: LoanSimState[] = metas.map((meta) => {
    const initialPrev = meta.loan.state.lastInterestDate ?? meta.loan.terms.startDate;
    return {
      meta,
      periodIdx: 0,
      prevDate: initialPrev,
      balance: meta.loan.state.principalLeft,
      periodStartBalance: meta.loan.state.principalLeft,
      periodChanges: [{ date: initialPrev, principalLeft: meta.loan.state.principalLeft }],
      periodExtraApplied: 0,
      hadExtraPrevPeriod: false,
      hadExtraThisPeriod: false,
      remainingNonGrace: meta.totalNonGrace,
      annuityPayment: null,
      annuityRate: null,
      clearedDate: null,
      bills: [],
      actualBills: new Array<number | null>(meta.dates.length).fill(null),
      periodSavings: new Array<number | null>(meta.dates.length).fill(null),
      periodEntered: false,
      currentBillEst: 0,
      currentSaving: 0,
      periodRequiredPrincipal: 0,
      currentReqPerPayday: 0,
    };
  });

  let totalInterest = 0;
  let firstPaydayLoans: PlannerLoanMonth[] = [];
  let firstInterestShort = 0;
  let firstRequiredShort = 0;
  let isFirstPayday = true;
  let p = nextPayday;

  for (;;) {
    // 1. Finalize any interest dates <= p that have passed.
    for (const s of sims) {
      while (s.balance > 0 && s.periodIdx < s.meta.dates.length && s.meta.dates[s.periodIdx]! <= p) {
        totalInterest += finalizePeriod(s, today, true);
      }
    }

    // 2. Collect loans still active at payday p.
    const activeIdx: number[] = [];
    for (let i = 0; i < sims.length; i++) {
      const s = sims[i]!;
      if (s.balance > 0 && s.periodIdx < s.meta.dates.length) {
        activeIdx.push(i);
      }
    }
    if (activeIdx.length === 0) break;

    // 3. Enter any new period for active loans.
    for (const i of activeIdx) {
      const s = sims[i]!;
      if (s.periodEntered) continue;
      const date = s.meta.dates[s.periodIdx]!;
      const paydaysLeft = isFirstPayday
        ? Math.max(1, countPaydaysBetween(nextPayday, date, paydayDay))
        : Math.max(1, countPaydaysBetween(s.prevDate, date, paydayDay));

      const prevBill = prevBills[i]?.[s.periodIdx] ?? null;
      let billEst: number;
      if (prevBill !== null) {
        billEst = prevBill;
      } else if (s.periodIdx === 0 && s.meta.loan.state.nextInterestDate === date) {
        billEst = s.meta.loan.state.nextInterestEstimate;
      } else {
        billEst = periodInterest(
          s.meta.loan.terms,
          [{ date: s.prevDate, principalLeft: s.balance }],
          s.prevDate,
          date,
        );
      }

      const already =
        isFirstPayday &&
        s.meta.loan.alreadySaved !== null &&
        s.meta.loan.alreadySaved.forDate === date
          ? Math.max(0, s.meta.loan.alreadySaved.amount)
          : 0;

      const saving = ceilTo1000(Math.max(0, billEst - already), paydaysLeft);
      const periodReq = computeScheduledPrincipal(s, date, billEst);
      const baseReqPerPayday =
        paydaysLeft <= 1 ? periodReq : Math.round(periodReq / paydaysLeft);
      const minPerPayday = ceilTo1000(s.meta.loan.terms.minPrincipalPerYear ?? 0, 12);
      const reqPerPayday = Math.max(baseReqPerPayday, minPerPayday);

      s.currentBillEst = billEst;
      s.currentSaving = saving;
      s.periodRequiredPrincipal = periodReq;
      s.currentReqPerPayday = reqPerPayday;
      s.periodSavings[s.periodIdx] = saving;
      s.periodEntered = true;
    }

    // 4. Split monthlyAmount across active loans for payday p.
    let totalSaving = 0;
    let totalReq = 0;
    for (const i of activeIdx) {
      const s = sims[i]!;
      totalSaving += s.currentSaving;
      totalReq += Math.min(s.balance, s.currentReqPerPayday);
    }

    const intShort = Math.max(0, totalSaving - monthlyAmount);
    const principalPart = intShort > 0 ? 0 : monthlyAmount - totalSaving;
    const reqShort = Math.max(0, totalReq - principalPart);

    const assignedPrincipal = new Array<number>(sims.length).fill(0);
    if (intShort === 0 && principalPart > 0) {
      let rem = principalPart;
      // First cover each loan's contract-required principal.
      for (const i of activeIdx) {
        if (rem <= 0) break;
        const s = sims[i]!;
        const req = Math.min(s.balance, s.currentReqPerPayday);
        const give = Math.min(rem, req);
        assignedPrincipal[i] = give;
        rem -= give;
      }
      // Remaining principal goes to highest current rate first (ties: larger principalLeft first).
      if (rem > 0) {
        const ranked = [...activeIdx].sort((a, b) => {
          const sa = sims[a]!;
          const sb = sims[b]!;
          const ra = rateOn(sa.meta.loan.terms.rates, p);
          const rb = rateOn(sb.meta.loan.terms.rates, p);
          if (rb !== ra) return rb - ra;
          if (sb.balance !== sa.balance) return sb.balance - sa.balance;
          return a - b;
        });
        for (const i of ranked) {
          if (rem <= 0) break;
          const s = sims[i]!;
          const room = s.balance - assignedPrincipal[i]!;
          if (room <= 0) continue;
          const give = Math.min(rem, room);
          assignedPrincipal[i]! += give;
          rem -= give;
        }
      }
    }

    if (isFirstPayday) {
      firstInterestShort = intShort;
      firstRequiredShort = reqShort;
      firstPaydayLoans = activeIdx.map((i) => {
        const s = sims[i]!;
        const forDate = s.meta.dates[s.periodIdx]!;
        return {
          loanId: s.meta.loan.id,
          forDate,
          billEstimate: s.currentBillEst,
          interestSaving: s.currentSaving,
          depositBefore: addDays(forDate, -5),
          requiredPrincipal: Math.min(s.balance, s.currentReqPerPayday),
          principal: assignedPrincipal[i]!,
        };
      });
      isFirstPayday = false;
    }

    // 5. Apply principal payments for payday p in the projection.
    for (const i of activeIdx) {
      const s = sims[i]!;
      let payPrincipal: number;
      if (intShort > 0) {
        payPrincipal = 0;
      } else if (reqShort > 0) {
        // Spec §5.5: use the required amount in the projection when principal part is short.
        payPrincipal = Math.min(s.balance, s.currentReqPerPayday);
      } else {
        payPrincipal = assignedPrincipal[i]!;
      }

      if (payPrincipal > 0) {
        s.balance -= payPrincipal;
        s.periodExtraApplied += payPrincipal;
        s.periodChanges.push({ date: p, principalLeft: s.balance });
        if (payPrincipal > s.currentReqPerPayday) {
          s.hadExtraThisPeriod = true;
        }
        if (s.balance <= 0) {
          // Finalize the open period immediately; balance is 0 from p onward.
          const date = s.meta.dates[s.periodIdx]!;
          const actualInterest = computePeriodInterest(s, today, date);
          totalInterest += actualInterest;
          s.actualBills[s.periodIdx] = actualInterest;
          if (s.bills.length < 2) {
            s.bills.push({ loanId: s.meta.loan.id, date, estimate: actualInterest });
          }
          s.clearedDate = p;
          s.periodIdx = s.meta.dates.length;
        }
      }
    }

    // 6. Advance to next month's payday.
    p = nextMonthPayday(p, paydayDay);
  }

  let endDate: string | null = null;
  if (firstInterestShort === 0) {
    for (const s of sims) {
      if (s.clearedDate !== null && (endDate === null || s.clearedDate > endDate)) {
        endDate = s.clearedDate;
      }
    }
  }

  const bills: PlannerBill[] = [];
  for (const s of sims) {
    for (const b of s.bills) bills.push(b);
  }
  bills.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    firstPaydayLoans,
    interestShort: firstInterestShort,
    requiredShort: firstRequiredShort,
    endDate,
    totalInterest,
    bills,
    actualBills: sims.map((s) => s.actualBills),
    periodSavings: sims.map((s) => s.periodSavings),
  };
}

function savingsEqual(a: (number | null)[][], b: (number | null)[][]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i]!;
    const bi = b[i]!;
    if (ai.length !== bi.length) return false;
    for (let j = 0; j < ai.length; j++) {
      if (ai[j] !== bi[j]) return false;
    }
  }
  return true;
}

/**
 * Split a monthly loan amount into per-loan interest savings and principal payments,
 * project the payoff end date, total remaining interest, and upcoming interest bills.
 */
export function planLoanMonthly(input: PlannerInput): PlannerResult {
  const { today, paydayDay, setting, income } = input;
  const monthlyAmount = computeMonthlyAmount(setting, income);

  const active = input.loans.filter(
    (l) => !l.state.paidOff && l.state.principalLeft > 0 && today < l.terms.endDate,
  );
  if (active.length === 0) {
    return {
      monthlyAmount,
      loans: [],
      interestShort: 0,
      requiredShort: 0,
      endDate: null,
      contractEndDate: '',
      totalInterest: 0,
      contractTotalInterest: 0,
      bills: [],
    };
  }

  let contractEndDate = '';
  let contractTotalInterest = 0;
  const metas: LoanMeta[] = active.map((loan) => {
    const t = loan.terms;
    if (t.endDate > contractEndDate) contractEndDate = t.endDate;

    const contractSched = buildSchedule(t, loan.state, today);
    for (const row of contractSched) contractTotalInterest += row.interest;

    const dates = interestDates(t, today, t.endDate);
    if (dates.at(-1) !== t.endDate && t.endDate > today) dates.push(t.endDate);

    let totalNonGrace = 0;
    for (let i = 0; i < dates.length; i++) {
      if (!isInGrace(t, dates, i)) totalNonGrace++;
    }
    const fixedEqualPrincipal =
      totalNonGrace > 0 ? Math.round(loan.state.principalLeft / totalNonGrace) : loan.state.principalLeft;

    const periodDaysAll = new Array<number>(dates.length);
    let prev = loan.state.lastInterestDate ?? t.startDate;
    for (let j = 0; j < dates.length; j++) {
      const d = dates[j]!;
      periodDaysAll[j] = diffDays(prev, d);
      prev = d;
    }

    return {
      loan,
      dates,
      periodDaysAll,
      totalNonGrace,
      fixedEqualPrincipal,
    };
  });

  const nextPayday = nextPaydayOnOrAfter(today, paydayDay);
  let billEstimates: (number | null)[][] = metas.map((m) =>
    new Array<number | null>(m.dates.length).fill(null),
  );
  let prevSavings: (number | null)[][] | null = null;
  let result!: RoundResult;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    result = runRound(metas, today, paydayDay, nextPayday, monthlyAmount, billEstimates);
    if (prevSavings !== null && savingsEqual(prevSavings, result.periodSavings)) {
      break;
    }
    prevSavings = result.periodSavings;
    billEstimates = result.actualBills;
  }

  return {
    monthlyAmount,
    loans: result.firstPaydayLoans,
    interestShort: result.interestShort,
    requiredShort: result.requiredShort,
    endDate: result.endDate,
    contractEndDate,
    totalInterest: result.totalInterest,
    contractTotalInterest,
    bills: result.bills,
  };
}
