import type { ImportGroupPayment } from './picture/bankImportApi';
import type { DateOrder } from './import/dates';
import type { DupCandidate, ImportRow } from '@cc/core';

export interface CaptureKeyView {
  id: string;
  name: string;
  last4: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CaptureKeysResponse {
  keys: CaptureKeyView[];
}

export interface CaptureKeyCreated {
  key: CaptureKeyView;
  secret: string;
}

export interface CaptureSetupView {
  /** AI may read hard notifications. */
  consent: 'yes' | 'no' | null;
  /** Share masked samples with the team; absent from older servers, read it as `consent`. */
  samples?: 'yes' | 'no' | null;
  apps: string[];
  lastTestAt: string | null;
}

export interface CreditCheckView {
  show: boolean;
  reported: number | null;
  computed: number | null;
  reportedAt: string | null;
}

export interface ImportUnreadable {
  line: number;
  reason:
    | 'bad_date'
    | 'no_amount'
    | 'bad_amount'
    | 'unknown_type'
    | 'no_asset'
    | 'no_quantity'
    | 'bad_currency';
  value: string | null;
  text: string;
}

export type ImportField =
  | 'date'
  | 'time'
  | 'type'
  | 'amount'
  | 'currency'
  | 'wallet'
  | 'to_wallet'
  | 'category'
  | 'description'
  | 'asset'
  | 'quantity'
  | 'reference';

export interface ImportMapping {
  columns: Partial<Record<ImportField, number>>;
  amountStyle: 'signed' | 'in_out';
  inColumn?: number;
  outColumn?: number;
  numberStyle: 'vi' | 'en';
  dateOrder: DateOrder;
  walletForAll: string | null;
}

export interface ImportCheckInput {
  provider: 'gemini' | 'sheet';
  headerFingerprint: string;
  rows: ImportRow[];
}

export interface ImportCheckRowResult {
  line: number;
  status: 'new' | 'seen' | 'duplicate' | 'in_file_repeat';
  refKey: string;
  duplicateOf?: {
    kind: DupCandidate['kind'];
    id: string;
    conflict: boolean;
    line?: number;
  };
}

export interface ImportCheckResult {
  rows: ImportCheckRowResult[];
  unknown: {
    wallets: {
      name: string;
      nameKey: string;
      count: number;
      suggestedWalletId: string | null;
    }[];
    noWalletCount: number;
    transferNoDestination: {
      fromNameKey: string;
      count: number;
      suggestedWalletId: string | null;
    }[];
    categories: {
      name: string;
      nameKey: string;
      type: 'expense' | 'income';
      count: number;
      suggestedCategoryId: string | null;
    }[];
    assets: {
      name: string;
      count: number;
      suggestedAssetId: string | null;
    }[];
  };
  allowance: {
    userLeft: number;
    appLeft: number;
  };
}

export interface ImportMappingResponse {
  mapping: ImportMapping | null;
}

export type ImportStatus = 'sending' | 'done' | 'undoing' | 'undone';

export interface ImportView {
  kind?: 'pictures' | 'video';
  check?: { read: number; missing: number; waiting: number; keptUntil: string; removed: boolean; openPayments?: number };
  id: string;
  provider: 'gemini' | 'sheet';
  firstDate: string | null;
  lastDate: string | null;
  rowCount: number;
  sentCount: number;
  unreadableCount: number;
  status: ImportStatus;
  createdAt: string;
  waiting: number;
  confirmed: number;
}

export interface ImportCreateInput {
  provider: 'gemini' | 'sheet';
  headerFingerprint: string;
  rowsHash: string;
  rowCount: number;
  unreadableCount: number;
  firstDate: string | null;
  lastDate: string | null;
  mapping: ImportMapping | null;
}

export interface ImportWalletCreate {
  name: string;
  currency?: string;
  kind?: 'everyday' | 'investment';
}

export interface ImportCategoryCreate {
  name: string;
  type: 'expense' | 'income';
}

export interface ImportAssetCreate {
  name: string;
  unit: string;
  decimals: number;
  groupName: string;
}

export interface ImportAnswers {
  wallets: Record<string, string | { create: ImportWalletCreate }>;
  noWallet: string | null;
  transferDestinations: Record<string, string>;
  categories: Record<string, string | { create: ImportCategoryCreate }>;
  assets: Record<string, string | { create: ImportAssetCreate }>;
}

export interface ImportAssignInput {
  kind: 'wallet' | 'to_wallet' | 'category' | 'asset';
  nameKey: string;
  targetId: string;
}

export interface ImportAssignResult {
  updated: number;
}

export interface ImportRowsResult {
  sent: number;
  skippedSeen: number;
  import: ImportView;
}

export interface ImportUndoOversellWarning {
  assetName: string;
  date: string;
}

export interface ImportUndoPreview {
  confirmed: number;
  waiting: number;
  replaced: number;
  oversellWarnings: ImportUndoOversellWarning[];
}

export interface ImportDetailView extends ImportView {
  groupPayments?: ImportGroupPayment[];
  undoPreview: ImportUndoPreview;
}

export interface ImportUndoResult {
  /** Entries left in place because a later check corrected them again. */
  kept?: string[];
  done: boolean;
  removed: number;
  import: ImportView;
}

export interface ImportListResponse {
  imports: ImportView[];
}
