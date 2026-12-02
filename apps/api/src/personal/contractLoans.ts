import { Hono } from 'hono';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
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
  vnDate,
  type ContractLoanBase,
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

function parseInterestSchedule(v: unknown): LoanInterestSchedule {
  if (!isPlainObject(v) || typeof v.kind !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid interest schedule');
  }
  if (v.kind === 'weekly') {
    if (typeof v.weekday !== 'number' || !Number.isInteger(v.weekday) || v.weekday < 0 || v.weekday > 6) {
      throw new ApiError('VALIDATION', 422, 'Invalid weekday');
    }
    return { kind: 'weekly', weekday: v.weekday as 0 | 1 | 2 | 3 | 4 | 5 | 6 };
  }
  if (v.kind === 'monthly') {
    if (typeof v.day !== 'number' || !Number.isInteger(v.day) || v.day < 1 || v.day > 31) {
      throw new ApiError('VALIDATION', 422, 'Invalid interest day');
    }
    return { kind: 'monthly', day: v.day };
  }
  if (v.kind === 'yearly') {
    return { kind: 'yearly', mmdd: parseMmdd(v.mmdd) };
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
    throw new ApiError('VALIDATION', 422, 'Loan must have a first rate on or before the start date');
  }
  const seen = new Set<string>();
  const out: LoanRateEntry[] = [];
  for (const item of v) {
    const entry = parseRateEntry(item);
    if (seen.has(entry.fromDate)) {
      throw new ApiError('VALIDATION', 422, 'Duplicate rate fromDate');
    }
    seen.add(entry.fromDate);
    out.push(entry);
  }
  out.sort((a, b) => (a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : 0));
  if (!out.some((r) => r.fromDate <= startDate)) {
    throw new ApiError('VALIDATION', 422, 'Loan must have a first rate on or before the start date');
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
    if (typeof item.fromMonth !== 'number' || !Number.isInteger(item.fromMonth) || item.fromMonth < 1) {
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

function toLoanBase(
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

function buildUpcoming(
  loan: LoanRow,
  state: LoanState,
  adoptedPlan: string | null,
  adoptedExtraAmount: number | null,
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
    loan.paidBy === 'owner' &&
    adoptedPlan !== null &&
    adoptedPlan !== 'contract' &&
    adoptedExtraAmount !== null &&
    adoptedExtraAmount > 0 &&
    state.nextInterestDate !== null
  ) {
    items.push({
      kind: 'extra_principal',
      date: state.nextInterestDate,
      amount: Math.min(adoptedExtraAmount, state.principalLeft),
    });
  }
  return items;
}

async function loadAdoptedExtra(
  db: Db,
  userId: string,
): Promise<{ adoptedPlan: string | null; extraAmount: number | null }> {
  const planner = await db
    .select({
      adoptedPlan: personalLoanPlanner.adoptedPlan,
      adoptedLineId: personalLoanPlanner.adoptedLineId,
      customMonthly: personalLoanPlanner.customMonthly,
    })
    .from(personalLoanPlanner)
    .where(eq(personalLoanPlanner.userId, userId))
    .get();

  if (!planner?.adoptedPlan || planner.adoptedPlan === 'contract') {
    return { adoptedPlan: planner?.adoptedPlan ?? null, extraAmount: null };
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

  return { adoptedPlan: planner.adoptedPlan, extraAmount };
}

interface LoadedLoanBundle {
  loan: LoanRow;
  rates: RateRow[];
  fees: FeeRow[];
  payments: PaymentRow[];
  figures: FigureRow[];
}

async function loadLoanBundle(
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
    db
      .select()
      .from(personalContractLoanPayments)
      .where(
        and(
          eq(personalContractLoanPayments.loanId, loanId),
          eq(personalContractLoanPayments.userId, userId),
        ),
      )
      .orderBy(desc(personalContractLoanPayments.date), desc(personalContractLoanPayments.createdAt))
      .all(),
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

function buildLoanView(
  bundle: LoadedLoanBundle,
  today: string,
  adopted: { adoptedPlan: string | null; extraAmount: number | null },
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
  const upcoming = buildUpcoming(bundle.loan, state, adopted.adoptedPlan, adopted.extraAmount);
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
    db
      .select()
      .from(personalContractLoanPayments)
      .where(
        and(
          eq(personalContractLoanPayments.userId, userId),
          inArray(personalContractLoanPayments.loanId, peerIds),
        ),
      )
      .all(),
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

  const otherLoans: LoanWithState[] = peers.map((l) => {
    const lRates = rates.filter((r) => r.loanId === l.id);
    const lFees = fees.filter((f) => f.loanId === l.id);
    const lPays = payments.filter((p) => p.loanId === l.id);
    const lFigs = figures.filter((f) => f.loanId === l.id);
    const { terms, state } = toLoanBase(l, lRates, lFees, lPays, lFigs, today);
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

  // GET /me/personal/loans — 5 queries for all loans of the user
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
      db
        .select()
        .from(personalContractLoanPayments)
        .where(eq(personalContractLoanPayments.userId, user.id))
        .all(),
      db
        .select()
        .from(personalContractLoanFigures)
        .where(eq(personalContractLoanFigures.userId, user.id))
        .all(),
    ]);

    const ratesByLoan = new Map<string, RateRow[]>();
    for (const r of rates) {
      const list = ratesByLoan.get(r.loanId);
      if (list) list.push(r);
      else ratesByLoan.set(r.loanId, [r]);
    }

    const feesByLoan = new Map<string, FeeRow[]>();
    for (const f of fees) {
      const list = feesByLoan.get(f.loanId);
      if (list) list.push(f);
      else feesByLoan.set(f.loanId, [f]);
    }

    const paymentsByLoan = new Map<string, PaymentRow[]>();
    for (const p of payments) {
      const list = paymentsByLoan.get(p.loanId);
      if (list) list.push(p);
      else paymentsByLoan.set(p.loanId, [p]);
    }

    const figuresByLoan = new Map<string, FigureRow[]>();
    for (const f of figures) {
      const list = figuresByLoan.get(f.loanId);
      if (list) list.push(f);
      else figuresByLoan.set(f.loanId, [f]);
    }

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

  // POST /me/personal/loans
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

    const adopted = await loadAdoptedExtra(db, user.id);
    const { view } = buildLoanView(
      { loan: loanRow, rates: rateRows, fees: feeRows, payments: [], figures: [] },
      today,
      adopted,
    );
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 201);
  });

  // GET /me/personal/loans/:id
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

    const { view } = buildLoanView(bundle, today, adopted);
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 200);
  });

  // PUT /me/personal/loans/:id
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

    if (input.rates === undefined && !bundle.rates.some((r) => r.fromDate <= input.startDate)) {
      throw new ApiError(
        'VALIDATION',
        422,
        'Loan must have a first rate on or before the start date',
      );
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

    const adopted = await loadAdoptedExtra(db, user.id);
    const { view } = buildLoanView(
      {
        loan: updatedLoan,
        rates: nextRates,
        fees: nextFees,
        payments: bundle.payments,
        figures: bundle.figures,
      },
      today,
      adopted,
    );
    const resBody: ContractLoanResponse = { loan: view };
    return c.json(resBody, 200);
  });

  // DELETE /me/personal/loans/:id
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

  // POST /me/personal/loans/:id/rates
  app.post('/me/personal/loans/:id/rates', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);
    const entry = parseRateEntry(rawBody);

    const db = getDb(c.env);
    const today = vnDate(new Date());

    const [bundle, adopted] = await Promise.all([
      loadLoanBundle(db, user.id, loanId),
      loadAdoptedExtra(db, user.id),
    ]);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const fundCtx = await loadFundCoverContext(
      db,
      user.id,
      bundle.loan.fundWalletId,
      loanId,
      today,
    );

    const before = buildLoanView(bundle, today, adopted);
    const beforeEndDate = before.view.schedule.at(-1)?.date ?? null;
    const beforeCoverShort = computeCoverShort(
      fundCtx,
      bundle.loan,
      before.terms,
      before.state,
      today,
    );

    const existingRate = bundle.rates.find((r) => r.fromDate === entry.fromDate);
    let savedRate: RateRow;
    let nextRates: RateRow[];

    if (existingRate) {
      savedRate = {
        ...existingRate,
        partAMicro: entry.partAMicro,
        partBMicro: entry.partBMicro,
      };
      await db
        .update(personalContractLoanRates)
        .set({
          partAMicro: entry.partAMicro,
          partBMicro: entry.partBMicro,
        })
        .where(
          and(
            eq(personalContractLoanRates.id, existingRate.id),
            eq(personalContractLoanRates.userId, user.id),
          ),
        );
      nextRates = bundle.rates.map((r) => (r.id === existingRate.id ? savedRate : r));
    } else {
      savedRate = {
        id: newId(),
        loanId,
        userId: user.id,
        fromDate: entry.fromDate,
        partAMicro: entry.partAMicro,
        partBMicro: entry.partBMicro,
      };
      await db.insert(personalContractLoanRates).values(savedRate);
      nextRates = [...bundle.rates, savedRate];
    }

    const after = buildLoanView({ ...bundle, rates: nextRates }, today, adopted);
    const afterEndDate = after.view.schedule.at(-1)?.date ?? null;
    const afterCoverShort = computeCoverShort(
      fundCtx,
      bundle.loan,
      after.terms,
      after.state,
      today,
    );

    const change: LoanChange = {
      nextInterest: [before.state.nextInterestEstimate, after.state.nextInterestEstimate],
      endDate: [beforeEndDate, afterEndDate],
      coverShort: [beforeCoverShort, afterCoverShort],
    };

    const resBody: ContractLoanRateResponse = {
      rate: {
        id: savedRate.id,
        fromDate: savedRate.fromDate,
        partAMicro: savedRate.partAMicro,
        partBMicro: savedRate.partBMicro,
      },
      loan: after.view,
      change,
    };
    return c.json(resBody, 201);
  });

  // POST /me/personal/loans/:id/figures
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

    const [bundle, adopted] = await Promise.all([
      loadLoanBundle(db, user.id, loanId),
      loadAdoptedExtra(db, user.id),
    ]);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const fundCtx = await loadFundCoverContext(
      db,
      user.id,
      bundle.loan.fundWalletId,
      loanId,
      today,
    );

    const before = buildLoanView(bundle, today, adopted);
    const beforeEndDate = before.view.schedule.at(-1)?.date ?? null;
    const beforeCoverShort = computeCoverShort(
      fundCtx,
      bundle.loan,
      before.terms,
      before.state,
      today,
    );

    const existingFig = bundle.figures.find((f) => f.date === date);
    let savedFigure: FigureRow;
    let nextFigures: FigureRow[];

    if (existingFig) {
      savedFigure = {
        ...existingFig,
        principalLeft,
        interestDue,
      };
      await db
        .update(personalContractLoanFigures)
        .set({
          principalLeft,
          interestDue,
        })
        .where(
          and(
            eq(personalContractLoanFigures.id, existingFig.id),
            eq(personalContractLoanFigures.userId, user.id),
          ),
        );
      nextFigures = bundle.figures.map((f) => (f.id === existingFig.id ? savedFigure : f));
    } else {
      savedFigure = {
        id: newId(),
        loanId,
        userId: user.id,
        date,
        principalLeft,
        interestDue,
      };
      await db.insert(personalContractLoanFigures).values(savedFigure);
      nextFigures = [...bundle.figures, savedFigure];
    }

    const after = buildLoanView({ ...bundle, figures: nextFigures }, today, adopted);
    const afterEndDate = after.view.schedule.at(-1)?.date ?? null;
    const afterCoverShort = computeCoverShort(
      fundCtx,
      bundle.loan,
      after.terms,
      after.state,
      today,
    );

    const change: LoanChange = {
      nextInterest: [before.state.nextInterestEstimate, after.state.nextInterestEstimate],
      endDate: [beforeEndDate, afterEndDate],
      coverShort: [beforeCoverShort, afterCoverShort],
    };

    const resBody: ContractLoanFigureResponse = {
      figure: {
        id: savedFigure.id,
        date: savedFigure.date,
        principalLeft: savedFigure.principalLeft,
        interestDue: savedFigure.interestDue,
      },
      loan: after.view,
      change,
    };
    return c.json(resBody, 201);
  });

  return app;
}
