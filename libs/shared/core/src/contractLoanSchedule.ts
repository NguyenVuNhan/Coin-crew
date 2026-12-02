/**
 * Contract (bank) loans — future schedule, prepayment fee, and schedule comparison.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §5.3, §5.5, §5.6.
 */

import {
  interestDates,
  parts,
  periodInterest,
  rateOn,
  toDayNum,
  type ContractLoanTerms,
  type LoanFeeTier,
  type LoanState,
} from './contractLoan';

export interface ScheduleRow {
  date: string;
  payment: number;
  principal: number;
  interest: number;
  balanceAfter: number;
}

export interface ExtraPrincipal {
  date: string;
  amount: number;
}

export interface LoanEndLump {
  date: string;
  amount: number;
}

export function diffDays(from: string, to: string): number {
  return Math.max(0, toDayNum(to) - toDayNum(from));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 1-based loan month for `date` relative to `startDate`. */
function loanMonthOn(startDate: string, date: string): number {
  if (date <= startDate) return 1;
  const [sy, sm, sd] = parts(startDate);
  const [dy, dm, dd] = parts(date);
  let months = (dy - sy) * 12 + (dm - sm);
  if (dd < Math.min(sd, daysInMonth(dy, dm))) months -= 1;
  return Math.max(1, months + 1);
}

/**
 * Find the constant integer annuity payment `P` over `periodDays` at `rateMicro`
 * that brings `balance` as close to 0 as possible on the final period.
 */
export function solveAnnuityPayment(
  balance: number,
  periodDays: number[],
  rateMicro: number,
  firstPeriodInterest: number,
): number {
  const count = periodDays.length;
  if (count <= 0 || balance <= 0) return 0;
  if (count === 1) return balance + firstPeriodInterest;

  const finalDelta = (payment: number): number => {
    let bal = balance;
    for (let j = 0; j < count - 1; j++) {
      const interest = j === 0 ? firstPeriodInterest : Math.round((bal * rateMicro * periodDays[j]!) / 365e6);
      const principal = payment - interest;
      bal -= principal;
      if (bal <= 0) return Number.NEGATIVE_INFINITY;
    }
    const lastInterest = Math.round((bal * rateMicro * periodDays[count - 1]!) / 365e6);
    return bal + lastInterest - payment;
  };

  let maxDays = 0;
  let totalDays = 0;
  for (const d of periodDays) {
    if (d > maxDays) maxDays = d;
    totalDays += d;
  }

  // Find the smallest payment with finalDelta <= 0 (finalDelta is non-increasing in the
  // payment). Invariant: finalDelta(lo) > 0 (lo = -1 stands for "below the range"),
  // finalDelta(hi) <= 0 unless hi is the top of the full range. Start from a tight bracket
  // around the closed-form annuity estimate; fall back to the full range [0, hi].
  let lo = -1;
  let hi = balance + Math.ceil((balance * rateMicro * maxDays) / 365e6) + count;
  let dLo = Number.NaN;
  let dHi = Number.NaN;

  const avgR = (rateMicro * (totalDays / count)) / 365e6;
  const est =
    avgR > 0 ? Math.round((balance * avgR) / (1 - Math.pow(1 + avgR, -count))) : Math.ceil(balance / count);
  if (Number.isFinite(est)) {
    const pad = Math.max(2_000, Math.ceil(est * 0.02));
    const candLo = Math.max(0, est - pad);
    const candHi = Math.min(hi, est + pad);
    if (candLo < candHi) {
      const cLo = finalDelta(candLo);
      const cHi = finalDelta(candHi);
      if (cLo > 0 && cHi <= 0) {
        lo = candLo;
        hi = candHi;
        dLo = cLo;
        dHi = cHi;
      }
    }
  }

  while (lo + 1 < hi) {
    let mid = Math.floor((lo + hi) / 2);
    // Interpolate while both ends are known finite values (secant step), else bisect.
    if (hi - lo > 4 && Number.isFinite(dLo) && Number.isFinite(dHi) && dLo !== dHi) {
      const interp = lo + Math.round(((hi - lo) * dLo) / (dLo - dHi));
      mid = Math.min(hi - 1, Math.max(lo + 1, interp));
    }
    const dMid = finalDelta(mid);
    if (dMid > 0) {
      lo = mid;
      dLo = dMid;
    } else {
      hi = mid;
      dHi = dMid;
    }
  }

  if (hi > 0) {
    const dAtHi = Number.isNaN(dHi) ? finalDelta(hi) : dHi;
    const dBelow = lo === hi - 1 && !Number.isNaN(dLo) ? dLo : finalDelta(hi - 1);
    if (!Number.isFinite(dAtHi) || Math.abs(dBelow) < Math.abs(dAtHi)) return hi - 1;
  }
  return hi;
}

/**
 * Future repayment schedule from `today` to `t.endDate`, one row per interest date.
 * `rateBumpMicro` is added to every future rate; `extra` principal payments are applied
 * on their dates before that row's interest is cut.
 */
export function buildSchedule(
  t: ContractLoanTerms,
  state: LoanState,
  today: string,
  opts?: { rateBumpMicro?: number; extra?: ExtraPrincipal[] },
): ScheduleRow[] {
  if (state.paidOff || state.principalLeft <= 0 || today >= t.endDate) return [];

  const dates = interestDates(t, today, t.endDate);
  if (dates.at(-1) !== t.endDate && t.endDate > today) dates.push(t.endDate);
  if (dates.length === 0) return [];

  const rateBumpMicro = opts?.rateBumpMicro ?? 0;
  const tEff: ContractLoanTerms =
    rateBumpMicro !== 0
      ? {
          ...t,
          rates: t.rates.map((r) => ({ ...r, partBMicro: r.partBMicro + rateBumpMicro })),
        }
      : t;

  const extras = (opts?.extra ?? [])
    .filter((e) => e.amount > 0 && e.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let extraIdx = 0;

  const isInGrace = (idx: number): boolean => {
    const isLast = idx === dates.length - 1;
    return !isLast && t.graceEnd !== null && dates[idx]! < t.graceEnd;
  };

  let totalNonGrace = 0;
  for (let i = 0; i < dates.length; i++) {
    if (!isInGrace(i)) totalNonGrace++;
  }
  const fixedEqualPrincipal =
    totalNonGrace > 0 ? Math.round(state.principalLeft / totalNonGrace) : state.principalLeft;

  const rows: ScheduleRow[] = [];
  let balance = state.principalLeft;
  let prevDate = state.lastInterestDate ?? t.startDate;
  const periodDaysAll: number[] = new Array(dates.length);
  {
    let p = prevDate;
    for (let j = 0; j < dates.length; j++) {
      const d = dates[j]!;
      periodDaysAll[j] = diffDays(p, d);
      p = d;
    }
  }
  let remainingNonGrace = totalNonGrace;
  let annuityPayment: number | null = null;
  let annuityRate: number | null = null;

  for (let i = 0; i < dates.length; i++) {
    if (balance <= 0) break;
    const date = dates[i]!;
    const isLast = i === dates.length - 1;
    const inGrace = isInGrace(i);

    const periodChanges: { date: string; principalLeft: number }[] = [
      { date: prevDate, principalLeft: balance },
    ];
    let extraApplied = 0;
    let runningBal = balance;
    while (extraIdx < extras.length && extras[extraIdx]!.date <= date) {
      const e = extras[extraIdx]!;
      extraIdx++;
      const applied = Math.min(runningBal, e.amount);
      if (applied > 0) {
        runningBal -= applied;
        extraApplied += applied;
        periodChanges.push({ date: e.date, principalLeft: runningBal });
      }
    }

    let interest: number;
    if (i === 0 && rateBumpMicro === 0 && state.nextInterestDate === date) {
      if (extraApplied === 0) {
        interest = state.nextInterestEstimate;
      } else {
        const baseRem = periodInterest(
          tEff,
          [{ date: today, principalLeft: balance }],
          today,
          date,
        );
        const newRem = periodInterest(
          tEff,
          [{ date: today, principalLeft: balance }, ...periodChanges.slice(1)],
          today,
          date,
        );
        interest = Math.max(0, state.nextInterestEstimate - (baseRem - newRem));
      }
    } else {
      interest = periodInterest(tEff, periodChanges, prevDate, date);
    }
    const balAfterExtra = runningBal;

    let schedPrincipal = 0;
    if (balAfterExtra > 0) {
      if (t.principalMode === 'free') {
        schedPrincipal = isLast ? balAfterExtra : 0;
      } else if (t.principalMode === 'equal') {
        if (!inGrace) {
          if (isLast || remainingNonGrace <= 1) {
            schedPrincipal = balAfterExtra;
          } else if (t.shortenOnPrepay) {
            schedPrincipal = Math.min(balAfterExtra, fixedEqualPrincipal);
          } else {
            schedPrincipal = Math.min(balAfterExtra, Math.round(balAfterExtra / remainingNonGrace));
          }
        }
      } else {
        // annuity
        if (!inGrace) {
          const curRate = rateOn(tEff.rates, date);
          const needsSolve =
            annuityPayment === null ||
            annuityRate !== curRate ||
            (extraApplied > 0 && !t.shortenOnPrepay);
          if (needsSolve) {
            const remDays: number[] = [];
            for (let j = i; j < dates.length; j++) {
              if (!isInGrace(j)) remDays.push(periodDaysAll[j]!);
            }
            annuityPayment = solveAnnuityPayment(balAfterExtra, remDays, curRate, interest);
            annuityRate = curRate;
          }
          if (isLast) {
            schedPrincipal = balAfterExtra;
          } else {
            schedPrincipal = Math.min(balAfterExtra, Math.max(0, annuityPayment! - interest));
          }
        }
      }
    }

    if (!inGrace) remainingNonGrace--;

    const principal = extraApplied + schedPrincipal;
    const balanceAfter = balAfterExtra - schedPrincipal;
    const payment = principal + interest;

    rows.push({
      date,
      payment,
      principal,
      interest,
      balanceAfter,
    });

    balance = balanceAfter;
    prevDate = date;
  }

  return rows;
}

/**
 * Early-repayment fee for `amount` paid on `date`, given `prepaidThisLoanYear` already
 * prepaid in the same loan year. Uses fee tiers (by 1-based loan month), yearly
 * fee-free allowance, and minimum prepayment threshold.
 */
export function prepayFee(
  t: ContractLoanTerms,
  amount: number,
  date: string,
  prepaidThisLoanYear: number,
): { fee: number; belowMin: boolean } {
  const belowMin = t.minPrepay > 0 && amount < t.minPrepay;
  if (amount <= 0) return { fee: 0, belowMin };

  const month = loanMonthOn(t.startDate, date);
  let tier: LoanFeeTier | null = null;
  for (const f of t.fees) {
    if (f.fromMonth <= month && (tier === null || f.fromMonth >= tier.fromMonth)) tier = f;
  }
  const feeBps = tier?.feeBps ?? 0;

  const freeLeft = Math.max(0, t.feeFreePerYear - prepaidThisLoanYear);
  const chargeable = Math.max(0, amount - freeLeft);
  const fee = Math.round((chargeable * feeBps) / 10_000);
  return { fee, belowMin };
}

/** Compare `other` schedule against `base`: interest saved, months sooner, and `other`'s end date. */
export function compareSchedules(
  base: ScheduleRow[],
  other: ScheduleRow[],
): { interestSaved: number; monthsSooner: number; endDate: string } {
  const baseInterest = base.reduce((sum, r) => sum + r.interest, 0);
  const otherInterest = other.reduce((sum, r) => sum + r.interest, 0);
  const interestSaved = baseInterest - otherInterest;

  const baseEnd = base.at(-1)?.date ?? '';
  const endDate = other.at(-1)?.date ?? '';
  let monthsSooner = 0;
  if (baseEnd && endDate) {
    const [by, bm, bd] = parts(baseEnd);
    const [oy, om, od] = parts(endDate);
    monthsSooner = (by - oy) * 12 + (bm - om) + Math.round((bd - od) / 30) || 0;
  }

  return { interestSaved, monthsSooner, endDate };
}

/**
 * Principal lump still owed on `t.endDate` under `schedule`, or `null` if the loan is paid
 * off smoothly (or early) without a balloon on the end date.
 */
export function scheduleEndLump(
  t: ContractLoanTerms,
  schedule: ScheduleRow[],
): LoanEndLump | null {
  if (schedule.length === 0) return null;
  const last = schedule[schedule.length - 1]!;
  if (last.principal <= 0 || last.date !== t.endDate) return null;

  if (t.principalMode === 'free') {
    if (schedule.length === 1) {
      return { date: last.date, amount: last.principal };
    }
    const prevPrincipal = schedule[schedule.length - 2]!.principal;
    if (prevPrincipal === 0 || last.principal > prevPrincipal) {
      return { date: last.date, amount: last.principal };
    }
    return null;
  }

  if (schedule.length === 1) return null;
  const prevPrincipal = schedule[schedule.length - 2]!.principal;
  if (prevPrincipal === 0 || last.principal > Math.round(prevPrincipal * 1.5)) {
    return { date: last.date, amount: last.principal };
  }
  return null;
}
