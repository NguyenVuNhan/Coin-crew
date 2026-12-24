import type { AllocTargetType, CurrencyCode, PlannedItemView } from '@cc/core';
import type { LeanPreset } from './allocation';
import type { ReasonCode, Suggestion } from './allocationSuggest';

export interface AllocWalletFundView {
  target: number;
  targetCurrency: CurrencyCode;
  dueMmdd: string | null;
  priority: boolean;
}

export interface AllocWalletView {
  walletId: string;
  fund: AllocWalletFundView | null;
}

export interface AllocWalletResponse {
  wallet: AllocWalletView;
}

export interface AllocWalletsResponse {
  wallets: AllocWalletView[];
}

export interface WalletRateView {
  walletId: string;
  forAmount: number;
  vndAmount: number;
  setOn: string;
}

export interface WalletRateResponse {
  rate: WalletRateView;
}

export interface AllocPlanTriggerView {
  ruleId: string | null;
  categoryId: string | null;
  walletId: string | null;
  dayOfMonth?: number | null;
}

export interface AllocPlanFixedLineView {
  id: string;
  /** The line this money counts toward, as a target key (`allocTargetKey`), or null. */
  kindId: string | null;
  walletId: string | null;
  ruleId: string | null;
  amount: number | null;
}

/** A wallet's share of a line. When a line saves none, reads use the wallets that use its target, split evenly. */
export interface AllocPlanServiceView {
  walletId: string;
  bps: number;
}

/** A plan's percentage line (spec §11c): a category, an asset or a whole wallet. Key: `allocTargetKey`. */
export interface AllocPlanKindLineView {
  targetType: AllocTargetType;
  targetId: string;
  targetBps: number;
  services: AllocPlanServiceView[];
}

export type AllocPlanLoanMode = 'fixed' | 'percent';

export interface AllocPlanLoanLineView {
  loanId: string;
  mode: AllocPlanLoanMode;
  amount: number | null;
  bps: number | null;
}

export interface AllocPlanView {
  id: string;
  name: string;
  isCurrent: boolean;
  sortOrder: number;
  leanPreset: LeanPreset;
  roundStep: number;
  priorityCapPct: number;
  trigger: AllocPlanTriggerView;
  fixed: AllocPlanFixedLineView[];
  kinds: AllocPlanKindLineView[];
  loans?: AllocPlanLoanLineView[]; // optional: absent in older fixtures; API responses always include it
}

export interface AllocPlansResponse {
  plans: AllocPlanView[];
}

export interface AllocPlanResponse {
  plan: AllocPlanView;
}

export interface AllocPlanInput {
  name: string;
  leanPreset?: LeanPreset;
  roundStep?: number;
  priorityCapPct?: number;
  sortOrder?: number;
  trigger?: {
    ruleId?: string | null;
    categoryId?: string | null;
    walletId?: string | null;
    dayOfMonth?: number | null;
  } | null;
  fixed?: {
    kindId?: string | null;
    walletId?: string | null;
    ruleId?: string | null;
    amount?: number | null;
  }[];
  kinds?: {
    targetType: AllocTargetType;
    targetId: string;
    targetBps: number;
    services?: { walletId: string; bps: number }[];
  }[];
  loans?: {
    loanId: string;
    mode: AllocPlanLoanMode;
    amount?: number | null;
    bps?: number | null;
  }[];
  /** Explicitly clear retired loan allocation lines once the owner has reviewed the plan. */
  clearLoanReview?: boolean;
}

export interface DistributionRowView {
  id: string;
  name: string;
  vnd: number;
  pending: number;
  pct: number;
  targetPct: number | null;
  gap: number | null;
}

export interface DistributionUnratedWalletView {
  walletId: string;
  name: string;
  currency: CurrencyCode;
}

export interface DistributionResponse {
  rows: DistributionRowView[];
  waitingToInvest: number;
  unrated: DistributionUnratedWalletView[];
  plan: { id: string; name: string } | null;
  waitingSuggestionId: string | null;
}

export interface BreakdownWalletRowView {
  walletId: string;
  name: string;
  vnd: number;
  pending: number;
  kindId?: string | null;
  kindName?: string | null;
}

export interface BreakdownAssetRowView {
  assetId: string | null;
  name: string;
  walletId: string;
  walletName: string;
  kindId: string | null;
  kindName: string | null;
  vnd: number;
  pending: number;
}

export interface BreakdownResponse {
  byWallet: BreakdownWalletRowView[];
  byAsset: BreakdownAssetRowView[];
}

export type AllocLoanSummaryItem =
  | {
      kind: 'interest';
      loanId: string;
      loanName: string;
      amount: number;
      short: number;
      depositBefore: string;
      noFund?: boolean;
    }
  | {
      kind: 'cover';
      walletId: string;
      walletName: string;
      amount: number;
      short: number;
      coverMonths: number;
      stressMicro: number;
      rateMicro: number;
    }
  | {
      kind: 'principal';
      loanId: string;
      loanName: string;
      amount: number;
      short: number;
      noFund?: boolean;
    }
  | { kind: 'assets'; amount: number };

export interface AllocLoanSummary {
  basis: 'payday' | 'estimate';
  income: number;
  incomeSource: 'actual' | 'average';
  items: AllocLoanSummaryItem[];
}

export interface SuggestRequest {
  amount: number;
  planId?: string;
  sourceWalletId?: string;
  locks?: Record<string, number>;
  basis?: 'payday' | 'estimate';
  paydayDate?: string;
}

export interface SuggestResponse extends Suggestion {
  plan: AllocPlanView;
  billsWindowEnd: string;
  loanSummary?: AllocLoanSummary | null; // optional: absent in older fixtures/clients
}

export type LoanAcceptReason = 'loan_interest' | 'loan_cover' | 'loan_principal';
export type AcceptLineReason = ReasonCode | LoanAcceptReason;

export interface AcceptLinePart {
  kindId: string | null;
  amount: number;
  lineId?: string | null;
  reason?: AcceptLineReason;
}

export interface AcceptLineInput {
  walletId: string;
  amount: number;
  parts: AcceptLinePart[];
}

export interface AcceptRequest {
  suggestionItemId?: string | null;
  amount: number;
  planId: string;
  sourceWalletId: string;
  lines: AcceptLineInput[];
}

export interface AcceptResponse {
  items: PlannedItemView[];
  created: number;
}
