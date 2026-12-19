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
  | { kind: 'monthly'; day: number; every?: number } // 1..31, clamps to month end; every 1..12 (default 1)
  | { kind: 'yearly'; mmdd: string; every?: number } // 'MM-DD'; every 1..5 (default 1)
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
  minPrincipalPerYear?: number;
}
export interface LoanPaymentPart {
  date: string;
  part: 'principal' | 'interest' | 'fee';
  amount: number;
}
export interface LoanDisbursement {
  date: string;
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
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

export function toDayNum(date: string): number {
  return Math.floor(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) /
      DAY_MS,
  );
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
  const [sy, sm] = parts(t.startDate);
  if (s.kind === 'monthly') {
    const step = Math.max(1, s.every ?? 1);
    const anchorBase =
      clampedDate(sy, sm, s.day) > t.startDate ? sy * 12 + (sm - 1) : sy * 12 + sm;
    const fromMonths = fy * 12 + (fm - 1);
    const startK = fromMonths > anchorBase ? Math.floor((fromMonths - anchorBase) / step) : 0;
    for (let k = startK; ; k++) {
      const totalMonths = anchorBase + k * step;
      const y = Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      const d = clampedDate(y, m, s.day);
      if (d > to) break;
      if (d > from) out.push(d);
    }
    return out;
  }
  const [mm = 1, dd = 1] = s.mmdd.split('-').map(Number);
  const step = Math.max(1, s.every ?? 1);
  const anchorY = clampedDate(sy, mm, dd) > t.startDate ? sy : sy + 1;
  const startK = fy > anchorY ? Math.floor((fy - anchorY) / step) : 0;
  for (let k = startK; ; k++) {
    const y = anchorY + k * step;
    const d = clampedDate(y, mm, dd);
    if (d > to) break;
    if (d > from) out.push(d);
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

  const fromDay = toDayNum(from);
  const toDay = toDayNum(to);
  const firstDay = t.dayCount === 'skip_last' ? fromDay : fromDay + 1;
  const endDay = t.dayCount === 'skip_last' ? toDay : toDay + 1;
  if (endDay <= firstDay) return 0;

  const rateCount = t.rates.length;
  if (rateCount === 0) {
    throw new Error(`No loan rate on ${fromMs(firstDay * DAY_MS)}`);
  }

  // Fast path: single rate and at most one balance change on or before firstDay.
  if (rateCount === 1 && balanceChanges.length <= 1) {
    const r0 = t.rates[0]!;
    if (toDayNum(r0.fromDate) > firstDay) {
      throw new Error(`No loan rate on ${fromMs(firstDay * DAY_MS)}`);
    }
    const rate = r0.partAMicro + r0.partBMicro;
    if (balanceChanges.length === 0) {
      return Math.round((t.principal * rate * (endDay - firstDay)) / 365e6);
    }
    const c0 = balanceChanges[0]!;
    const cDay = toDayNum(c0.date);
    if (cDay <= firstDay) {
      return Math.round((c0.principalLeft * rate * (endDay - firstDay)) / 365e6);
    }
    if (cDay >= endDay) {
      return Math.round((t.principal * rate * (endDay - firstDay)) / 365e6);
    }
    const sum =
      t.principal * rate * (cDay - firstDay) + c0.principalLeft * rate * (endDay - cDay);
    return Math.round(sum / 365e6);
  }

  const changes =
    balanceChanges.length <= 1
      ? balanceChanges.map((c) => ({ day: toDayNum(c.date), principalLeft: c.principalLeft }))
      : balanceChanges
          .map((c) => ({ day: toDayNum(c.date), principalLeft: c.principalLeft }))
          .sort((a, b) => a.day - b.day);

  const rates =
    rateCount === 1
      ? [{ day: toDayNum(t.rates[0]!.fromDate), rate: t.rates[0]!.partAMicro + t.rates[0]!.partBMicro }]
      : t.rates
          .map((r) => ({ day: toDayNum(r.fromDate), rate: r.partAMicro + r.partBMicro }))
          .sort((a, b) => a.day - b.day);

  let ci = 0;
  let balance = t.principal;
  while (ci < changes.length && changes[ci]!.day <= firstDay) {
    balance = changes[ci]!.principalLeft;
    ci++;
  }

  let ri = 0;
  let rate = -1;
  while (ri < rates.length && rates[ri]!.day <= firstDay) {
    rate = rates[ri]!.rate;
    ri++;
  }
  if (rate < 0) {
    throw new Error(`No loan rate on ${fromMs(firstDay * DAY_MS)}`);
  }

  let curDay = firstDay;
  let sum = 0;
  while (curDay < endDay) {
    let nextDay = endDay;
    if (ci < changes.length && changes[ci]!.day < nextDay) nextDay = changes[ci]!.day;
    if (ri < rates.length && rates[ri]!.day < nextDay) nextDay = rates[ri]!.day;

    sum += balance * rate * (nextDay - curDay);
    curDay = nextDay;

    while (ci < changes.length && changes[ci]!.day <= curDay) {
      balance = changes[ci]!.principalLeft;
      ci++;
    }
    while (ri < rates.length && rates[ri]!.day <= curDay) {
      rate = rates[ri]!.rate;
      ri++;
    }
  }

  return Math.round(sum / 365e6);
}

// ---- loan state ----

type BalanceChange = { date: string; principalLeft: number };

/**
 * Principal timeline up to `today`: disbursements add, principal payments subtract, bank
 * figures set the balance (a figure overrides events on or before its date). Same-day order:
 * disbursement, then payment, then figure. Also returns the app's own balance at the latest
 * figure's date, just before that figure is applied.
 */
function principalTimeline(
  t: ContractLoanTerms,
  payments: LoanPaymentPart[],
  figures: LoanBankFigure[],
  today: string,
  disbursements: LoanDisbursement[] = [],
): { changes: BalanceChange[]; balance: number; appAtLatestFigure: number | null } {
  type Ev =
    | { date: string; order: number; kind: 'disb'; amount: number }
    | { date: string; order: number; kind: 'pay'; amount: number }
    | { date: string; order: number; kind: 'fig'; value: number };
  const events: Ev[] = [];
  for (const d of disbursements) {
    if (d.amount > 0 && d.date <= today) {
      events.push({ date: d.date, order: 0, kind: 'disb', amount: d.amount });
    }
  }
  for (const p of payments) {
    if (p.part === 'principal' && p.date <= today) {
      events.push({ date: p.date, order: 1, kind: 'pay', amount: p.amount });
    }
  }
  const figs = figures.filter((f) => f.date <= today);
  for (const f of figs) events.push({ date: f.date, order: 2, kind: 'fig', value: f.principalLeft });
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));

  const latestFigDate = figs.reduce<string | null>((m, f) => (m === null || f.date > m ? f.date : m), null);
  let balance = t.principal;
  let appAtLatestFigure: number | null = null;
  const changes: BalanceChange[] = [];
  for (const e of events) {
    if (e.kind === 'disb') {
      balance += e.amount;
    } else if (e.kind === 'pay') {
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
  disbursements: LoanDisbursement[] = [],
): LoanState {
  const { changes, balance, appAtLatestFigure } = principalTimeline(
    t,
    payments,
    figures,
    today,
    disbursements,
  );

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

  // Overdue: interest dates already passed (before today) with no interest payment during
  // or after that period (`> prev`). Only dates after the latest bank figure count; a figure
  // confirms the state then.
  const interestPaidDates = payments.filter((p) => p.part === 'interest' && p.date <= today).map((p) => p.date);
  const lastInterestPaid = interestPaidDates.reduce<string | null>((m, d) => (m === null || d > m ? d : m), null);
  let interestOverdue = 0;
  let prev = t.startDate;
  for (const d of past) {
    const after = latestFig === null || d > latestFig.date;
    if (d < today && after && (lastInterestPaid === null || lastInterestPaid <= prev)) {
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
