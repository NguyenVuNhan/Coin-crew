/**
 * Contract (bank) loans — rates, interest dates, period interest and loan state.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §4–§5.
 *
 * Interest follows Circular 14/2017/TT-NHNN: it accrues daily on the end-of-day
 * outstanding principal at that day's rate, year = 365 days. A period's interest is
 * the exact sum, rounded once to whole ₫ (half up). Amounts are integer VND; rates are
 * stored in millionths (95_000 = 9,5%).
 */

export type LoanInterestSchedule =
  | { kind: 'weekly'; weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 }
  | { kind: 'monthly'; day: number } // 1..31, clamps to month end
  | { kind: 'yearly'; mmdd: string } // 'MM-DD'
  | { kind: 'dates'; dates: string[] }; // 'YYYY-MM-DD', sorted
export type LoanPrincipalMode = 'free' | 'equal' | 'annuity';
export interface LoanRateEntry {
  fromDate: string;
  partAMicro: number;
  partBMicro: number;
}
export interface LoanFeeTier {
  fromMonth: number;
  feeBps: number;
} // loan month 1-based
export interface ContractLoanTerms {
  principal: number;
  startDate: string;
  endDate: string;
  interest: LoanInterestSchedule;
  principalMode: LoanPrincipalMode;
  graceEnd: string | null;
  shortenOnPrepay: boolean;
  dayCount: 'skip_first' | 'skip_last';
  rates: LoanRateEntry[];
  fees: LoanFeeTier[];
  feeFreePerYear: number;
  minPrepay: number;
}
export interface LoanPaymentPart {
  date: string;
  part: 'principal' | 'interest' | 'fee';
  amount: number;
}
export interface LoanBankFigure {
  date: string;
  principalLeft: number;
  interestDue: number | null;
}
export interface LoanState {
  principalLeft: number;
  interestAccrued: number;
  interestOverdue: number;
  lastInterestDate: string | null;
  nextInterestDate: string | null;
  nextInterestEstimate: number;
  figureDiff: { date: string; app: number; bank: number } | null; // principal at the latest figure's date
  paidOff: boolean;
}

// ---- dates (UTC calendar days, 'YYYY-MM-DD') ----

const DAY_MS = 86_400_000;

export function parts(date: string): [number, number, number] {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return [y, m, d];
}

function toMs(date: string): number {
  const [y, m, d] = parts(date);
  return Date.UTC(y, m - 1, d);
}

function fromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  return fromMs(toMs(ymd) + days * DAY_MS);
}

export function ymd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampedDate(year: number, month: number, day: number): string {
  return ymd(year, month, Math.min(day, daysInMonth(year, month)));
}

// ---- rates ----

/** Rate in millionths on `day`: A + B from the latest entry on or before it. Throws if none. */
export function rateOn(rates: LoanRateEntry[], day: string): number {
  let best: LoanRateEntry | null = null;
  for (const r of rates) {
    if (r.fromDate <= day && (best === null || r.fromDate >= best.fromDate)) best = r;
  }
  if (best === null) throw new Error(`No loan rate on ${day}`);
  return best.partAMicro + best.partBMicro;
}

// ---- interest dates ----

/** Scheduled interest dates in `(from, to]`, ascending. */
export function interestDates(t: ContractLoanTerms, from: string, to: string): string[] {
  if (to <= from) return [];
  const out: string[] = [];
  const s = t.interest;
  if (s.kind === 'dates') {
    for (const d of [...s.dates].sort()) if (d > from && d <= to) out.push(d);
    return out;
  }
  if (s.kind === 'weekly') {
    const fromDow = new Date(toMs(from)).getUTCDay();
    let d = addDays(from, ((s.weekday - fromDow + 7) % 7) || 7);
    while (d <= to) {
      out.push(d);
      d = addDays(d, 7);
    }
    return out;
  }
  const [fy, fm] = parts(from);
  const [ty] = parts(to);
  if (s.kind === 'monthly') {
    let y = fy;
    let m = fm;
    for (;;) {
      const d = clampedDate(y, m, s.day);
      if (d > to) break;
      if (d > from) out.push(d);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return out;
  }
  const [mm = 1, dd = 1] = s.mmdd.split('-').map(Number);
  for (let y = fy; y <= ty; y++) {
    const d = clampedDate(y, mm, dd);
    if (d > from && d <= to) out.push(d);
  }
  return out;
}

// ---- period interest ----

/**
 * Interest for the period `(from, to]` (or `[from, to)` with `skip_last`), rounded once
 * to whole ₫. `balanceChanges[i].principalLeft` is the end-of-day balance from that date
 * on; before the first change the balance is `t.principal`.
 */
export function periodInterest(
  t: ContractLoanTerms,
  balanceChanges: { date: string; principalLeft: number }[],
  from: string,
  to: string,
): number {
  if (to <= from) return 0;
  const changes = [...balanceChanges].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const first = t.dayCount === 'skip_last' ? from : addDays(from, 1);
  const last = t.dayCount === 'skip_last' ? addDays(to, -1) : to;

  // Balance at the end of `first`; then walk the days, grouping equal (balance, rate) runs.
  let ci = 0;
  let balance = t.principal;
  let sum = 0;
  let runBalance = 0;
  let runRate = 0;
  let runDays = 0;
  for (let day = first; day <= last; day = addDays(day, 1)) {
    for (let c = changes[ci]; c !== undefined && c.date <= day; c = changes[ci]) {
      balance = c.principalLeft;
      ci++;
    }
    const rate = rateOn(t.rates, day);
    if (runDays > 0 && (balance !== runBalance || rate !== runRate)) {
      sum += runBalance * runRate * runDays;
      runDays = 0;
    }
    runBalance = balance;
    runRate = rate;
    runDays++;
  }
  if (runDays > 0) sum += runBalance * runRate * runDays;
  return Math.round(sum / 365e6);
}

// ---- loan state ----

type BalanceChange = { date: string; principalLeft: number };

/**
 * Principal timeline up to `today`: principal payments subtract, bank figures set the
 * balance (a figure overrides payments on or before its date). Also returns the app's
 * own balance at the latest figure's date, just before that figure is applied.
 */
function principalTimeline(
  t: ContractLoanTerms,
  payments: LoanPaymentPart[],
  figures: LoanBankFigure[],
  today: string,
): { changes: BalanceChange[]; balance: number; appAtLatestFigure: number | null } {
  type Ev = { date: string; order: number; kind: 'pay'; amount: number } | { date: string; order: number; kind: 'fig'; value: number };
  const events: Ev[] = [];
  for (const p of payments) {
    if (p.part === 'principal' && p.date <= today) events.push({ date: p.date, order: 0, kind: 'pay', amount: p.amount });
  }
  const figs = figures.filter((f) => f.date <= today);
  for (const f of figs) events.push({ date: f.date, order: 1, kind: 'fig', value: f.principalLeft });
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));

  const latestFigDate = figs.reduce<string | null>((m, f) => (m === null || f.date > m ? f.date : m), null);
  let balance = t.principal;
  let appAtLatestFigure: number | null = null;
  const changes: BalanceChange[] = [];
  for (const e of events) {
    if (e.kind === 'pay') {
      balance = Math.max(0, balance - e.amount);
    } else {
      if (e.date === latestFigDate && appAtLatestFigure === null) appAtLatestFigure = balance;
      balance = e.value;
    }
    changes.push({ date: e.date, principalLeft: balance });
  }
  return { changes, balance, appAtLatestFigure };
}

/** State of a loan at the end of `today` (spec §5.2, §5.4). */
export function loanState(
  t: ContractLoanTerms,
  payments: LoanPaymentPart[],
  figures: LoanBankFigure[],
  today: string,
): LoanState {
  const { changes, balance, appAtLatestFigure } = principalTimeline(t, payments, figures, today);

  const latestFig = figures
    .filter((f) => f.date <= today)
    .reduce<LoanBankFigure | null>((m, f) => (m === null || f.date > m.date ? f : m), null);
  const figureDiff =
    latestFig && appAtLatestFigure !== null && appAtLatestFigure !== latestFig.principalLeft
      ? { date: latestFig.date, app: appAtLatestFigure, bank: latestFig.principalLeft }
      : null;

  const past = interestDates(t, t.startDate, today < t.endDate ? today : t.endDate);
  if (today >= t.endDate && past.at(-1) !== t.endDate && t.endDate > t.startDate) past.push(t.endDate);
  const lastInterestDate = past.at(-1) ?? null;
  const periodStart = lastInterestDate ?? t.startDate;

  const interestAccrued = periodInterest(t, changes, periodStart, today);

  // Overdue: interest dates already passed (before today) with no interest payment on/after
  // them. Only dates after the latest bank figure count; a figure confirms the state then.
  const interestPaidDates = payments.filter((p) => p.part === 'interest' && p.date <= today).map((p) => p.date);
  const lastInterestPaid = interestPaidDates.reduce<string | null>((m, d) => (m === null || d > m ? d : m), null);
  let interestOverdue = 0;
  let prev = t.startDate;
  for (const d of past) {
    const after = latestFig === null || d > latestFig.date;
    if (d < today && after && (lastInterestPaid === null || lastInterestPaid < d)) {
      interestOverdue += periodInterest(t, changes, prev, d);
    }
    prev = d;
  }

  const paidOff = balance <= 0;
  let nextInterestDate: string | null = null;
  let nextInterestEstimate = 0;
  if (!paidOff && today < t.endDate) {
    nextInterestDate = interestDates(t, today, t.endDate)[0] ?? t.endDate;
    nextInterestEstimate =
      latestFig && latestFig.interestDue !== null && latestFig.date > periodStart
        ? latestFig.interestDue
        : periodInterest(t, changes, periodStart, nextInterestDate);
  }

  return {
    principalLeft: balance,
    interestAccrued,
    interestOverdue,
    lastInterestDate,
    nextInterestDate,
    nextInterestEstimate,
    figureDiff,
    paidOff,
  };
}
