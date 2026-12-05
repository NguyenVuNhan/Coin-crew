import { Hono } from 'hono';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanLines,
  personalContractLoanFees,
  personalContractLoanFigures,
  personalContractLoanPayments,
  personalContractLoanRates,
  personalContractLoans,
  personalLoanFundSettings,
  personalLoanPlanner,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  buildSchedule,
  coverTarget,
  isValidAmount,
  loanState,
  parts,
  rateOn,
  scheduleEndLump,
  vnDate,
  type ContractLoanBase,
  type ContractLoanFigureDeleteResponse,
  type ContractLoanFigureResponse,
  type ContractLoanFigureView,
  type ContractLoanPaymentView,
  type ContractLoanRateResponse,
  type ContractLoanRateView,
  type ContractLoanResponse,
  type ContractLoansResponse,
  type ContractLoanTerms,
  type ContractLoanUpcomingItem,
  type ContractLoanView,
  type LoanBankFigure,
  type LoanChange,
  type LoanFeeTier,
  type LoanInterestSchedule,
  type LoanPaidBy,
  type LoanPaymentPart,
  type LoanPrincipalMode,
  type LoanRateEntry,
  type LoanState,
  type LoanWithState,
} from '@cc/core';
import { loadCollectedForWallet } from './contractLoanPlanner';
import { loadCachedWalletsSummary } from './wallets';
import { name1to40, parseJson, requireDate } from './validate';

const PRINCIPAL_MODES = new Set<LoanPrincipalMode>(['free', 'equal', 'annuity']);
const DAY_COUNTS = new Set<'skip_first' | 'skip_last'>(['skip_first', 'skip_last']);
const PAID_BY_VALUES = new Set<LoanPaidBy>(['owner', 'other']);

const DEFAULT_COVER_MONTHS = 12;
const DEFAULT_STRESS_MICRO = 20_000;

type LoanRow = typeof personalContractLoans.$inferSelect;
type RateRow = typeof personalContractLoanRates.$inferSelect;
type FeeRow = typeof personalContractLoanFees.$inferSelect;
type PaymentRow = typeof personalContractLoanPayments.$inferSelect;
type FigureRow = typeof personalContractLoanFigures.$inferSelect;

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function parseNonNegInt(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return v;
}

function parseMmdd(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{2}-\d{2}$/.test(v)) {
    throw new ApiError('VALIDATION', 422, 'Invalid mmdd');
  }
  const [m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(2024, m! - 1, d!));
  if (Number.isNaN(dt.getTime()) || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new ApiError('VALIDATION', 422, 'Invalid mmdd');
  }
  return v;
}

function parseEvery(v: unknown, max: number): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > max) {
    throw new ApiError('VALIDATION', 422, 'Invalid interest interval');
  }
  return v;
}

function parseInterestSchedule(v: unknown): LoanInterestSchedule {
  if (!isPlainObject(v) || typeof v.kind !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid interest schedule');
  }
  if (v.kind === 'weekly') {
    if (
      typeof v.weekday !== 'number' ||
      !Number.isInteger(v.weekday) ||
      v.weekday < 0 ||
      v.weekday > 6
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid weekday');
    }
    return { kind: 'weekly', weekday: v.weekday as 0 | 1 | 2 | 3 | 4 | 5 | 6 };
  }
  if (v.kind === 'monthly') {
    if (typeof v.day !== 'number' || !Number.isInteger(v.day) || v.day < 1 || v.day > 31) {
      throw new ApiError('VALIDATION', 422, 'Invalid interest day');
    }
    const every = parseEvery(v.every, 12);
    return every === undefined
      ? { kind: 'monthly', day: v.day }
      : { kind: 'monthly', day: v.day, every };
  }
  if (v.kind === 'yearly') {
    const mmdd = parseMmdd(v.mmdd);
    const every = parseEvery(v.every, 5);
    return every === undefined ? { kind: 'yearly', mmdd } : { kind: 'yearly', mmdd, every };
  }
  if (v.kind === 'dates') {
    if (!Array.isArray(v.dates) || v.dates.length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid interest dates');
    }
    const parsed = Array.from(new Set(v.dates.map((d) => requireDate(d)))).sort();
    return { kind: 'dates', dates: parsed };
  }
  throw new ApiError('VALIDATION', 422, 'Invalid interest schedule');
}

function parseRateEntry(v: unknown): LoanRateEntry {
  if (!isPlainObject(v)) {
    throw new ApiError('VALIDATION', 422, 'Invalid rate');
  }
  const fromDate = requireDate(v.fromDate);
  const partAMicro = parseNonNegInt(v.partAMicro, 'partAMicro');
  const partBMicro = parseNonNegInt(v.partBMicro, 'partBMicro');
  return { fromDate, partAMicro, partBMicro };
}

function parseRates(v: unknown, startDate: string): LoanRateEntry[] {
  if (!Array.isArray(v) || v.length === 0) {
    throw new ApiError('VALIDATION', 422, 'Loan must have a first rate on the start date');
  }
  const seen = new Set<string>();
  const out: LoanRateEntry[] = [];
  for (const item of v) {
    const entry = parseRateEntry(item);
    if (entry.fromDate < startDate) {
      throw new ApiError('VALIDATION', 422, 'Rate fromDate cannot be before startDate');
    }
    if (seen.has(entry.fromDate)) {
      throw new ApiError('VALIDATION', 422, 'Duplicate rate fromDate');
    }
    seen.add(entry.fromDate);
    out.push(entry);
  }
  out.sort((a, b) => (a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : 0));
  if (!out.some((r) => r.fromDate === startDate)) {
    throw new ApiError('VALIDATION', 422, 'Loan must have a first rate on the start date');
  }
  return out;
}

function parseFees(v: unknown): LoanFeeTier[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    throw new ApiError('VALIDATION', 422, 'Invalid fees');
  }
  const seen = new Set<number>();
  const out: LoanFeeTier[] = [];
  for (const item of v) {
    if (!isPlainObject(item)) {
      throw new ApiError('VALIDATION', 422, 'Invalid fee tier');
    }
    if (
      typeof item.fromMonth !== 'number' ||
      !Number.isInteger(item.fromMonth) ||
      item.fromMonth < 1
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid fee fromMonth');
    }
    if (
      typeof item.feeBps !== 'number' ||
      !Number.isInteger(item.feeBps) ||
      item.feeBps < 0 ||
      item.feeBps > 10_000
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid feeBps');
    }
    if (seen.has(item.fromMonth)) {
      throw new ApiError('VALIDATION', 422, 'Duplicate fee fromMonth');
    }
    seen.add(item.fromMonth);
    out.push({ fromMonth: item.fromMonth, feeBps: item.feeBps });
  }
  out.sort((a, b) => a.fromMonth - b.fromMonth);
  return out;
}

interface ParsedLoanInput {
  name: string;
  lender: string;
  principal: number;
  startDate: string;
  endDate: string;
  interest: LoanInterestSchedule;
  principalMode: LoanPrincipalMode;
  graceEnd: string | null;
  shortenOnPrepay: boolean;
  dayCount: 'skip_first' | 'skip_last';
  feeFreePerYear: number;
  minPrepay: number;
  paidBy: LoanPaidBy;
  fundWalletId: string | null;
  rates: LoanRateEntry[] | undefined;
  fees: LoanFeeTier[] | undefined;
}

function parseLoanInput(body: unknown, opts: { requireRates: boolean }): ParsedLoanInput {
  if (!isPlainObject(body)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }

  const name = name1to40(body.name);

  let lender = '';
  if (body.lender !== undefined && body.lender !== null) {
    if (typeof body.lender !== 'string' || body.lender.trim().length > 80) {
      throw new ApiError('VALIDATION', 422, 'Invalid lender');
    }
    lender = body.lender.trim();
  }

  if (!isValidAmount(body.principal, 'VND', { allowZero: false, allowNegative: false })) {
    throw new ApiError('VALIDATION', 422, 'Invalid principal');
  }
  const principal = body.principal;

  const startDate = requireDate(body.startDate);
  const endDate = requireDate(body.endDate);
  if (endDate <= startDate) {
    throw new ApiError('VALIDATION', 422, 'endDate must be after startDate');
  }

  const interest = parseInterestSchedule(body.interest);

  let principalMode: LoanPrincipalMode = 'free';
  if (body.principalMode !== undefined) {
    if (
      typeof body.principalMode !== 'string' ||
      !PRINCIPAL_MODES.has(body.principalMode as LoanPrincipalMode)
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid principalMode');
    }
    principalMode = body.principalMode as LoanPrincipalMode;
  }

  let graceEnd: string | null = null;
  if (body.graceEnd !== undefined && body.graceEnd !== null) {
    graceEnd = requireDate(body.graceEnd);
    if (graceEnd < startDate || graceEnd > endDate) {
      throw new ApiError('VALIDATION', 422, 'graceEnd must be within [startDate, endDate]');
    }
  }

  let shortenOnPrepay = false;
  if (body.shortenOnPrepay !== undefined) {
    if (typeof body.shortenOnPrepay !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'Invalid shortenOnPrepay');
    }
    shortenOnPrepay = body.shortenOnPrepay;
  }

  let dayCount: 'skip_first' | 'skip_last' = 'skip_first';
  if (body.dayCount !== undefined) {
    if (
      typeof body.dayCount !== 'string' ||
      !DAY_COUNTS.has(body.dayCount as 'skip_first' | 'skip_last')
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid dayCount');
    }
    dayCount = body.dayCount as 'skip_first' | 'skip_last';
  }

  const feeFreePerYear =
    body.feeFreePerYear === undefined ? 0 : parseNonNegInt(body.feeFreePerYear, 'feeFreePerYear');
  const minPrepay =
    body.minPrepay === undefined ? 0 : parseNonNegInt(body.minPrepay, 'minPrepay');

  let paidBy: LoanPaidBy = 'owner';
  if (body.paidBy !== undefined) {
    if (typeof body.paidBy !== 'string' || !PAID_BY_VALUES.has(body.paidBy as LoanPaidBy)) {
      throw new ApiError('VALIDATION', 422, 'Invalid paidBy');
    }
    paidBy = body.paidBy as LoanPaidBy;
  }

  let fundWalletId: string | null = null;
  if (body.fundWalletId !== undefined && body.fundWalletId !== null) {
    if (typeof body.fundWalletId !== 'string' || body.fundWalletId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid fundWalletId');
    }
    fundWalletId = body.fundWalletId.trim();
  }

  let rates: LoanRateEntry[] | undefined;
  if (opts.requireRates || body.rates !== undefined) {
    rates = parseRates(body.rates, startDate);
  }

  let fees: LoanFeeTier[] | undefined;
  if (body.fees !== undefined) {
    fees = parseFees(body.fees);
  }

  return {
    name,
    lender,
    principal,
    startDate,
    endDate,
    interest,
    principalMode,
    graceEnd,
    shortenOnPrepay,
    dayCount,
    feeFreePerYear,
    minPrepay,
    paidBy,
    fundWalletId,
    rates,
    fees,
  };
}

function toTerms(loan: LoanRow, rates: RateRow[], fees: FeeRow[]): ContractLoanTerms {
  return {
    principal: loan.principal,
    startDate: loan.startDate,
    endDate: loan.endDate,
    interest: JSON.parse(loan.interestJson) as LoanInterestSchedule,
    principalMode: loan.principalMode,
    graceEnd: loan.graceEnd,
    shortenOnPrepay: Boolean(loan.shortenOnPrepay),
    dayCount: loan.dayCount,
    rates: rates.map((r) => ({
      fromDate: r.fromDate,
      partAMicro: r.partAMicro,
      partBMicro: r.partBMicro,
    })),
    fees: fees.map((f) => ({
      fromMonth: f.fromMonth,
      feeBps: f.feeBps,
    })),
    feeFreePerYear: loan.feeFreePerYear,
    minPrepay: loan.minPrepay,
  };
}

function toPaymentParts(payments: PaymentRow[]): LoanPaymentPart[] {
  return payments.map((p) => ({
    date: p.date,
    part: p.part,
    amount: p.amount,
  }));
}

function toBankFigures(figures: FigureRow[]): LoanBankFigure[] {
  return figures.map((f) => ({
    date: f.date,
    principalLeft: f.principalLeft,
    interestDue: f.interestDue,
  }));
}

export function toLoanBase(
  loan: LoanRow,
  rates: RateRow[],
  fees: FeeRow[],
  payments: PaymentRow[],
  figures: FigureRow[],
  today: string,
): { base: ContractLoanBase; terms: ContractLoanTerms; state: LoanState } {
  const sortedRates = [...rates].sort((a, b) =>
    a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : 0,
  );
  const sortedFees = [...fees].sort((a, b) => a.fromMonth - b.fromMonth);
  const sortedFigures = [...figures].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );

  const terms = toTerms(loan, sortedRates, sortedFees);
  const state = loanState(terms, toPaymentParts(payments), toBankFigures(sortedFigures), today);

  const rateViews: ContractLoanRateView[] = sortedRates.map((r) => ({
    id: r.id,
    fromDate: r.fromDate,
    partAMicro: r.partAMicro,
    partBMicro: r.partBMicro,
  }));

  const figureViews: ContractLoanFigureView[] = sortedFigures.map((f) => ({
    id: f.id,
    date: f.date,
    principalLeft: f.principalLeft,
    interestDue: f.interestDue,
  }));

  const base: ContractLoanBase = {
    id: loan.id,
    name: loan.name,
    lender: loan.lender,
    principal: loan.principal,
    startDate: loan.startDate,
    endDate: loan.endDate,
    interest: terms.interest,
    principalMode: loan.principalMode,
    graceEnd: loan.graceEnd,
    shortenOnPrepay: Boolean(loan.shortenOnPrepay),
    dayCount: loan.dayCount,
    feeFreePerYear: loan.feeFreePerYear,
    minPrepay: loan.minPrepay,
    paidBy: loan.paidBy,
    fundWalletId: loan.fundWalletId,
    archivedAt: loan.archivedAt,
    rates: rateViews,
    fees: terms.fees,
    figures: figureViews,
    state,
    createdAt: loan.createdAt,
    updatedAt: loan.updatedAt,
  };

  return { base, terms, state };
}

export interface AdoptedExtraInfo {
  adoptedPlan: string | null;
  extraAmount: number | null;
  payExtra: 'interest_dates' | 'monthly';
}

function remainingMonthsUntil(today: string, targetDate: string): number {
  const [ty, tm, td] = parts(today);
  const [ny, nm, nd] = parts(targetDate);
  return Math.max(0, (ny - ty) * 12 + (nm - tm) + (nd > td ? 1 : 0));
}

function buildUpcoming(
  state: LoanState,
  adopted: AdoptedExtraInfo,
  isFirstExtraTarget: boolean,
  today: string,
  collectedSoFar: number,
): ContractLoanUpcomingItem[] {
  if (state.paidOff) return [];
  const items: ContractLoanUpcomingItem[] = [];
  if (state.nextInterestDate !== null) {
    items.push({
      kind: 'interest',
      date: state.nextInterestDate,
      amount: state.nextInterestEstimate,
    });
  }
  if (
    isFirstExtraTarget &&
    adopted.extraAmount !== null &&
    adopted.extraAmount > 0 &&
    state.nextInterestDate !== null
  ) {
    const rawExtra =
      adopted.payExtra === 'interest_dates'
        ? collectedSoFar +
          remainingMonthsUntil(today, state.nextInterestDate) * adopted.extraAmount
        : adopted.extraAmount;
    if (rawExtra > 0) {
      items.push({
        kind: 'extra_principal',
        date: state.nextInterestDate,
        amount: Math.min(rawExtra, state.principalLeft),
      });
    }
  }
  return items;
}

export async function loadAdoptedExtra(db: Db, userId: string): Promise<AdoptedExtraInfo> {
  const planner = await db
    .select({
      adoptedPlan: personalLoanPlanner.adoptedPlan,
      adoptedLineId: personalLoanPlanner.adoptedLineId,
      customMonthly: personalLoanPlanner.customMonthly,
      payExtra: personalLoanPlanner.payExtra,
    })
    .from(personalLoanPlanner)
    .where(eq(personalLoanPlanner.userId, userId))
    .get();

  const payExtra: 'interest_dates' | 'monthly' = planner?.payExtra ?? 'interest_dates';
  if (!planner?.adoptedPlan || planner.adoptedPlan === 'contract') {
    return { adoptedPlan: planner?.adoptedPlan ?? null, extraAmount: null, payExtra };
  }

  let extraAmount: number | null =
    planner.adoptedPlan === 'custom' ? planner.customMonthly : null;

  if (planner.adoptedLineId) {
    const line = await db
      .select({ amount: personalAllocPlanLines.amount })
      .from(personalAllocPlanLines)
      .where(
        and(
          eq(personalAllocPlanLines.id, planner.adoptedLineId),
          eq(personalAllocPlanLines.userId, userId),
        ),
      )
      .get();
    if (line?.amount !== null && line?.amount !== undefined) {
      extraAmount = line.amount;
    }
  }

  return { adoptedPlan: planner.adoptedPlan, extraAmount, payExtra };
}

/**
 * Determine whether `bundle.loan` receives extra principal first under the plan rule
 * (highest current rate among active owner-paid loans; tie -> earliest startDate).
 */
export async function receivesExtraFirst(
  db: Db,
  userId: string,
  bundle: LoadedLoanBundle,
  state: LoanState,
  today: string,
  adopted: AdoptedExtraInfo,
): Promise<boolean> {
  if (
    !adopted.adoptedPlan ||
    adopted.adoptedPlan === 'contract' ||
    !adopted.extraAmount ||
    adopted.extraAmount <= 0 ||
    bundle.loan.paidBy !== 'owner' ||
    bundle.loan.archivedAt !== null ||
    state.paidOff ||
    today >= bundle.loan.endDate
  ) {
    return false;
  }

  const ownerLoans = await db
    .select()
    .from(personalContractLoans)
    .where(
      and(eq(personalContractLoans.userId, userId), eq(personalContractLoans.paidBy, 'owner')),
    )
    .all();

  const peers = ownerLoans.filter(
    (l) => l.id !== bundle.loan.id && l.archivedAt === null && today < l.endDate,
  );
  if (peers.length === 0) return true;

  const peerIds = peers.map((l) => l.id);
  const [peerRates, peerPayments, peerFigures] = await Promise.all([
    db
      .select()
      .from(personalContractLoanRates)
      .where(
        and(
          eq(personalContractLoanRates.userId, userId),
          inArray(personalContractLoanRates.loanId, peerIds),
        ),
      )
      .all(),
    loadLoanPayments(db, userId, peerIds),
    db
      .select()
      .from(personalContractLoanFigures)
      .where(
        and(
          eq(personalContractLoanFigures.userId, userId),
          inArray(personalContractLoanFigures.loanId, peerIds),
        ),
      )
      .all(),
  ]);

  const ratesByLoan = groupBy(peerRates, (r) => r.loanId);
  const paymentsByLoan = groupBy(peerPayments, (p) => p.loanId);
  const figuresByLoan = groupBy(peerFigures, (f) => f.loanId);

  const curRate = rateOn(
    bundle.rates.map((r) => ({
      fromDate: r.fromDate,
      partAMicro: r.partAMicro,
      partBMicro: r.partBMicro,
    })),
    today,
  );

  for (const peer of peers) {
    const pRates = ratesByLoan.get(peer.id) ?? [];
    if (pRates.length === 0) continue;
    const { terms: pTerms, state: pState } = toLoanBase(
      peer,
      pRates,
      [],
      paymentsByLoan.get(peer.id) ?? [],
      figuresByLoan.get(peer.id) ?? [],
      today,
    );
    if (pState.paidOff) continue;
    const pRate = rateOn(pTerms.rates, today);
    if (
      pRate > curRate ||
      (pRate === curRate &&
        (peer.startDate < bundle.loan.startDate ||
          (peer.startDate === bundle.loan.startDate && peer.id < bundle.loan.id)))
    ) {
      return false;
    }
  }

  return true;
}

export interface LoadedLoanBundle {
  loan: LoanRow;
  rates: RateRow[];
  fees: FeeRow[];
  payments: PaymentRow[];
  figures: FigureRow[];
}

export async function loadLoanPayments(
  db: Db,
  userId: string,
  loanIds?: string[],
): Promise<PaymentRow[]> {
  if (loanIds !== undefined && loanIds.length === 0) return [];
  const cond =
    loanIds !== undefined
      ? loanIds.length === 1
        ? and(
            eq(personalContractLoanPayments.loanId, loanIds[0]!),
            eq(personalContractLoanPayments.userId, userId),
          )
        : and(
            eq(personalContractLoanPayments.userId, userId),
            inArray(personalContractLoanPayments.loanId, loanIds),
          )
      : eq(personalContractLoanPayments.userId, userId);

  const rows = await db
    .select({
      id: personalContractLoanPayments.id,
      loanId: personalContractLoanPayments.loanId,
      userId: personalContractLoanPayments.userId,
      date: personalContractLoanPayments.date,
      part: personalContractLoanPayments.part,
      amount: personalContractLoanPayments.amount,
      transactionId: personalContractLoanPayments.transactionId,
      source: personalContractLoanPayments.source,
      createdAt: personalContractLoanPayments.createdAt,
      txAmount: personalTransactions.amount,
      txDate: personalTransactions.date,
    })
    .from(personalContractLoanPayments)
    .leftJoin(
      personalTransactions,
      and(
        eq(personalTransactions.id, personalContractLoanPayments.transactionId),
        eq(personalTransactions.userId, personalContractLoanPayments.userId),
      ),
    )
    .where(cond)
    .all();

  const resolved: PaymentRow[] = rows.map((r) => ({
    id: r.id,
    loanId: r.loanId,
    userId: r.userId,
    date: r.transactionId && r.txDate !== null ? r.txDate : r.date,
    part: r.part,
    amount: r.transactionId && r.txAmount !== null ? r.txAmount : r.amount,
    transactionId: r.transactionId,
    source: r.source,
    createdAt: r.createdAt,
  }));

  resolved.sort((a, b) =>
    a.date !== b.date
      ? a.date > b.date
        ? -1
        : 1
      : a.createdAt > b.createdAt
        ? -1
        : a.createdAt < b.createdAt
          ? 1
          : 0,
  );

  return resolved;
}

export async function loadLoanBundle(
  db: Db,
  userId: string,
  loanId: string,
): Promise<LoadedLoanBundle | null> {
  const [loan, rates, fees, payments, figures] = await Promise.all([
    db
      .select()
      .from(personalContractLoans)
      .where(and(eq(personalContractLoans.id, loanId), eq(personalContractLoans.userId, userId)))
      .get(),
    db
      .select()
      .from(personalContractLoanRates)
      .where(
        and(
          eq(personalContractLoanRates.loanId, loanId),
          eq(personalContractLoanRates.userId, userId),
        ),
      )
      .orderBy(asc(personalContractLoanRates.fromDate))
      .all(),
    db
      .select()
      .from(personalContractLoanFees)
      .where(
        and(
          eq(personalContractLoanFees.loanId, loanId),
          eq(personalContractLoanFees.userId, userId),
        ),
      )
      .orderBy(asc(personalContractLoanFees.fromMonth))
      .all(),
    loadLoanPayments(db, userId, [loanId]),
    db
      .select()
      .from(personalContractLoanFigures)
      .where(
        and(
          eq(personalContractLoanFigures.loanId, loanId),
          eq(personalContractLoanFigures.userId, userId),
        ),
      )
      .orderBy(asc(personalContractLoanFigures.date))
      .all(),
  ]);

  if (!loan) return null;
  return { loan, rates, fees, payments, figures };
}

export function buildLoanView(
  bundle: LoadedLoanBundle,
  today: string,
  adopted: AdoptedExtraInfo,
  isFirstExtraTarget: boolean,
  collectedSoFar = 0,
): { view: ContractLoanView; terms: ContractLoanTerms; state: LoanState } {
  const { base, terms, state } = toLoanBase(
    bundle.loan,
    bundle.rates,
    bundle.fees,
    bundle.payments,
    bundle.figures,
    today,
  );
  const schedule = buildSchedule(terms, state, today);
  const endLump = scheduleEndLump(terms, schedule);
  const upcoming = buildUpcoming(state, adopted, isFirstExtraTarget, today, collectedSoFar);
  const payments: ContractLoanPaymentView[] = bundle.payments.map((p) => ({
    id: p.id,
    date: p.date,
    part: p.part,
    amount: p.amount,
    transactionId: p.transactionId,
    source: p.source,
    createdAt: p.createdAt,
  }));

  return {
    view: {
      ...base,
      upcoming,
      schedule,
      payments,
      endLump,
    },
    terms,
    state,
  };
}

export async function loadUpcomingCollected(
  db: Db,
  userId: string,
  bundle: LoadedLoanBundle,
  adopted: AdoptedExtraInfo,
  isFirstExtra: boolean,
  today: string,
): Promise<number> {
  if (
    !isFirstExtra ||
    adopted.payExtra !== 'interest_dates' ||
    !bundle.loan.fundWalletId
  ) {
    return 0;
  }
  return loadCollectedForWallet(db, userId, bundle.loan.fundWalletId, today);
}

interface FundCoverContext {
  coverMonths: number;
  stressMicro: number;
  fundBalance: number;
  otherLoans: LoanWithState[];
}

async function loadFundCoverContext(
  db: Db,
  userId: string,
  fundWalletId: string | null,
  excludeLoanId: string,
  today: string,
): Promise<FundCoverContext | null> {
  if (!fundWalletId) return null;

  const [fundSettings, peerLoans, summary] = await Promise.all([
    db
      .select({
        coverMonths: personalLoanFundSettings.coverMonths,
        stressMicro: personalLoanFundSettings.stressMicro,
      })
      .from(personalLoanFundSettings)
      .where(
        and(
          eq(personalLoanFundSettings.walletId, fundWalletId),
          eq(personalLoanFundSettings.userId, userId),
        ),
      )
      .get(),
    db
      .select()
      .from(personalContractLoans)
      .where(
        and(
          eq(personalContractLoans.userId, userId),
          eq(personalContractLoans.fundWalletId, fundWalletId),
          eq(personalContractLoans.paidBy, 'owner'),
        ),
      )
      .all(),
    loadCachedWalletsSummary(db, userId),
  ]);

  const coverMonths = fundSettings?.coverMonths ?? DEFAULT_COVER_MONTHS;
  const stressMicro = fundSettings?.stressMicro ?? DEFAULT_STRESS_MICRO;
  const fundBalance = summary.walletBalances.get(fundWalletId) ?? 0;

  const peers = peerLoans.filter((l) => l.id !== excludeLoanId && l.archivedAt === null);
  if (peers.length === 0) {
    return { coverMonths, stressMicro, fundBalance, otherLoans: [] };
  }

  const peerIds = peers.map((l) => l.id);
  const [rates, fees, payments, figures] = await Promise.all([
    db
      .select()
      .from(personalContractLoanRates)
      .where(
        and(
          eq(personalContractLoanRates.userId, userId),
          inArray(personalContractLoanRates.loanId, peerIds),
        ),
      )
      .all(),
    db
      .select()
      .from(personalContractLoanFees)
      .where(
        and(
          eq(personalContractLoanFees.userId, userId),
          inArray(personalContractLoanFees.loanId, peerIds),
        ),
      )
      .all(),
    loadLoanPayments(db, userId, peerIds),
    db
      .select()
      .from(personalContractLoanFigures)
      .where(
        and(
          eq(personalContractLoanFigures.userId, userId),
          inArray(personalContractLoanFigures.loanId, peerIds),
        ),
      )
      .all(),
  ]);

  const ratesByLoan = groupBy(rates, (r) => r.loanId);
  const feesByLoan = groupBy(fees, (f) => f.loanId);
  const paymentsByLoan = groupBy(payments, (p) => p.loanId);
  const figuresByLoan = groupBy(figures, (f) => f.loanId);

  const otherLoans: LoanWithState[] = peers.map((l) => {
    const { terms, state } = toLoanBase(
      l,
      ratesByLoan.get(l.id) ?? [],
      feesByLoan.get(l.id) ?? [],
      paymentsByLoan.get(l.id) ?? [],
      figuresByLoan.get(l.id) ?? [],
      today,
    );
    return { id: l.id, terms, state };
  });

  return { coverMonths, stressMicro, fundBalance, otherLoans };
}

function computeCoverShort(
  ctx: FundCoverContext | null,
  loan: LoanRow,
  terms: ContractLoanTerms,
  state: LoanState,
  today: string,
): number {
  if (!ctx || loan.paidBy !== 'owner' || loan.archivedAt !== null) return 0;
  const allLoans: LoanWithState[] = [...ctx.otherLoans, { id: loan.id, terms, state }];
  const target = coverTarget(allLoans, today, ctx.coverMonths, ctx.stressMicro);
  return Math.max(0, target - ctx.fundBalance);
}

/**
 * Shared load / before / mutate / after / LoanChange pipeline for rate and figure mutations.
 */
async function withChange<T>(
  db: Db,
  userId: string,
  loanId: string,
  today: string,
  mutate: (bundle: LoadedLoanBundle) => Promise<{ result: T; nextBundle: LoadedLoanBundle }>,
): Promise<{ result: T; loan: ContractLoanView; change: LoanChange }> {
  const [bundle, adopted] = await Promise.all([
    loadLoanBundle(db, userId, loanId),
    loadAdoptedExtra(db, userId),
  ]);
  if (!bundle) {
    throw new ApiError('NOT_FOUND', 404, 'Loan not found');
  }

  const fundCtx = await loadFundCoverContext(
    db,
    userId,
    bundle.loan.fundWalletId,
    loanId,
    today,
  );

  const before = buildLoanView(bundle, today, adopted, false);
  const beforeEndDate = before.view.schedule.at(-1)?.date ?? null;
  const beforeCoverShort = computeCoverShort(
    fundCtx,
    bundle.loan,
    before.terms,
    before.state,
    today,
  );

  const { result, nextBundle } = await mutate(bundle);

  const afterBase = toLoanBase(
    nextBundle.loan,
    nextBundle.rates,
    nextBundle.fees,
    nextBundle.payments,
    nextBundle.figures,
    today,
  );
  const isFirstExtra = await receivesExtraFirst(
    db,
    userId,
    nextBundle,
    afterBase.state,
    today,
    adopted,
  );
  const collectedSoFar = await loadUpcomingCollected(
    db,
    userId,
    nextBundle,
    adopted,
    isFirstExtra,
    today,
  );
  const after = buildLoanView(nextBundle, today, adopted, isFirstExtra, collectedSoFar);
  const afterEndDate = after.view.schedule.at(-1)?.date ?? null;
  const afterCoverShort = computeCoverShort(
    fundCtx,
    nextBundle.loan,
    after.terms,
    after.state,
    today,
  );

  const change: LoanChange = {
    nextInterest: [before.state.nextInterestEstimate, after.state.nextInterestEstimate],
    endDate: [beforeEndDate, afterEndDate],
    coverShort: [beforeCoverShort, afterCoverShort],
  };

  return { result, loan: after.view, change };
}

async function verifyFundWallet(db: Db, userId: string, fundWalletId: string | null): Promise<void> {
  if (!fundWalletId) return;
  const wallet = await db
    .select({ id: personalWallets.id })
    .from(personalWallets)
    .where(and(eq(personalWallets.id, fundWalletId), eq(personalWallets.userId, userId)))
    .get();
  if (!wallet) {
    throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  }
}

export function contractLoanRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // §13 cost: 5 queries (loans, rates, fees, payments, figures); reads tens-hundreds rows; writes 0.
  app.get('/me/personal/loans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const today = vnDate(new Date());

    const [loans, rates, fees, payments, figures] = await Promise.all([
      db
        .select()
        .from(personalContractLoans)
        .where(eq(personalContractLoans.userId, user.id))
        .orderBy(asc(personalContractLoans.createdAt))
        .all(),
      db
        .select()
        .from(personalContractLoanRates)
        .where(eq(personalContractLoanRates.userId, user.id))
        .all(),
      db
        .select()
        .from(personalContractLoanFees)
        .where(eq(personalContractLoanFees.userId, user.id))
        .all(),
      loadLoanPayments(db, user.id),
      db
        .select()
        .from(personalContractLoanFigures)
        .where(eq(personalContractLoanFigures.userId, user.id))
        .all(),
    ]);

    const ratesByLoan = groupBy(rates, (r) => r.loanId);
    const feesByLoan = groupBy(fees, (f) => f.loanId);
    const paymentsByLoan = groupBy(payments, (p) => p.loanId);
    const figuresByLoan = groupBy(figures, (f) => f.loanId);

    const views: ContractLoanBase[] = loans.map(
      (loan) =>
        toLoanBase(
          loan,
          ratesByLoan.get(loan.id) ?? [],
          feesByLoan.get(loan.id) ?? [],
          paymentsByLoan.get(loan.id) ?? [],
          figuresByLoan.get(loan.id) ?? [],
          today,
        ).base,
    );

    const resBody: ContractLoansResponse = { loans: views };
    return c.json(resBody, 200);
  });

  // §13 cost: 2-4 queries (+1 wallet check if fundWalletId, 1 batch insert, 1-2 planner/extra check); reads small; writes 1 + rates + fees.
  app.post('/me/personal/loans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const rawBody = await parseJson(c);
    const input = parseLoanInput(rawBody, { requireRates: true });

    const db = getDb(c.env);
    await verifyFundWallet(db, user.id, input.fundWalletId);

    const loanId = newId();
    const now = nowIso();
    const today = vnDate(new Date());

    const loanRow: LoanRow = {
      id: loanId,
      userId: user.id,
      name: input.name,
      lender: input.lender,
      principal: input.principal,
      startDate: input.startDate,
      endDate: input.endDate,
      interestJson: JSON.stringify(input.interest),
      principalMode: input.principalMode,
      graceEnd: input.graceEnd,
      shortenOnPrepay: input.shortenOnPrepay ? 1 : 0,
      dayCount: input.dayCount,
      feeFreePerYear: input.feeFreePerYear,
      minPrepay: input.minPrepay,
      paidBy: input.paidBy,
      fundWalletId: input.fundWalletId,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const rateRows: RateRow[] = input.rates!.map((r) => ({
      id: newId(),
      loanId,
      userId: user.id,
      fromDate: r.fromDate,
      partAMicro: r.partAMicro,
      partBMicro: r.partBMicro,
    }));

    const feeRows: FeeRow[] = (input.fees ?? []).map((f) => ({
      loanId,
      userId: user.id,
      fromMonth: f.fromMonth,
      feeBps: f.feeBps,
    }));

    const stmts: BatchItem<'sqlite'>[] = [
      db.insert(personalContractLoans).values(loanRow),
      ...rateRows.map((r) => db.insert(personalContractLoanRates).values(r)),
      ...feeRows.map((f) => db.insert(personalContractLoanFees).values(f)),
    ];
    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const bundle: LoadedLoanBundle = {
      loan: loanRow,
      rates: rateRows,
      fees: feeRows,
      payments: [],
      figures: [],
    };
    const adopted = await loadAdoptedExtra(db, user.id);
    const { state } = toLoanBase(loanRow, rateRows, feeRows, [], [], today);
    const isFirstExtra = await receivesExtraFirst(db, user.id, bundle, state, today, adopted);
    const collectedSoFar = await loadUpcomingCollected(
      db,
      user.id,
      bundle,
      adopted,
      isFirstExtra,
      today,
    );
    const { view } = buildLoanView(bundle, today, adopted, isFirstExtra, collectedSoFar);
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 201);
  });

  // §13 cost: 6-12 queries (5 bundle + planner + optional peer rank & collected when plan adopted); reads tens-hundreds; writes 0.
  app.get('/me/personal/loans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const db = getDb(c.env);
    const today = vnDate(new Date());

    const [bundle, adopted] = await Promise.all([
      loadLoanBundle(db, user.id, loanId),
      loadAdoptedExtra(db, user.id),
    ]);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const { state } = toLoanBase(
      bundle.loan,
      bundle.rates,
      bundle.fees,
      bundle.payments,
      bundle.figures,
      today,
    );
    const isFirstExtra = await receivesExtraFirst(db, user.id, bundle, state, today, adopted);
    const collectedSoFar = await loadUpcomingCollected(
      db,
      user.id,
      bundle,
      adopted,
      isFirstExtra,
      today,
    );
    const { view } = buildLoanView(bundle, today, adopted, isFirstExtra, collectedSoFar);
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 200);
  });

  // §13 cost: 7-12 queries (5 bundle + optional wallet check + 1 batch update + planner/extra check); reads small; writes 1 + replaced rates/fees.
  app.put('/me/personal/loans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);
    const input = parseLoanInput(rawBody, { requireRates: false });

    const db = getDb(c.env);
    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    await verifyFundWallet(db, user.id, input.fundWalletId);

    let moveFirstRateId: string | null = null;
    if (input.rates === undefined) {
      const firstRate = bundle.rates[0];
      if (
        input.startDate !== bundle.loan.startDate &&
        firstRate &&
        firstRate.fromDate === bundle.loan.startDate
      ) {
        const otherRates = bundle.rates.filter((r) => r.id !== firstRate.id);
        if (otherRates.some((r) => r.fromDate < input.startDate)) {
          throw new ApiError('VALIDATION', 422, 'Rate fromDate cannot be before startDate');
        }
        if (otherRates.some((r) => r.fromDate === input.startDate)) {
          throw new ApiError('VALIDATION', 422, 'Duplicate rate fromDate');
        }
        moveFirstRateId = firstRate.id;
      } else {
        if (bundle.rates.some((r) => r.fromDate < input.startDate)) {
          throw new ApiError('VALIDATION', 422, 'Rate fromDate cannot be before startDate');
        }
        if (!bundle.rates.some((r) => r.fromDate === input.startDate)) {
          throw new ApiError('VALIDATION', 422, 'Loan must have a first rate on the start date');
        }
      }
    }

    const now = nowIso();
    const today = vnDate(new Date());

    const updatedLoan: LoanRow = {
      ...bundle.loan,
      name: input.name,
      lender: input.lender,
      principal: input.principal,
      startDate: input.startDate,
      endDate: input.endDate,
      interestJson: JSON.stringify(input.interest),
      principalMode: input.principalMode,
      graceEnd: input.graceEnd,
      shortenOnPrepay: input.shortenOnPrepay ? 1 : 0,
      dayCount: input.dayCount,
      feeFreePerYear: input.feeFreePerYear,
      minPrepay: input.minPrepay,
      paidBy: input.paidBy,
      fundWalletId: input.fundWalletId,
      updatedAt: now,
    };

    const stmts: BatchItem<'sqlite'>[] = [
      db
        .update(personalContractLoans)
        .set({
          name: updatedLoan.name,
          lender: updatedLoan.lender,
          principal: updatedLoan.principal,
          startDate: updatedLoan.startDate,
          endDate: updatedLoan.endDate,
          interestJson: updatedLoan.interestJson,
          principalMode: updatedLoan.principalMode,
          graceEnd: updatedLoan.graceEnd,
          shortenOnPrepay: updatedLoan.shortenOnPrepay,
          dayCount: updatedLoan.dayCount,
          feeFreePerYear: updatedLoan.feeFreePerYear,
          minPrepay: updatedLoan.minPrepay,
          paidBy: updatedLoan.paidBy,
          fundWalletId: updatedLoan.fundWalletId,
          updatedAt: now,
        })
        .where(and(eq(personalContractLoans.id, loanId), eq(personalContractLoans.userId, user.id))),
    ];

    let nextRates = bundle.rates;
    if (input.rates !== undefined) {
      nextRates = input.rates.map((r) => ({
        id: newId(),
        loanId,
        userId: user.id,
        fromDate: r.fromDate,
        partAMicro: r.partAMicro,
        partBMicro: r.partBMicro,
      }));
      stmts.push(
        db
          .delete(personalContractLoanRates)
          .where(
            and(
              eq(personalContractLoanRates.loanId, loanId),
              eq(personalContractLoanRates.userId, user.id),
            ),
          ),
      );
      for (const r of nextRates) {
        stmts.push(db.insert(personalContractLoanRates).values(r));
      }
    } else if (moveFirstRateId !== null) {
      nextRates = bundle.rates.map((r) =>
        r.id === moveFirstRateId ? { ...r, fromDate: input.startDate } : r,
      );
      stmts.push(
        db
          .update(personalContractLoanRates)
          .set({ fromDate: input.startDate })
          .where(
            and(
              eq(personalContractLoanRates.id, moveFirstRateId),
              eq(personalContractLoanRates.loanId, loanId),
              eq(personalContractLoanRates.userId, user.id),
            ),
          ),
      );
    }

    let nextFees = bundle.fees;
    if (input.fees !== undefined) {
      nextFees = input.fees.map((f) => ({
        loanId,
        userId: user.id,
        fromMonth: f.fromMonth,
        feeBps: f.feeBps,
      }));
      stmts.push(
        db
          .delete(personalContractLoanFees)
          .where(
            and(
              eq(personalContractLoanFees.loanId, loanId),
              eq(personalContractLoanFees.userId, user.id),
            ),
          ),
      );
      for (const f of nextFees) {
        stmts.push(db.insert(personalContractLoanFees).values(f));
      }
    }

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const nextBundle: LoadedLoanBundle = {
      loan: updatedLoan,
      rates: nextRates,
      fees: nextFees,
      payments: bundle.payments,
      figures: bundle.figures,
    };
    const adopted = await loadAdoptedExtra(db, user.id);
    const { state } = toLoanBase(
      updatedLoan,
      nextRates,
      nextFees,
      bundle.payments,
      bundle.figures,
      today,
    );
    const isFirstExtra = await receivesExtraFirst(db, user.id, nextBundle, state, today, adopted);
    const collectedSoFar = await loadUpcomingCollected(
      db,
      user.id,
      nextBundle,
      adopted,
      isFirstExtra,
      today,
    );
    const { view } = buildLoanView(nextBundle, today, adopted, isFirstExtra, collectedSoFar);
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 200);
  });

  // §13 cost: 2 queries (1 select + 1 delete; ON DELETE CASCADE cleans child rows); reads 1; writes 1 (+ cascades).
  app.delete('/me/personal/loans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const db = getDb(c.env);

    const existing = await db
      .select({ id: personalContractLoans.id })
      .from(personalContractLoans)
      .where(and(eq(personalContractLoans.id, loanId), eq(personalContractLoans.userId, user.id)))
      .get();

    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    await db
      .delete(personalContractLoans)
      .where(and(eq(personalContractLoans.id, loanId), eq(personalContractLoans.userId, user.id)));

    return c.json({ ok: true }, 200);
  });

  // §13 cost: 7-15 queries (5 bundle + planner + optional fund cover & peer rank + 1 upsert); reads small; writes 1.
  app.post('/me/personal/loans/:id/rates', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);
    const entry = parseRateEntry(rawBody);

    const db = getDb(c.env);
    const today = vnDate(new Date());

    const { result: savedRate, loan, change } = await withChange(
      db,
      user.id,
      loanId,
      today,
      async (bundle) => {
        if (entry.fromDate < bundle.loan.startDate) {
          throw new ApiError('VALIDATION', 422, 'Rate fromDate cannot be before startDate');
        }

        const existingRate = bundle.rates.find((r) => r.fromDate === entry.fromDate);
        const saved: RateRow = {
          id: existingRate?.id ?? newId(),
          loanId,
          userId: user.id,
          fromDate: entry.fromDate,
          partAMicro: entry.partAMicro,
          partBMicro: entry.partBMicro,
        };

        await db
          .insert(personalContractLoanRates)
          .values(saved)
          .onConflictDoUpdate({
            target: [personalContractLoanRates.loanId, personalContractLoanRates.fromDate],
            set: {
              partAMicro: entry.partAMicro,
              partBMicro: entry.partBMicro,
            },
          });

        const nextRates = existingRate
          ? bundle.rates.map((r) => (r.id === existingRate.id ? saved : r))
          : [...bundle.rates, saved];

        return { result: saved, nextBundle: { ...bundle, rates: nextRates } };
      },
    );

    const resBody: ContractLoanRateResponse = {
      rate: {
        id: savedRate.id,
        fromDate: savedRate.fromDate,
        partAMicro: savedRate.partAMicro,
        partBMicro: savedRate.partBMicro,
      },
      loan,
      change,
    };
    return c.json(resBody, 201);
  });

  // §13 cost: 7-15 queries (5 bundle + planner + optional fund cover & peer rank + 1 upsert); reads small; writes 1.
  app.post('/me/personal/loans/:id/figures', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);

    if (!isPlainObject(rawBody)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const date = requireDate(rawBody.date);
    const principalLeft = parseNonNegInt(rawBody.principalLeft, 'principalLeft');
    let interestDue: number | null = null;
    if (rawBody.interestDue !== undefined && rawBody.interestDue !== null) {
      interestDue = parseNonNegInt(rawBody.interestDue, 'interestDue');
    }

    const db = getDb(c.env);
    const today = vnDate(new Date());

    const { result: savedFigure, loan, change } = await withChange(
      db,
      user.id,
      loanId,
      today,
      async (bundle) => {
        const existingFig = bundle.figures.find((f) => f.date === date);
        const saved: FigureRow = {
          id: existingFig?.id ?? newId(),
          loanId,
          userId: user.id,
          date,
          principalLeft,
          interestDue,
        };

        await db
          .insert(personalContractLoanFigures)
          .values(saved)
          .onConflictDoUpdate({
            target: [personalContractLoanFigures.loanId, personalContractLoanFigures.date],
            set: {
              principalLeft,
              interestDue,
            },
          });

        const nextFigures = existingFig
          ? bundle.figures.map((f) => (f.id === existingFig.id ? saved : f))
          : [...bundle.figures, saved];

        return { result: saved, nextBundle: { ...bundle, figures: nextFigures } };
      },
    );

    const resBody: ContractLoanFigureResponse = {
      figure: {
        id: savedFigure.id,
        date: savedFigure.date,
        principalLeft: savedFigure.principalLeft,
        interestDue: savedFigure.interestDue,
      },
      loan,
      change,
    };
    return c.json(resBody, 201);
  });

  // §13 cost: 7-15 queries (5 bundle + planner + optional fund cover & peer rank + 1 delete); reads small; writes 1.
  app.delete('/me/personal/loans/:id/figures/:figureId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const figureId = c.req.param('figureId');
    const db = getDb(c.env);
    const today = vnDate(new Date());

    const { loan, change } = await withChange(
      db,
      user.id,
      loanId,
      today,
      async (bundle) => {
        const existingFig = bundle.figures.find((f) => f.id === figureId);
        if (!existingFig) {
          throw new ApiError('NOT_FOUND', 404, 'Figure not found');
        }

        await db
          .delete(personalContractLoanFigures)
          .where(
            and(
              eq(personalContractLoanFigures.id, figureId),
              eq(personalContractLoanFigures.loanId, loanId),
              eq(personalContractLoanFigures.userId, user.id),
            ),
          );

        const nextFigures = bundle.figures.filter((f) => f.id !== figureId);
        return { result: true, nextBundle: { ...bundle, figures: nextFigures } };
      },
    );

    const resBody: ContractLoanFigureDeleteResponse = { ok: true, loan, change };
    return c.json(resBody, 200);
  });

  return app;
}
