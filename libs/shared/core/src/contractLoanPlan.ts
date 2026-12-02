/**
 * Contract (bank) loans — interest cover target, spare-money estimate, and repayment plans.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §7–§9.
 */

import {
  addDays,
  clampedDate,
  daysInMonth,
  interestDates,
  parts,
  periodInterest,
  rateOn,
  ymd,
  type ContractLoanTerms,
  type LoanState,
} from './contractLoan';
import {
  buildSchedule,
  compareSchedules,
  diffDays,
  scheduleEndLump,
  solveAnnuityPayment,
  type ExtraPrincipal,
  type LoanEndLump,
  type ScheduleRow,
} from './contractLoanSchedule';

export interface LoanWithState {
  id: string;
  terms: ContractLoanTerms;
  state: LoanState;
}

export interface SpareMonth {
  month: string; // 'YYYY-MM', complete months only
  income: number;
  spending: number;
}

export type LoanPlanKey = 'contract' | 'comfortable' | 'fastest' | 'custom';

export interface LoanPlanMonth {
  month: string;
  extra: number;
  required: number;
  coveredByFund: number;
  short: number;
}

export interface LoanPlanView {
  key: LoanPlanKey;
  monthlyExtra: number;
  endDate: string;
  totalInterest: number;
  interestSaved: number;
  monthsSooner: number;
  finalLump: LoanEndLump | null;
  months: LoanPlanMonth[]; // next 12
}

// ---- month helpers ----

function addMonths(ymdStr: string, months: number): string {
  const [y, m, d] = parts(ymdStr);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return clampedDate(ny, nm, d);
}

function nextMonth(ym: string): string {
  const [y = 0, m = 1] = ym.split('-').map(Number);
  return m === 12
    ? `${String(y + 1).padStart(4, '0')}-01`
    : `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}`;
}

function monthEndDate(ym: string): string {
  const [y = 0, m = 1] = ym.split('-').map(Number);
  return ymd(y, m, daysInMonth(y, m));
}

// ---- interest cover ----

/**
 * Total interest due across `loans` over the next `months` months from `today`,
 * computed on today's principal with each loan's rate raised by `stressMicro`.
 */
export function coverTarget(
  loans: LoanWithState[],
  today: string,
  months: number,
  stressMicro: number,
): number {
  if (months <= 0) return 0;
  const toDate = addMonths(today, months);
  let total = 0;

  for (const { terms: t, state } of loans) {
    if (state.paidOff || state.principalLeft <= 0 || today >= t.endDate) continue;
    const horizon = toDate < t.endDate ? toDate : t.endDate;
    const dates = interestDates(t, today, horizon);
    if (t.endDate <= toDate && t.endDate > today && dates.at(-1) !== t.endDate) {
      dates.push(t.endDate);
    }
    if (dates.length === 0) continue;

    const tEff: ContractLoanTerms =
      stressMicro !== 0
        ? { ...t, rates: t.rates.map((r) => ({ ...r, partBMicro: r.partBMicro + stressMicro })) }
        : t;

    let prevDate = state.lastInterestDate ?? t.startDate;
    for (const d of dates) {
      total += periodInterest(
        tEff,
        [{ date: prevDate, principalLeft: state.principalLeft }],
        prevDate,
        d,
      );
      prevDate = d;
    }
  }

  return total;
}

// ---- spare estimate ----

/**
 * Estimate monthly spare money as the median of `income - spending` over the last 6
 * complete months (excluding `excluded`). Even count uses lower middle.
 * Fewer than 3 included months sets `weak: true` and `amount: null` unless `override` is given.
 */
export function spareEstimate(
  months: SpareMonth[],
  excluded: string[],
  override: number | null,
): { amount: number | null; basedOn: string[]; weak: boolean } {
  const recent = [...months]
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
    .slice(-6);
  const excludedSet = new Set(excluded);
  const included = recent.filter((m) => !excludedSet.has(m.month));
  const basedOn = included.map((m) => m.month);
  const weak = included.length < 3;

  if (override !== null) {
    return { amount: override, basedOn, weak };
  }
  if (weak) {
    return { amount: null, basedOn, weak };
  }

  const diffs = included.map((m) => m.income - m.spending).sort((a, b) => a - b);
  const mid = Math.floor((diffs.length - 1) / 2);
  return { amount: diffs[mid]!, basedOn, weak };
}

// ---- repayment plans ----

interface LoanSim {
  loan: LoanWithState;
  today: string;
  dates: string[];
  periodDaysAll: number[];
  dateIdx: number;
  balance: number;
  prevDate: string;
  remainingNonGrace: number;
  fixedEqualPrincipal: number;
  annuityPayment: number | null;
  annuityRate: number | null;
  extras: ExtraPrincipal[];
  pendingExtras: ExtraPrincipal[];
}

function isInGrace(t: ContractLoanTerms, dates: string[], idx: number): boolean {
  const isLast = idx === dates.length - 1;
  return !isLast && t.graceEnd !== null && dates[idx]! < t.graceEnd;
}

function createLoanSim(loan: LoanWithState, today: string): LoanSim {
  const t = loan.terms;
  const dates = interestDates(t, today, t.endDate);
  if (dates.at(-1) !== t.endDate && t.endDate > today) dates.push(t.endDate);

  let totalNonGrace = 0;
  for (let i = 0; i < dates.length; i++) {
    if (!isInGrace(t, dates, i)) totalNonGrace++;
  }
  const fixedEqualPrincipal =
    totalNonGrace > 0 ? Math.round(loan.state.principalLeft / totalNonGrace) : loan.state.principalLeft;

  const initialPrevDate = loan.state.lastInterestDate ?? t.startDate;
  const periodDaysAll: number[] = new Array(dates.length);
  {
    let p = initialPrevDate;
    for (let j = 0; j < dates.length; j++) {
      const d = dates[j]!;
      periodDaysAll[j] = diffDays(p, d);
      p = d;
    }
  }

  return {
    loan,
    today,
    dates,
    periodDaysAll,
    dateIdx: 0,
    balance: loan.state.principalLeft,
    prevDate: initialPrevDate,
    remainingNonGrace: totalNonGrace,
    fixedEqualPrincipal,
    annuityPayment: null,
    annuityRate: null,
    extras: [],
    pendingExtras: [],
  };
}

function effectiveBalance(s: LoanSim): number {
  let pending = 0;
  for (const e of s.pendingExtras) pending += e.amount;
  return Math.max(0, s.balance - pending);
}

/** Step a loan simulation forward by one interest date using `periodInterest` and `solveAnnuityPayment`. */
function stepLoanRow(s: LoanSim): { required: number; balanceAfter: number } {
  const t = s.loan.terms;
  const idx = s.dateIdx;
  const date = s.dates[idx]!;
  const isLast = idx === s.dates.length - 1;
  const inGrace = isInGrace(t, s.dates, idx);

  const periodChanges: { date: string; principalLeft: number }[] = [
    { date: s.prevDate, principalLeft: s.balance },
  ];
  const sortedPending = [...s.pendingExtras].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
  let extraApplied = 0;
  let runningBal = s.balance;
  for (const e of sortedPending) {
    const applied = Math.min(runningBal, e.amount);
    if (applied > 0) {
      runningBal -= applied;
      extraApplied += applied;
      periodChanges.push({ date: e.date, principalLeft: runningBal });
    }
  }

  let interest: number;
  if (idx === 0 && s.loan.state.nextInterestDate === date) {
    if (extraApplied === 0) {
      interest = s.loan.state.nextInterestEstimate;
    } else {
      const baseRem = periodInterest(
        t,
        [{ date: s.today, principalLeft: s.balance }],
        s.today,
        date,
      );
      const newRem = periodInterest(
        t,
        [{ date: s.today, principalLeft: s.balance }, ...periodChanges.slice(1)],
        s.today,
        date,
      );
      interest = Math.max(0, s.loan.state.nextInterestEstimate - (baseRem - newRem));
    }
  } else {
    interest = periodInterest(t, periodChanges, s.prevDate, date);
  }
  const balAfterExtra = runningBal;

  let schedPrincipal = 0;
  if (balAfterExtra > 0) {
    if (t.principalMode === 'free') {
      schedPrincipal = isLast ? balAfterExtra : 0;
    } else if (t.principalMode === 'equal') {
      if (!inGrace) {
        if (isLast || s.remainingNonGrace <= 1) {
          schedPrincipal = balAfterExtra;
        } else if (t.shortenOnPrepay) {
          schedPrincipal = Math.min(balAfterExtra, s.fixedEqualPrincipal);
        } else {
          schedPrincipal = Math.min(balAfterExtra, Math.round(balAfterExtra / s.remainingNonGrace));
        }
      }
    } else {
      if (!inGrace) {
        const curRate = rateOn(t.rates, date);
        const needsSolve =
          s.annuityPayment === null ||
          s.annuityRate !== curRate ||
          (extraApplied > 0 && !t.shortenOnPrepay);
        if (needsSolve) {
          const remDays: number[] = [];
          for (let j = idx; j < s.dates.length; j++) {
            if (!isInGrace(t, s.dates, j)) remDays.push(s.periodDaysAll[j]!);
          }
          s.annuityPayment = solveAnnuityPayment(balAfterExtra, remDays, curRate, interest);
          s.annuityRate = curRate;
        }
        if (isLast) {
          schedPrincipal = balAfterExtra;
        } else {
          schedPrincipal = Math.min(balAfterExtra, Math.max(0, s.annuityPayment! - interest));
        }
      }
    }
  }

  if (!inGrace) s.remainingNonGrace--;
  const balanceAfter = balAfterExtra - schedPrincipal;
  s.balance = balanceAfter;
  s.prevDate = date;
  s.pendingExtras = [];
  s.dateIdx++;

  return { required: interest + schedPrincipal, balanceAfter };
}

/** Peek a loan's required payment and post-month state across all its interest dates in `month`. */
function peekMonth(
  s: LoanSim,
  month: string,
): { required: number; balAfterMonth: number; nextState: LoanSim } {
  const clone: LoanSim = {
    ...s,
    pendingExtras: [...s.pendingExtras],
  };
  if (clone.balance <= 0) return { required: 0, balAfterMonth: 0, nextState: clone };
  let required = 0;
  while (clone.dateIdx < clone.dates.length && clone.dates[clone.dateIdx]!.slice(0, 7) === month) {
    if (clone.balance <= 0) break;
    const res = stepLoanRow(clone);
    required += res.required;
  }
  return { required, balAfterMonth: effectiveBalance(clone), nextState: clone };
}

function monthlyPayDate(s: LoanSim, month: string, today: string, todayDay: number): string {
  if (s.dateIdx < s.dates.length && s.dates[s.dateIdx]!.slice(0, 7) === month) {
    return s.dates[s.dateIdx]!;
  }
  const [y = 0, m = 1] = month.split('-').map(Number);
  let d = clampedDate(y, m, todayDay);
  const minDate = addDays(today, 1);
  if (d < minDate) d = minDate;
  if (d > s.loan.terms.endDate) d = s.loan.terms.endDate;
  return d;
}

function mergeSchedules(lists: ScheduleRow[][]): ScheduleRow[] {
  const merged: ScheduleRow[] = [];
  for (const list of lists) {
    for (const row of list) merged.push(row);
  }
  merged.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return merged;
}

function combinedFinalLump(
  active: LoanWithState[],
  schedules: ScheduleRow[][],
): LoanEndLump | null {
  let latestDate = '';
  const byDate = new Map<string, number>();
  for (let i = 0; i < active.length; i++) {
    const lump = scheduleEndLump(active[i]!.terms, schedules[i]!);
    if (!lump) continue;
    byDate.set(lump.date, (byDate.get(lump.date) ?? 0) + lump.amount);
    if (lump.date > latestDate) latestDate = lump.date;
  }
  if (!latestDate) return null;
  return { date: latestDate, amount: byDate.get(latestDate)! };
}

function contractMonths(
  combinedBase: ScheduleRow[],
  firstMonth: string,
  avail: number,
  initialFund: number,
): LoanPlanMonth[] {
  const requiredByMonth = new Map<string, number>();
  for (const r of combinedBase) {
    const ym = r.date.slice(0, 7);
    requiredByMonth.set(ym, (requiredByMonth.get(ym) ?? 0) + r.payment);
  }
  const months: LoanPlanMonth[] = [];
  let cur = firstMonth;
  let fundLeft = initialFund;
  for (let i = 0; i < 12; i++) {
    const required = requiredByMonth.get(cur) ?? 0;
    const coveredByFund = Math.min(fundLeft, required);
    fundLeft -= coveredByFund;
    months.push({
      month: cur,
      extra: 0,
      required,
      coveredByFund,
      short: Math.max(0, required - coveredByFund - avail),
    });
    cur = nextMonth(cur);
  }
  return months;
}

/**
 * Build contract, comfortable, fastest (and optional custom) repayment plans across `loans`.
 * Extra principal is allocated to the highest-rate active loan first.
 */
export function buildLoanPlans(input: {
  loans: LoanWithState[];
  today: string;
  available: number;
  comfortablePct: number;
  custom: number | null;
  payExtra: 'interest_dates' | 'monthly';
  fundAvailable?: number;
}): LoanPlanView[] {
  const { today, payExtra } = input;
  const active = input.loans.filter(
    (l) => !l.state.paidOff && l.state.principalLeft > 0 && today < l.terms.endDate,
  );
  if (active.length === 0) return [];

  const baseByLoan = active.map((l) => buildSchedule(l.terms, l.state, today));
  const combinedBase = mergeSchedules(baseByLoan);
  const baseTotalInterest = combinedBase.reduce((sum, r) => sum + r.interest, 0);
  const baseCmp = compareSchedules(combinedBase, combinedBase);
  const baseFinalLump = combinedFinalLump(active, baseByLoan);

  const todayMonth = today.slice(0, 7);
  const [, , todayDay] = parts(today);
  const hasDueInTodayMonth = baseByLoan.some(
    (rows) => rows.length > 0 && rows[0]!.date.slice(0, 7) === todayMonth,
  );
  const firstMonth = hasDueInTodayMonth ? todayMonth : nextMonth(todayMonth);
  const maxEndMonth = active.reduce(
    (max, l) => (l.terms.endDate.slice(0, 7) > max ? l.terms.endDate.slice(0, 7) : max),
    firstMonth,
  );

  const avail = Math.max(0, Math.round(input.available));
  const initialFund = Math.max(0, Math.round(input.fundAvailable ?? 0));
  const comfortableTarget = Math.min(
    avail,
    Math.max(0, Math.round((avail * input.comfortablePct) / 100)),
  );

  const planSpecs: { key: LoanPlanKey; targetExtra: number }[] = [
    { key: 'contract', targetExtra: 0 },
    { key: 'comfortable', targetExtra: comfortableTarget },
    { key: 'fastest', targetExtra: avail },
  ];
  if (input.custom !== null) {
    planSpecs.push({
      key: 'custom',
      targetExtra: Math.min(avail, Math.max(0, Math.round(input.custom))),
    });
  }

  return planSpecs.map(({ key, targetExtra }) => {
    if (key === 'contract' || targetExtra === 0) {
      return {
        key,
        monthlyExtra: 0,
        endDate: baseCmp.endDate,
        totalInterest: baseTotalInterest,
        interestSaved: 0,
        monthsSooner: 0,
        finalLump: baseFinalLump,
        months: contractMonths(combinedBase, firstMonth, avail, initialFund),
      };
    }

    const sims = active.map((l) => createLoanSim(l, today));
    const months: LoanPlanMonth[] = [];
    let pool = 0;
    let fundLeft = initialFund;
    let curMonth = firstMonth;

    for (;;) {
      const anyRemaining = sims.some((s) => effectiveBalance(s) > 0 && s.dateIdx < s.dates.length);
      if (!anyRemaining && months.length >= 12) break;
      if (curMonth > maxEndMonth && months.length >= 12) break;

      // 1. Required payments and remaining principal after scheduled payments for this month.
      const peeks = sims.map((s) => peekMonth(s, curMonth));
      let monthRequired = 0;
      let totalBalAfterSched = 0;
      for (const peek of peeks) {
        monthRequired += peek.required;
        totalBalAfterSched += peek.balAfterMonth;
      }

      const coveredByFund = Math.min(fundLeft, monthRequired);
      fundLeft -= coveredByFund;
      const uncoveredRequired = monthRequired - coveredByFund;

      const short = Math.max(0, uncoveredRequired - avail);
      const headroom =
        uncoveredRequired > avail ? 0 : Math.min(targetExtra, avail - uncoveredRequired);
      const monthExtra = Math.min(headroom, Math.max(0, totalBalAfterSched - pool));

      // 2. Allocate extra principal (monthly immediately, or accumulate for interest_dates).
      const touched = new Set<LoanSim>();
      if (payExtra === 'monthly' && monthExtra > 0) {
        let rem = monthExtra;
        const rateDate = monthEndDate(curMonth);
        const ranked = sims
          .map((s, idx) => ({ s, idx }))
          .filter(({ s }) => effectiveBalance(s) > 0)
          .sort((a, b) => {
            const ra = rateOn(a.s.loan.terms.rates, rateDate);
            const rb = rateOn(b.s.loan.terms.rates, rateDate);
            return rb !== ra ? rb - ra : a.idx - b.idx;
          });
        for (const { s } of ranked) {
          if (rem <= 0) break;
          const room = effectiveBalance(s);
          const give = Math.min(rem, room);
          if (give > 0) {
            const payDate = monthlyPayDate(s, curMonth, today, todayDay);
            const entry: ExtraPrincipal = { date: payDate, amount: give };
            s.extras.push(entry);
            s.pendingExtras.push(entry);
            touched.add(s);
            rem -= give;
          }
        }
      } else if (payExtra === 'interest_dates') {
        pool += monthExtra;
      }

      // 3. Process all interest dates in curMonth in chronological order (highest rate first on ties).
      // Any loan that receives no new extra in curMonth reuses its peeked state directly.
      const canFastForwardAll = touched.size === 0 && (payExtra !== 'interest_dates' || pool === 0);
      if (canFastForwardAll) {
        for (let i = 0; i < sims.length; i++) {
          sims[i] = peeks[i]!.nextState;
        }
      } else {
        const stepped = new Set<number>();
        for (;;) {
          let nextEv: { s: LoanSim; date: string; rate: number; idx: number } | null = null;
          for (let i = 0; i < sims.length; i++) {
            const s = sims[i]!;
            if (s.dateIdx >= s.dates.length) continue;
            const d = s.dates[s.dateIdx]!;
            if (d.slice(0, 7) !== curMonth) continue;
            const rate = rateOn(s.loan.terms.rates, d);
            if (
              nextEv === null ||
              d < nextEv.date ||
              (d === nextEv.date &&
                (rate > nextEv.rate || (rate === nextEv.rate && i < nextEv.idx)))
            ) {
              nextEv = { s, date: d, rate, idx: i };
            }
          }
          if (nextEv === null) break;

          const { s, date, idx } = nextEv;
          if (s.balance <= 0) {
            s.dateIdx++;
            continue;
          }

          if (payExtra === 'interest_dates' && pool > 0) {
            // Only apply accumulated extra to the highest-rate active loan.
            let topSim: LoanSim | null = null;
            let topRate = Number.NEGATIVE_INFINITY;
            for (const cand of sims) {
              if (effectiveBalance(cand) <= 0) continue;
              const r = rateOn(cand.loan.terms.rates, date);
              if (r > topRate) {
                topRate = r;
                topSim = cand;
              }
            }
            if (topSim === s) {
              const room = effectiveBalance(s);
              const give = Math.min(pool, room);
              if (give > 0) {
                const entry: ExtraPrincipal = { date, amount: give };
                s.extras.push(entry);
                s.pendingExtras.push(entry);
                touched.add(s);
                pool -= give;
              }
            }
          }

          if (!touched.has(s) && !stepped.has(idx)) {
            const nextDateInMonth =
              s.dateIdx + 1 < s.dates.length && s.dates[s.dateIdx + 1]!.slice(0, 7) === curMonth;
            if (!nextDateInMonth) {
              sims[idx] = peeks[idx]!.nextState;
              stepped.add(idx);
              continue;
            }
          }

          stepLoanRow(s);
          stepped.add(idx);
        }
      }

      if (months.length < 12) {
        months.push({
          month: curMonth,
          extra: monthExtra,
          required: monthRequired,
          coveredByFund,
          short,
        });
      }

      curMonth = nextMonth(curMonth);
    }

    const planSchedules = sims.map((s, idx) =>
      s.extras.length === 0
        ? baseByLoan[idx]!
        : buildSchedule(s.loan.terms, s.loan.state, today, { extra: s.extras }),
    );
    const combinedPlan = mergeSchedules(planSchedules);
    const cmp = compareSchedules(combinedBase, combinedPlan);
    const totalInterest = combinedPlan.reduce((sum, r) => sum + r.interest, 0);

    return {
      key,
      monthlyExtra: targetExtra,
      endDate: cmp.endDate,
      totalInterest,
      interestSaved: cmp.interestSaved,
      monthsSooner: cmp.monthsSooner,
      finalLump: combinedFinalLump(active, planSchedules),
      months,
    };
  });
}
