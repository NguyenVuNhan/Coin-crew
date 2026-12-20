import { Hono } from 'hono';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocPlanLoans,
  personalContractLoanDisbursements,
  personalContractLoanFees,
  personalContractLoanFigures,
  personalContractLoanPayments,
  personalContractLoanRates,
  personalContractLoans,
  personalLoanFundSettings,
  personalLoanPrincipalAnchors,
  personalSavingGoals,
  personalTransactions,
  personalWalletSettings,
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
  scheduleEndLump,
  vnDate,
  type ContractLoanBase,
  type ContractLoanDisbursementView,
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
  type LoanDisbursement,
  type LoanFeeTier,
  type LoanInterestSchedule,
  type LoanPaidBy,
  type LoanPaymentPart,
  type LoanPrincipalMode,
  type LoanRateEntry,
  type LoanState,
  type LoanWithState,
} from '@cc/core';
import { loanObligationRoutes } from './loanObligations';
import {
  assertLoanPrincipalHistory, baselineAnchor, findLoanHistoryAnchor, findLoanSettings, insertLoanAnchor, insertLoanCorrection,
  loadLoanHistory, loanAmount, loanHistoryView, loanOperationInput, makeLoanCorrection,
  prepareBaselineConfirmation, requireLoanHistory, runLoanOperation,
} from './loanHistory';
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
type DisbursementRow = typeof personalContractLoanDisbursements.$inferSelect;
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
  minPrincipalPerYear: number;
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

  let shortenOnPrepay = true;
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
  const minPrincipalPerYear =
    body.minPrincipalPerYear === undefined
      ? 0
      : parseNonNegInt(body.minPrincipalPerYear, 'minPrincipalPerYear');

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
    minPrincipalPerYear,
    paidBy,
    fundWalletId,
    rates,
    fees,
  };
}

function toTerms(loan: LoanRow, rates: RateRow[], fees: FeeRow[]): ContractLoanTerms {
  const interest = JSON.parse(loan.interestJson) as LoanInterestSchedule;
  const manual = loan.startDate === loan.endDate && interest.kind === 'dates' && interest.dates.length === 0;
  return {
    principal: loan.principal,
    startDate: loan.startDate,
    endDate: loan.endDate,
    interest,
    principalMode: loan.principalMode,
    graceEnd: loan.graceEnd,
    shortenOnPrepay: Boolean(loan.shortenOnPrepay),
    dayCount: loan.dayCount,
    // Legacy calculations require an accrual rate even with no scheduled interest.
    rates: manual && rates.length === 0
      ? [{ fromDate: loan.startDate, partAMicro: 0, partBMicro: 0 }]
      : rates.map((r) => ({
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
    minPrincipalPerYear: loan.minPrincipalPerYear,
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

function toDisbursements(disbursements: DisbursementRow[]): LoanDisbursement[] {
  return disbursements.map((d) => ({
    date: d.date,
    amount: d.amount,
  }));
}

export function toLoanBase(
  loan: LoanRow,
  rates: RateRow[],
  fees: FeeRow[],
  payments: PaymentRow[],
  figures: FigureRow[],
  today: string,
  disbursements: DisbursementRow[] = [],
): { base: ContractLoanBase; terms: ContractLoanTerms; state: LoanState } {
  const sortedRates = [...rates].sort((a, b) =>
    a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : 0,
  );
  const sortedFees = [...fees].sort((a, b) => a.fromMonth - b.fromMonth);
  const sortedFigures = [...figures].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );

  const terms = toTerms(loan, sortedRates, sortedFees);
  const state = loanState(
    terms,
    toPaymentParts(payments),
    toBankFigures(sortedFigures),
    today,
    toDisbursements(disbursements),
  );
  const totalDisbursed =
    loan.principal + disbursements.reduce((sum, d) => sum + d.amount, 0);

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
    totalDisbursed,
    startDate: loan.startDate,
    endDate: loan.endDate,
    interest: terms.interest,
    principalMode: loan.principalMode,
    graceEnd: loan.graceEnd,
    shortenOnPrepay: Boolean(loan.shortenOnPrepay),
    dayCount: loan.dayCount,
    feeFreePerYear: loan.feeFreePerYear,
    minPrepay: loan.minPrepay,
    minPrincipalPerYear: loan.minPrincipalPerYear,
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

function buildUpcoming(state: LoanState): ContractLoanUpcomingItem[] {
  if (state.paidOff) return [];
  const items: ContractLoanUpcomingItem[] = [];
  if (state.nextInterestDate !== null) {
    items.push({
      kind: 'interest',
      date: state.nextInterestDate,
      amount: state.nextInterestEstimate,
    });
  }
  return items;
}

export interface LoadedLoanBundle {
  loan: LoanRow;
  rates: RateRow[];
  fees: FeeRow[];
  payments: PaymentRow[];
  figures: FigureRow[];
  disbursements: DisbursementRow[];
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

export async function loadLoanDisbursements(
  db: Db,
  userId: string,
  loanIds?: string[],
): Promise<DisbursementRow[]> {
  if (loanIds !== undefined && loanIds.length === 0) return [];
  const cond =
    loanIds !== undefined
      ? loanIds.length === 1
        ? and(
            eq(personalContractLoanDisbursements.loanId, loanIds[0]!),
            eq(personalContractLoanDisbursements.userId, userId),
          )
        : and(
            eq(personalContractLoanDisbursements.userId, userId),
            inArray(personalContractLoanDisbursements.loanId, loanIds),
          )
      : eq(personalContractLoanDisbursements.userId, userId);

  const rows = await db
    .select({
      id: personalContractLoanDisbursements.id,
      loanId: personalContractLoanDisbursements.loanId,
      userId: personalContractLoanDisbursements.userId,
      date: personalContractLoanDisbursements.date,
      amount: personalContractLoanDisbursements.amount,
      transactionId: personalContractLoanDisbursements.transactionId,
      createdAt: personalContractLoanDisbursements.createdAt,
      txAmount: personalTransactions.amount,
      txDate: personalTransactions.date,
    })
    .from(personalContractLoanDisbursements)
    .leftJoin(
      personalTransactions,
      and(
        eq(personalTransactions.id, personalContractLoanDisbursements.transactionId),
        eq(personalTransactions.userId, personalContractLoanDisbursements.userId),
      ),
    )
    .where(cond)
    .all();

  const resolved: DisbursementRow[] = rows.map((r) => ({
    id: r.id,
    loanId: r.loanId,
    userId: r.userId,
    date: r.transactionId && r.txDate !== null ? r.txDate : r.date,
    amount: r.transactionId && r.txAmount !== null ? r.txAmount : r.amount,
    transactionId: r.transactionId,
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
  const [loan, rates, fees, payments, figures, disbursements] = await Promise.all([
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
    loadLoanDisbursements(db, userId, [loanId]),
  ]);

  if (!loan) return null;
  return { loan, rates, fees, payments, figures, disbursements };
}

export function buildLoanView(
  bundle: LoadedLoanBundle,
  today: string,
): { view: ContractLoanView; terms: ContractLoanTerms; state: LoanState } {
  const { base, terms, state } = toLoanBase(
    bundle.loan,
    bundle.rates,
    bundle.fees,
    bundle.payments,
    bundle.figures,
    today,
    bundle.disbursements,
  );
  const schedule = buildSchedule(
    terms,
    state,
    today,
    undefined,
    toDisbursements(bundle.disbursements),
  );
  const endLump = scheduleEndLump(terms, schedule);
  const upcoming = buildUpcoming(state);
  const payments: ContractLoanPaymentView[] = bundle.payments.map((p) => ({
    id: p.id,
    date: p.date,
    part: p.part,
    amount: p.amount,
    transactionId: p.transactionId,
    source: p.source,
    createdAt: p.createdAt,
  }));
  const disbursements: ContractLoanDisbursementView[] = bundle.disbursements.map((d) => ({
    id: d.id,
    date: d.date,
    amount: d.amount,
    transactionId: d.transactionId,
    createdAt: d.createdAt,
  }));

  return {
    view: {
      ...base,
      upcoming,
      schedule,
      payments,
      disbursements,
      endLump,
    },
    terms,
    state,
  };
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
  const [rates, fees, payments, figures, disbursements] = await Promise.all([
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
    loadLoanDisbursements(db, userId, peerIds),
  ]);

  const ratesByLoan = groupBy(rates, (r) => r.loanId);
  const feesByLoan = groupBy(fees, (f) => f.loanId);
  const paymentsByLoan = groupBy(payments, (p) => p.loanId);
  const figuresByLoan = groupBy(figures, (f) => f.loanId);
  const disbursementsByLoan = groupBy(disbursements, (d) => d.loanId);

  const otherLoans: LoanWithState[] = peers.map((l) => {
    const { terms, state } = toLoanBase(
      l,
      ratesByLoan.get(l.id) ?? [],
      feesByLoan.get(l.id) ?? [],
      paymentsByLoan.get(l.id) ?? [],
      figuresByLoan.get(l.id) ?? [],
      today,
      disbursementsByLoan.get(l.id) ?? [],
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
  const bundle = await loadLoanBundle(db, userId, loanId);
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

  const before = buildLoanView(bundle, today);
  const beforeEndDate = before.view.schedule.at(-1)?.date ?? null;
  const beforeCoverShort = computeCoverShort(
    fundCtx,
    bundle.loan,
    before.terms,
    before.state,
    today,
  );

  const { result, nextBundle } = await mutate(bundle);

  const after = buildLoanView(nextBundle, today);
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
    .select({
      id: personalWallets.id,
      kind: personalWalletSettings.kind,
      archivedAt: personalWalletSettings.archivedAt,
      savingGoalWalletId: personalSavingGoals.walletId,
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .leftJoin(personalSavingGoals, eq(personalSavingGoals.walletId, personalWallets.id))
    .where(and(eq(personalWallets.id, fundWalletId), eq(personalWallets.userId, userId)))
    .get();
  if (!wallet) {
    throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  }
  if ((wallet.kind ?? 'everyday') !== 'saving') {
    throw new ApiError('VALIDATION', 422, 'Fund wallet must be a saving wallet');
  }
  if (wallet.archivedAt !== null) {
    throw new ApiError('VALIDATION', 422, 'Fund wallet is archived');
  }
  if (wallet.savingGoalWalletId !== null) {
    throw new ApiError('VALIDATION', 422, 'Saving wallet has its own goal');
  }
}

export function contractLoanRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  app.route('/', loanObligationRoutes());

  // §13 cost: 6 queries (loans, rates, fees, payments, figures, disbursements); reads tens-hundreds rows; writes 0.
  app.get('/me/personal/loans', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const today = vnDate(new Date());

    const [loans, rates, fees, payments, figures, disbursements] = await Promise.all([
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
      loadLoanDisbursements(db, user.id),
    ]);

    const ratesByLoan = groupBy(rates, (r) => r.loanId);
    const feesByLoan = groupBy(fees, (f) => f.loanId);
    const paymentsByLoan = groupBy(payments, (p) => p.loanId);
    const figuresByLoan = groupBy(figures, (f) => f.loanId);
    const disbursementsByLoan = groupBy(disbursements, (d) => d.loanId);

    const views: ContractLoanBase[] = loans.map(
      (loan) =>
        toLoanBase(
          loan,
          ratesByLoan.get(loan.id) ?? [],
          feesByLoan.get(loan.id) ?? [],
          paymentsByLoan.get(loan.id) ?? [],
          figuresByLoan.get(loan.id) ?? [],
          today,
          disbursementsByLoan.get(loan.id) ?? [],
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
      minPrincipalPerYear: input.minPrincipalPerYear,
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
      disbursements: [],
    };
    const { view } = buildLoanView(bundle, today);
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 201);
  });

  // §13 cost: 5 queries (loan + 4 child tables); reads tens-hundreds; writes 0.
  app.get('/me/personal/loans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const db = getDb(c.env);
    const today = vnDate(new Date());

    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const { view } = buildLoanView(bundle, today);
    if (await findLoanSettings(db, user.id, loanId)) {
      const history = loanHistoryView(requireLoanHistory(await loadLoanHistory(db, user.id, loanId)), today);
      view.state.principalLeft = history.principal;
    }
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 200);
  });

  app.get('/me/personal/loans/:id/history', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const history = requireLoanHistory(await loadLoanHistory(getDb(c.env), user.id, c.req.param('id')));
    const asOf = c.req.query('asOf');
    return c.json(loanHistoryView(history, asOf === undefined ? vnDate(new Date()) : requireDate(asOf)));
  });

  // §13 cost: 7-12 queries (5 bundle + optional wallet check + 1 batch update + planner/extra check); reads small; writes 1 + replaced rates/fees.
  app.put('/me/personal/loans/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    if (loanId === 'planner') {
      throw new ApiError('NOT_FOUND', 404, 'Not found');
    }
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
      minPrincipalPerYear: input.minPrincipalPerYear,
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
          minPrincipalPerYear: updatedLoan.minPrincipalPerYear,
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

    if (updatedLoan.paidBy !== 'owner' || updatedLoan.archivedAt !== null) {
      stmts.push(
        db
          .delete(personalAllocPlanLoans)
          .where(
            and(
              eq(personalAllocPlanLoans.loanId, loanId),
              eq(personalAllocPlanLoans.userId, user.id),
            ),
          ),
      );
    }

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const nextBundle: LoadedLoanBundle = {
      loan: updatedLoan,
      rates: nextRates,
      fees: nextFees,
      payments: bundle.payments,
      figures: bundle.figures,
      disbursements: bundle.disbursements,
    };
    const { view } = buildLoanView(nextBundle, today);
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
    const db = getDb(c.env);
    if (await findLoanSettings(db, user.id, loanId)) {
      const command = loanOperationInput(rawBody);
      const principal = loanAmount(rawBody.principalLeft);
      const result = await runLoanOperation(db, user.id, loanId, command, ['figure', date, principal], async (state, now) => {
        if (state.loan.archivedAt) throw new ApiError('VALIDATION', 422, 'Loan is archived');
        const baseline = date < baselineAnchor(state).date ? prepareBaselineConfirmation(state, date, command, now) : undefined;
        const figure = makeLoanCorrection(state, date, principal, now);
        const next = {
          ...state, anchors: [...state.anchors, figure, ...(baseline ? [baseline] : [])],
          settings: { ...state.settings, revision: command.revision + 1 },
        };
        assertLoanPrincipalHistory(next);
        return {
          result: {
            figure: { id: figure.id, date, principalLeft: principal, interestDue: null },
            history: loanHistoryView(next, vnDate(new Date(now))),
          },
          items: () => [
            ...insertLoanCorrection(db, state, figure),
            ...(baseline ? insertLoanCorrection(db, state, baseline) : []),
          ],
        };
      });
      return c.json(result, 201);
    }
    const principalLeft = parseNonNegInt(rawBody.principalLeft, 'principalLeft');
    let interestDue: number | null = null;
    if (rawBody.interestDue !== undefined && rawBody.interestDue !== null) {
      interestDue = parseNonNegInt(rawBody.interestDue, 'interestDue');
    }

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
    if (await findLoanSettings(db, user.id, loanId)) {
      const body = await parseJson(c);
      if (!isPlainObject(body)) throw new ApiError('VALIDATION', 422, 'Invalid request');
      const command = loanOperationInput(body);
      const result = await runLoanOperation(db, user.id, loanId, command, ['reverse-figure', figureId], async (state, now) => {
        const figure = findLoanHistoryAnchor(state, figureId);
        if (!figure || figure.kind !== 'correction' || figure.reversedAt) {
          throw new ApiError('NOT_FOUND', 404, 'Balance correction not found');
        }
        const baseline = figure.date < baselineAnchor(state).date
          ? prepareBaselineConfirmation(state, figure.date, command, now) : undefined;
        const saved = { ...figure, reversedAt: now };
        const next = {
          ...state, anchors: [...state.anchors.filter((anchor) => anchor.id !== figureId), saved, ...(baseline ? [baseline] : [])],
          settings: { ...state.settings, revision: command.revision + 1 },
        };
        assertLoanPrincipalHistory(next);
        return {
          result: { ok: true, history: loanHistoryView(next, vnDate(new Date(now))) },
          items: () => [
            state.anchors.some((anchor) => anchor.id === figureId)
              ? db.update(personalLoanPrincipalAnchors).set({ reversedAt: now }).where(and(
                eq(personalLoanPrincipalAnchors.userId, user.id), eq(personalLoanPrincipalAnchors.loanId, loanId),
                eq(personalLoanPrincipalAnchors.id, figureId),
              ))
              : insertLoanAnchor(db, saved),
            ...(baseline ? insertLoanCorrection(db, state, baseline) : []),
          ],
        };
      });
      return c.json(result, 200);
    }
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
