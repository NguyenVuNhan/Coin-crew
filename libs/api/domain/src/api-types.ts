import type { AllocPlanLoanMode } from '@cc/core-allocation';
import type { Gender, ImportRow, PaidBy, ThemeId } from '@cc/core';
import type { ImportAnswers } from '@cc/core-capture';
import type { PlannerResult } from './contractLoanMonthly';
import type { DepositBill, DepositPairing } from './depositBills';

export interface UpdateProfileInput {
  name?: string;
  gender?: Gender | null;
  avatarUrl?: string | null;
  theme?: ThemeId | null;
}

export interface TripLocationInput {
  name: string;
  address: string;
  phone?: string | null;
  mapUrl?: string | null;
  notes?: string | null;
}
export interface IncomeInput {
  amount: number;
  /** YYYY-MM-DD */
  spentOn: string;
  /** 1–80 characters. */
  description: string;
  /** Reserved for categories; v1 accepts only null or leaving it out. */
  category?: null;
}
export interface PaymentMeta { expenseId: string; paidBy: PaidBy }

export interface JoinResponse { participantId: string; rejoined: boolean }

export type ZaloChatLookup =
  | { linked: false }
  | { linked: true; tripId: string; tripName: string; joinToken: string; isMember: boolean };

export type NotificationLogType = 'transaction_crud' | 'loan_reminder' | 'monthly_notice';

export interface CaptureItemInput {
  source: string;
  rawText?: string;
  externalRef?: string;
  amount?: string | number;
  currency?: string;
  occurredAt?: string;
  merchant?: string;
  walletHint?: string;
  direction?: 'out' | 'in';
}

export interface CaptureItemResult {
  id: string;
  duplicate: boolean;
}

export interface CaptureIgnoredResult {
  id: null;
  duplicate: false;
  ignored: true;
}

export type CaptureItemResponse = CaptureItemResult | CaptureIgnoredResult;

export interface ImportRowsInput {
  rows: ImportRow[];
  answers?: ImportAnswers;
  last: boolean;
}

export interface ContractLoanPlannerLoanView {
  nextInterestBill?: { date: string; estimate: number } | null;
  id: string;
  name: string;
  rateMicro: number;
  principalLeft: number;
  minPrincipalPerYear: number;
  fundWalletId: string | null;
  saved: number;
  lockedAfterNextBill?: { amount: number; endDate: string } | null;
  planLine: {
    planId: string;
    planName: string;
    mode: AllocPlanLoanMode;
    amount: number | null;
    bps: number | null;
    perPayday: number;
  } | null;
  result: PlannerResult | null;
}

export interface ContractLoanPlannerResponse {
  incomeEstimate: { amount: number; months: string[] };
  paydayDay: number;
  loans: ContractLoanPlannerLoanView[];
  upcomingReturns?: DepositReturnView[];
  /** One per upcomingReturns entry, same order: the bill each deposit pays into. */
  depositPairings?: DepositPairing[];
  /** Interest bills that receive deposit money, by date. */
  depositBills?: DepositBill[];
}

export interface DepositReturnView {
  depositId: string;
  walletId: string;
  endDate: string;
  returnAmount: number;
  termMonths: number | null;
}

export interface ContractLoanFundView {
  coverMonths: number;
  stressMicro: number;
  cover: number;
  target: number;
  have: number;
  nextBill: { date: string; amount: number; depositBefore: string } | null;
}

export interface ContractLoanFundInput {
  coverMonths?: number;
  stressMicro?: number;
}
