import type {
  LoanFeeTier,
  LoanInterestSchedule,
  LoanPrincipalMode,
  LoanRateEntry,
  LoanState,
} from './contractLoan';
import type { LoanEndLump, ScheduleRow } from './contractLoanSchedule';
import type {
  PersonalActivityAction,
  PersonalActivityDetails,
  PersonalActivityOrigin,
} from './personalActivity';

export type ApiErrorCode =
  | 'SHARING_OFF'
  | 'UNAUTHENTICATED'
  | 'BAD_KEY'
  | 'TOO_MANY_KEYS'
  | 'PERSONAL_OFF'
  | 'BAD_INPUT'
  | 'TOO_LARGE'
  | 'NEEDS_AMOUNT'
  | 'NEEDS_REVIEW'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'LINK_DEAD'
  | 'VALIDATION'
  | 'ALREADY_HANDLED'
  | 'ALREADY_RESOLVED'
  | 'PERSON_PENDING'
  | 'PERSON_LEFT'
  | 'TRIP_ARCHIVED'
  | 'DAILY_LIMIT'
  | 'RATE_LIMITED'
  | 'LAST_IDENTITY'
  | 'MERGE_STALE'
  | 'FUND_SHORT'
  | 'RATING_LIMIT'
  | 'TRY_AGAIN'
  | 'ALREADY_WAITING'
  | 'ALREADY_CLAIMED'
  | 'ALREADY_HAVE_PENDING_CLAIM'
  | 'BOTH_SIGNED_IN'
  | 'PROPOSAL_PENDING'
  | 'CONFLICT'
  | 'DUPLICATE'
  | 'ZALO_TOKEN_INVALID'
  | 'IN_USE'
  | 'FIXED_CATEGORY'
  | 'DEFAULT_WALLET'
  | 'OVERSELL'
  | 'EVENT_OVERLAP'
  | 'TAG_TAKEN'
  | 'invalid_range'
  | 'limit_needs_end'
  | 'not_running'
  | 'event_stopped'
  | 'ALREADY_IMPORTED'
  | 'IMPORT_LIMIT'
  | 'NOT_IMPLEMENTED'
  | 'TEST_ITEM'
  | 'INTERNAL';

/** `POST /api/auth/zalo-mini`: the Zalo Mini App handshake (and, with `consent`, its sign-up). */
export type ZaloMiniRequest = {
  accessToken: string;
  consent?: true;
  profile?: { name: string; avatar: string | null };
};

export type ZaloMiniResponse =
  | { status: 'signed_in'; sessionToken: string }
  | { status: 'guest'; deviceId: string };

export type ActivityAction =
  | 'trip_created'
  | 'expense_added'
  | 'expense_edited'
  | 'expense_deleted'
  | 'expense_approved'
  | 'expense_rejected'
  | 'expense_disabled'
  | 'expense_enabled'
  | 'name_added'
  | 'name_approved'
  | 'name_merged'
  | 'person_unlinked'
  | 'person_removed'
  | 'person_left'
  | 'person_restored'
  | 'member_joined'
  | 'member_rejoined'
  | 'bank_submitted'
  | 'bank_approved'
  | 'bank_rejected'
  | 'bank_set'
  | 'bank_removed'
  | 'payment_recorded'
  | 'payment_confirmed'
  | 'payment_not_arrived'
  | 'payment_arrived'
  | 'payment_revised'
  | 'payment_disabled'
  | 'payment_enabled'
  | 'links_regenerated'
  | 'trip_archived'
  | 'trip_unarchived'
  | 'trip_delete_scheduled'
  | 'trip_delete_cancelled'
  | 'fewest_changed'
  | 'round_transfers_changed'
  | 'membership_requested'
  | 'membership_approved'
  | 'membership_rejected'
  | 'admin_promoted'
  | 'admin_demoted'
  | 'expense_rolled_back'
  | 'income_added'
  | 'income_edited'
  | 'income_disabled'
  | 'income_enabled'
  | 'income_rolled_back'
  | 'ratings_changed'
  | 'theme_changed'
  | 'merge_proposed'
  | 'merge_proposal_accepted'
  | 'merge_proposal_declined'
  | 'multi_currency_changed'
  | 'group_renamed';

import type { Gender, SplitMode, SportParticipantEntry, SportRule } from './split';
import type { Balances, ExpenseStatus, PaymentStatus } from './balances';
import type { Transfer } from './transfers';
import type { ActorKind } from './permissions';
import type { MatchReason, NameCandidate } from './names';
import type { IncomeStatus } from './fund';
import type { PersonKey } from './people';
import type { MergePlan } from './mergePlan';
import type { ThemeId } from './themes';
import type { CurrencyCode } from './currency';
import type { PersonalEntryType } from './wallets';
import type { GroupRow } from './groupShares';
import type { WalletOverride } from './visibility';
import type { BudgetDef, BudgetPeriodKind, BudgetTarget } from './budgets';
import type { CountedSpendRow } from './reports';
import type { EventDef } from './events';

export type AuthProvider = 'google' | 'zalo';

export interface MeUserView {
  id: string;
  email: string | null;
  name: string;
  gender?: Gender | null;
  avatarUrl?: string | null;
  theme?: ThemeId | null;
  consentAt: string | null;
  deleteAfter?: string | null;
  providers: AuthProvider[];
  /** The name on the linked Zalo login, when one is linked. */
  zaloName?: string | null;
}

export interface IncomingMergeRequest {
  id: string;
  provider: AuthProvider;
  expiresAt: string;
  survivor: { name: string; avatarUrl: string | null; email: string | null; providers: AuthProvider[] };
  /** Active memberships of each account. */
  groups: { survivor: number; merged: number };
  released: { provider: AuthProvider; email: string | null }[];
  /** True when the account being merged away has any Spending Book wallets or transactions. */
  hasPersonalData?: boolean;
}

export interface OutgoingMergeRequest {
  id: string;
  provider: AuthProvider;
  status: 'pending' | 'accepted' | 'declined';
  expiresAt: string;
  /** The other account's CoinCrew name when the request was made. */
  otherName?: string;
  /** The verified login: the Zalo name, or the Google email. */
  identityLabel?: string;
}

export interface JoiningMergeRequest {
  id: string;
  expiresAt: string;
  zalo: { name: string; avatarUrl: string | null };
  /** Groups the Zalo account is an active member of; empty for a brand-new account. */
  groups: { tripId: string; name: string }[];
  /** Groups both accounts are in: their two people become one. */
  collapsing: { tripId: string; name: string; zaloPersonName: string; yourPersonName: string }[];
  /** Payments this Zalo account marked to a guest while waiting: accepting confirms them. */
  autoConfirm?: { paymentId: string; tripName: string; toName: string; amount: number }[];
}

export interface ClaimStatus {
  id: string;
  tripId: string;
  participantId: string;
  name: string;
  expiresAt: string;
}

export interface MeResponse {
  user: MeUserView | null;
  /** False when ZALO_APP_ID or ZALO_APP_SECRET is missing. */
  signIn: { zalo: boolean };
  /** Both empty when signed out. */
  mergeRequests: {
    incoming: IncomingMergeRequest[];
    outgoing: OutgoingMergeRequest[];
    joining?: JoiningMergeRequest[];
    claim?: ClaimStatus | null;
  };
  /** Present and true only when the personal area is switched on for this user. */
  personalArea?: boolean;
  /** Sent only with the personal area on, to who may import pictures. `check` also checks amounts. */
  pictureImport?: 'check' | 'on';
}

export interface ExpenseHistoryItem {
  id: string;
  description: string;
  categoryKey?: string | null;
  note?: string | null;
  amount: number;
  spentOn: string;
  payerId: string;
  mode: SplitMode;
  createdById: string;
  createdAt: string;
  /** `inputValue: null` is a blank (automatic) box. */
  shares: { participantId: string; amount: number; inputValue: number | null }[];
  meta?: ExpenseMeta | null;
}

export type GroupPreset = 'trip' | 'sport' | 'direct';
/** Someone with an account who shared a trip with the caller (`GET /api/me/people`). */
export interface RecentPerson {
  userId: string;
  /** Their name in the most recent shared trip. */
  name: string;
  /** Up to two shared trip names, newest first. */
  trips: string[];
}

export interface PersonView {
  id: string; name: string; status: 'active' | 'pending' | 'left'; isMember: boolean; bank: 'none' | 'pending' | 'approved';
  /** The person who created the trip. Left out by an older server. */
  isOrganiser?: boolean;
  isAdmin?: boolean;
  /** Tied to a Zalo account (never the id itself). Left out by an older server. */
  zaloLinked?: boolean;
  /** A guest's current account (the approved one, else the one waiting). Sent only to members and to that guest. */
  bankAccount?: { bankName: string; accountNumberMasked: string; holderName: string };
  gender?: Gender | null;
  avatarUrl?: string | null;
}

export interface SportCourtSlot {
  courtName: string;
  timeRange: string;
}

export interface SportLocationSnapshot {
  locationId?: string | null;
  name: string;
  address: string;
  phone?: string | null;
  mapUrl?: string | null;
}

export interface TripLocationView {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  mapUrl: string | null;
  notes: string | null;
}

export interface ExpenseSportMeta {
  court: number;
  shuttlecocks: { qty: number; unitPrice: number }[];
  extra: number;
  rule: SportRule;
  entries: SportParticipantEntry[];
  maleSlotRate: number;
  femaleSlotRate: number;
  planning?: boolean;
  location?: SportLocationSnapshot | null;
  courtSlots?: SportCourtSlot[];
  bookingCode?: string | null;
  totalDuration?: string | null;
  bookingImageDataUrl?: string | null;
}

export type ForeignCurrencyCode = Exclude<CurrencyCode, 'VND'>;
export type FxRateMode = 'rate' | 'total';
export type FxRateSource = 'online' | 'group' | 'manual' | 'last';

export interface EntryFx {
  currency: CurrencyCode;
  amount: number;
  rate: number;
  rateMode: FxRateMode;
  rateSource: FxRateSource;
}

export interface FxLastRatesResponse {
  to: CurrencyCode;
  used: CurrencyCode[];
  rates: Record<string, { rate: number; at: string }>;
}

export interface PairRateResponse {
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number | null;
  fetchedAt: string | null;
  source: 'online' | 'unavailable';
  stale: boolean;
}

export interface ExpenseFxShare {
  participantId: string;
  amount: number;
  inputValue?: number | null;
}

export interface ExpenseFxMeta {
  currency: ForeignCurrencyCode;
  amount: number;
  rate: number;
  rateMode: FxRateMode;
  rateSource?: FxRateSource;
  shares: ExpenseFxShare[];
}

export interface TripFxRateEntry {
  rate: number;
  updatedAt: string;
  updatedByName: string;
}

export interface TripFxContext {
  lastCurrency: CurrencyCode;
  rates: Record<string, TripFxRateEntry>;
}

export interface ExchangeRateResponse {
  currency: ForeignCurrencyCode;
  rate: number | null;
  fetchedAt: string | null;
  source: 'online' | 'unavailable';
  stale: boolean;
}

export interface ExpenseMeta {
  sport?: ExpenseSportMeta;
  /** The whole expense came out of the group fund: no shares, and it stays off the personal ledger. */
  paidFromFund?: boolean;
  fx?: ExpenseFxMeta;
}

export interface ExpenseView {
  id: string; description: string; amount: number; spentOn: string; payerId: string; mode: SplitMode;
  status: ExpenseStatus; rejectReason: string | null; disabledByName: string | null; createdById: string;
  /** Set by the snapshot; the merged feed sorts by it. */
  createdAt?: string;
  /** `inputValue: null` is a blank (automatic) box. */
  shares: { participantId: string; amount: number; inputValue: number | null }[];
  meta?: ExpenseMeta | null;
  rootId?: string;
  history?: ExpenseHistoryItem[];
  /** Fixed danh mục key (#140). Always sent by the server; optional so older cached views still type. */
  categoryKey?: string | null;
  /** Nội dung, separate from the title (`description`). Always sent by the server. */
  note?: string | null;
}

export interface IncomeHistoryItem {
  id: string; amount: number; spentOn: string; description: string;
  /** Who wrote this version. */
  createdById: string;
  createdAt: string;
}

export interface IncomeView {
  id: string; rootId: string; amount: number; spentOn: string; description: string;
  /** The admin who first added it. */
  addedById: string;
  /** Who wrote the latest version. */
  createdById: string;
  createdAt: string;
  status: IncomeStatus;
  disabledByName: string | null;
  meta: { category: string | null };
  /** Older versions, newest first. */
  history: IncomeHistoryItem[];
}

export type PaidBy = 'self' | 'friend';

export interface PaymentView {
  id: string; fromId: string; toId: string; amountClaimed: number; amountConfirmed: number | null;
  status: PaymentStatus; notArrived: boolean; createdAt: string;
  /** The payment's calendar day (the payer's local day; older payments: the UTC day). */
  spentOn?: string;
  disabledByName: string | null;
  /** The part of a People settlement that runs against the money handed over: no cash moved in this group. */
  throughPeople?: boolean;
  expenseId?: string;
  paidBy?: PaidBy;
  confirmedById?: string | null;
  claimPending?: true;
}
export type Approval =
  | { kind: 'expense'; expenseId: string }
  | { kind: 'name'; participantId: string; matches: (NameCandidate & { reason: MatchReason })[] }
  | { kind: 'bank'; bankId: string; participantId: string; bankName: string; accountNumber: string; holderName: string }
  | { kind: 'payment'; paymentId: string }
  | { kind: 'expense_payments'; expenseId: string; paymentIds: string[] }
  | { kind: 'not_arrived'; paymentId: string }
  | { kind: 'membership'; requestId: string; participantId: string; userName: string; userEmail: string | null }
  | { kind: 'proposal'; proposalId: string; guestPid: string; intoPid: string | null; targetUserName: string | null; requestedByName: string };

export interface RatingsView {
  enabled: boolean;
  /** Total stars received per active participantId. */
  totalStars: Record<string, number>;
  /** Max stars each signed-in member can allocate (RATING_STAR_MULTIPLIER * activeCount). */
  maxStars: number;
  /** Caller's own allocations (targetParticipantId -> stars). Empty object for guests/viewers. */
  myAllocations: Record<string, number>;
}
export interface TripView {
  trip: { id: string; name: string; currency: 'VND'; multiCurrency?: boolean; fewestTransfers: boolean; roundTransfers?: boolean; archived: boolean; deleteAfter?: string | null; version: number; total: number; preset?: GroupPreset; defaultLang?: 'en' | 'vi'; ratingsEnabled?: boolean; theme?: ThemeId | null };
  me: {
    kind: ActorKind;
    participantId: string | null;
    participantPending: boolean;
    isOrganiser: boolean;
    isAdmin?: boolean;
    /** True when the signed-in non-member has a membership claim waiting in this group. Left out otherwise. */
    hasPendingMembershipRequest?: boolean;
  };
  people: PersonView[];
  balances: Balances;
  suggestions: Transfer[];
  expenses: ExpenseView[];
  payments: PaymentView[];
  myBalance: { now: number; beforePayments: number; ifPendingApproved: number | null; waitingConfirm: number } | null;
  /** Empty unless the actor is a member. */
  approvals: Approval[];
  /** Members only. */
  links: { group: string; view: string } | null;
  /** Sport groups only; null otherwise. Left out by an older server: read it as null. */
  fund?: { balance: number; added: number; spent: number; incomes: IncomeView[] } | null;
  /** Sport groups only; null otherwise. Left out by an older server: read it as null. */
  ratings?: RatingsView | null;
  locations?: TripLocationView[];
  aiBookingExtract?: boolean;
  aiBookingAsk?: boolean;
  fxContext?: TripFxContext;
}
export interface TripListItem { id: string; name: string; archived: boolean; deleteAfter?: string | null; myBalance: number; preset?: GroupPreset }
export interface ActivityItem {
  id: string; action: ActivityAction; actorName: string | null; deviceShort: string | null;
  details: Record<string, unknown>; createdAt: string;
}

export interface GroupActivityItem extends ActivityItem {
  tripId: string;
  tripName: string;
  /** 'direct' is my personal quick-expense ledger. */
  kind: 'group' | 'direct';
  /** Names for the participant ids in `details` (`fromId`, `toId`, `participantId`). */
  names: Record<string, string>;
}

export interface BookActivityItem {
  id: string;
  kind: 'book';
  action: PersonalActivityAction;
  origin: PersonalActivityOrigin;
  transactionId: string | null;
  batchRef: string | null;
  details: PersonalActivityDetails;
  deviceShort: string | null;
  createdAt: string;
  exists: boolean;
}

/** One line of `GET /api/me/activity`: an activity row from any of my groups, my quick ledger, or my Spending Book. */
export type MyActivityItem = GroupActivityItem | BookActivityItem;

export function isBookActivity(item: MyActivityItem): item is BookActivityItem {
  return item.kind === 'book';
}

export interface MyActivityPage {
  items: MyActivityItem[];
  /** Opaque cursor `<createdAt>~<id>` for `?before=`, or null on the last page. */
  next: string | null;
}

export interface PickerView {
  /** `zaloLinked`: tied to a Zalo account (never the id itself); left out by an older server. */
  people: { id: string; name: string; status: 'active' | 'pending'; isMember: boolean; zaloLinked?: boolean; lastUsedHere: boolean; activeElsewhere: string | null; slots?: number }[];
  myPick: string | null;
  /** The signed-in viewer when they are not a member here. Left out by an older server. */
  account?: { name: string; needsGender: boolean } | null;
  /** That viewer's own name in this group, if they left it. */
  myLeftName?: { id: string; name: string } | null;
  expense?: { id: string; payerId: string } | null;
  tripTheme?: ThemeId | null;
}

/** A place (group or the caller's Quick Expenses ledger) a person has a participant in. */
export interface MergeGroupRef { tripId: string; tripName: string; kind: 'group' | 'direct' }

/** One row of the person page's "Merge with…" picker. */
export interface MergeCandidate {
  key: PersonKey;
  name: string;
  nickname: string | null;
  avatarUrl: string | null;
  /** Only when the caller shares an active group with this user. */
  signIn: { provider: 'google' | 'zalo'; label: string } | null;
  groups: MergeGroupRef[];
  /** A likely duplicate of the person on the page (findSimilarNames). */
  similar: boolean;
  plan: MergePlan;
}

export type FeedbackType = 'bug' | 'idea' | 'other';

/** `POST /api/feedback`. Anonymous unless `contactMe`; `contactText` is only read for guests. */
export interface FeedbackRequest {
  message: string;
  type: FeedbackType | null;
  /** Route name such as `trip-expenses`, never a URL. */
  screen: string;
  device: 'phone' | 'desktop';
  lang: 'vi' | 'en';
  appVersion: string;
  contactMe: boolean;
  contactText?: string;
}

export type UserNotificationSettings = {
  transactionCrud: boolean;
  loanReminders: boolean;
  monthlyNotice: boolean;
  depositReminders?: boolean;
  depositReminderDays?: number;
};

export type PushLeadMinutes = 15 | 30 | 60 | 120;

export interface PushDeviceSettings {
  newSession: boolean;
  sessionReminder: boolean;
  reminderLeadMinutes: PushLeadMinutes;
  expenseNew: boolean;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type WalletKind = 'everyday' | 'investment' | 'saving';

export interface WalletSavingGoal {
  targetAmount: number;
  /** Null: no date, so the goal refills whenever money is taken out. */
  targetDate: string | null;
  /** A dated goal that was full once. It stays true after the money is spent. */
  reached: boolean;
  /** Wallet balance plus active term deposits, in the wallet's currency. */
  saved: number;
}

export interface WalletSavingGoalInput {
  targetAmount: number;
  targetDate: string | null;
  /** Starts the goal again even when the amount and date are the same. */
  restart?: true;
}

export interface WalletView {
  id: string;
  name: string;
  currency: CurrencyCode;
  balance: number;
  isDefault: boolean;
}

export interface WalletDetailView extends WalletView {
  kind: WalletKind;
  startAmount: number;
  startDate: string;
  startCostVnd: number | null;
  vndValue: number | null;
  icon: string | null;
  sortOrder: number;
  archived: boolean;
  entryCount: number;
  excludeFromReports?: boolean;
  /** Bank this wallet is linked to (#118), e.g. 'VCB'. */
  linkedBankCode?: string | null;
  /** Saving target for a `saving` wallet (#123 §18.1). Always sent by the API; optional so older fixtures still type. */
  savingGoal?: WalletSavingGoal | null;
}

export interface WalletsResponse {
  wallets: WalletView[];
}

export interface WalletDetailsResponse {
  wallets: WalletDetailView[];
}

export interface CreateWalletInput {
  name: string;
  startAmount: number;
  currency?: CurrencyCode;
  kind?: WalletKind;
  startDate?: string;
  startCostVnd?: number | null;
  icon?: string | null;
  excludeFromReports?: boolean;
  linkedBankCode?: string | null;
  savingGoal?: WalletSavingGoalInput | null;
}

export interface UpdateWalletInput {
  name?: string;
  startAmount?: number;
  startDate?: string;
  startCostVnd?: number | null;
  icon?: string | null;
  archived?: boolean;
  isDefault?: true;
  kind?: WalletKind;
  currency?: CurrencyCode;
  excludeFromReports?: boolean;
  linkedBankCode?: string | null;
  savingGoal?: WalletSavingGoalInput | null;
}

export interface CreateWalletResponse {
  wallet: WalletView;
}

export interface WalletDetailResponse {
  wallet: WalletDetailView;
}

export interface PersonalSummary {
  totalVnd: number;
  cashVnd?: number;
  approximate: boolean;
  perCurrency: { currency: CurrencyCode; balance: number }[];
  unratedWalletIds: string[];
  month: string;
  spent: { currency: CurrencyCode; amount: number }[];
  income: { currency: CurrencyCode; amount: number }[];
}

export interface CategoryView {
  id: string;
  parentId: string | null;
  type: 'expense' | 'income';
  name: string;
  icon: string;
  hidden: boolean;
  sortOrder: number;
  /** Starter key (`food`, `fees`…) for seeded categories, null for the owner's own. Optional: older responses lack it. */
  starterKey?: string | null;
  /** Fixed built-in category key (`food`, `food-dining`…), null for custom categories. Optional: older responses lack it. */
  systemKey?: string | null;
  /** Per-wallet overrides of the kind default (#130). Optional: older responses lack it. */
  walletOverrides?: WalletOverride[];
}

export interface CategoriesResponse {
  categories: CategoryView[];
  recentIds: string[];
}

export interface TagView {
  id: string;
  name: string;
  useCount: number;
}

export type EntryInput =
  | {
      type: 'expense' | 'income';
      walletId: string;
      amount: number;
      categoryId: string;
      date: string;
      time?: string | null;
      note?: string | null;
      tags?: string[];
      excludeFromReports?: boolean;
      fx?: EntryFx | null;
      requestId?: string;
      loanAllocation?: import('./loanExpense').LoanExpenseAllocation | null;
      previousLoanRevision?: number;
      previousBaselinePrincipal?: number;
    }
  | {
      type: 'transfer';
      fromWalletId: string;
      toWalletId: string;
      amountSent: number;
      amountReceived?: number;
      requestId?: string;
      date: string;
      time?: string | null;
      note?: string | null;
      tags?: string[];
      excludeFromReports?: boolean;
    }
  | {
      type: 'buy' | 'sell';
      walletId: string;
      assetId: string;
      quantity: number;
      amount: number;
      /** Wallet the cash comes from (buy) or goes to (sell). null = this wallet's own cash; omitted = own cash on create, unchanged on edit. */
      cashWalletId?: string | null;
      requestId?: string;
      date: string;
      time?: string | null;
      note?: string | null;
      tags?: string[];
    };

export interface LinkedEntryRef {
  id: string;
  walletId: string;
  type: 'buy' | 'sell' | 'deposit';
  assetId: string | null;
}

export interface EntryView {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  amount: number;
  /** Reportable portion of a linked loan expense in VND, including zero. */
  reportAmount?: number;
  currency: CurrencyCode;
  categoryId: string | null;
  assetId?: string | null;
  quantity?: number | null;
  transferId: string | null;
  counterpartWalletId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  tags: string[];
  excludeFromReports: boolean;
  source: 'manual' | 'adjustment' | 'recurring' | 'capture' | 'allocation' | 'import_sheet';
  ruleId?: string | null;
  beforeStart: boolean;
  createdAt: string;
  fx?: EntryFx;
  loanAllocation?: import('./loanExpense').LoanExpenseAllocationView;
  /** On a buy, sale or deposit row: the other wallet, when cash moved to or from one. */
  cashWalletId?: string | null;
  /** On a hidden movement: the entry it belongs to. */
  linkedEntry?: LinkedEntryRef;
  /** On a row a term deposit recorded. */
  deposit?: DepositRef;
}

export interface DepositRef {
  part: 'opening' | 'principal' | 'interest';
  /** The deposit's id; the first payment carries none. */
  id?: string;
}

export interface EntriesResponse {
  entries: EntryView[];
  /** Deletion can return a token to restore the original loan allocation and funding. */
  restoreToken?: string;
}

export interface PersonRow {
  kind: 'person';
  id: string;
  tripId: string;
  date: string;
  share: number;
  total: number;
  note: string;
  people: string[];
  walletId: string;
  currency: 'VND';
  createdAt: string;
}

/** `interest` is set only by `foldDepositReturns`: the interest shown on a returned principal's row. */
export type ListRow = { kind: 'entry'; entry: EntryView; interest?: EntryView } | PersonRow;

export interface ListQuery {
  month?: string;
  from?: string;
  to?: string;
  walletId?: string;
  categoryId?: string;
  assetId?: string;
  tagId?: string;
  type?: 'expense' | 'income' | 'transfer' | 'person' | 'trade';
  tripId?: string;
  groups?: 'show' | 'hide';
  q?: string;
  rule?: string;
  /** "Giao dịch gần đây": the newest activity across all months, at most this many of each kind (1–20). */
  recent?: number;
}

export interface ListResponse {
  rows: ListRow[];
  totals: { currency: CurrencyCode; spent: number; income: number }[];
  /** Present only when the request asks for group rows (`groups=show`); Part 2's screens opt in. */
  groupRows?: GroupRow[];
}

export interface AssetView {
  id: string;
  name: string;
  unit: string;
  groupName: string;
  decimals: number;
  icon?: string | null;
  hidden: boolean;
  sortOrder: number;
  entryCount: number;
  /** Per-wallet overrides (#130). Optional: older responses lack it. */
  walletOverrides?: WalletOverride[];
}

export interface AssetsResponse {
  assets: AssetView[];
}

export interface HoldingView {
  walletId: string;
  assetId: string;
  quantity: number;
  cost: number;
  costVnd: number | null;
}

export interface HoldingsResponse {
  holdings: HoldingView[];
}

export interface SyncEntryRow {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  amount: number;
  /** Reportable portion of a linked loan expense in VND, including zero. */
  reportAmount?: number;
  categoryId: string | null;
  assetId: string | null;
  quantity: number | null;
  transferId: string | null;
  counterpartWalletId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  tagIds: string[];
  excludeFromReports: boolean;
  createdAt: string;
  syncVersion: number;
  /** Set when known; older sync rows omit it and infer 'recurring' from ruleId. */
  source?: EntryView['source'];
  /** Set only on rows a recurring rule recorded. */
  ruleId?: string | null;
  fx?: EntryFx;
  /** Set on a hidden transfer leg: the id of the buy, sale or deposit it belongs to. */
  parentId?: string;
  deposit?: DepositRef;
}

export interface SyncLedgerRow {
  id: string;
  tripId: string;
  date: string;
  share: number;
  total: number;
  note: string;
  people: string[];
  createdAt: string;
}

export interface SyncCursor {
  v: number;
  id: string;
}

export interface SyncResponse {
  depositMarks?: boolean;
  status: 'current' | 'delta' | 'reset';
  epoch: string;
  version: number;
  entries: SyncEntryRow[];
  removedIds: string[];
  cursor: SyncCursor | null;
  ledger: { version: number; rows: SyncLedgerRow[] } | null;
  groups?: { key: string; rows: GroupRow[] } | null;
}

export type BudgetView = BudgetDef;

export interface BudgetsResponse {
  budgets: BudgetView[];
}

export interface BudgetResponse {
  budget: BudgetView;
}

export interface CreateBudgetInput {
  name?: string;
  target: BudgetTarget;
  currency: CurrencyCode;
  amount: number;
  periodKind: BudgetPeriodKind;
  monthStartDay?: number;
  from?: string;
  to?: string;
  excludedWalletIds: string[];
  today: string;
}

export interface UpdateBudgetInput {
  name?: string;
  amount?: number;
  excludedWalletIds?: string[];
  dismissSuggestion?: boolean;
  today: string;
}

export interface BudgetsProgressResponse {
  rows: CountedSpendRow[];
}

import type { RecurringDraft, RecurringSchedule } from './recurring';

export interface RecurringRuleView {
  id: string;
  draft: RecurringDraft;
  schedule: RecurringSchedule;
  askMe: boolean;
  status: 'active' | 'paused' | 'ended';
  pausedReason:
    | 'checkin'
    | 'waiting'
    | 'missing_wallet'
    | 'missing_category'
    | 'missing_asset'
    | 'manual'
    | null;
  nextDueOn: string | null;
  lastConfirmedOn: string;
}

export type PlannedKind =
  | 'recurring_occurrence'
  | 'recurring_checkin'
  | 'recurring_paused'
  | 'rule_suggestion'
  | 'alloc_suggestion'
  | 'alloc_transfer';

export interface PlannedItemView {
  id: string;
  kind: PlannedKind | string;
  ruleId: string | null;
  dueOn: string;
  draft: RecurringDraft | null;
  status: 'waiting' | 'confirmed' | 'skipped' | 'dismissed';
  meta: Record<string, unknown> | null;
  createdOn: string;
}

export interface RecurringRuleInput {
  draft: RecurringDraft;
  schedule: RecurringSchedule;
  askMe?: boolean;
}

export interface RecurringRulesResponse {
  rules: RecurringRuleView[];
}

export interface RecurringRuleResponse {
  rule: RecurringRuleView;
}

export interface PlannedItemsResponse {
  items: PlannedItemView[];
}

export interface ConfirmPlannedInput {
  entry?: EntryInput;
}

export interface EventView extends EventDef {
  createdAt: string;
  tagName: string | null;
  /** The end date planned before Dừng (null when the event had no end); restored by Tiếp tục. Null while running. */
  plannedEnd?: string | null;
}

export interface EventsResponse {
  events: EventView[];
}

export interface EventRowsResponse {
  rows: CountedSpendRow[];
}

export interface EventRowsBatchResponse {
  rows: Record<string, CountedSpendRow[]>;
}

export interface EventLimitInput {
  amount: number;
  currency: CurrencyCode;
}

export interface CreateEventInput {
  name: string;
  start?: string;
  end?: string | null;
  countsFrom?: string;
  groupIds: string[];
  limit?: EventLimitInput;
  today: string;
}

export interface UpdateEventInput {
  name?: string;
  start?: string;
  end?: string | null;
  countsFrom?: string;
  groupIds?: string[];
  limit?: EventLimitInput | null;
  today: string;
}

export interface EventExisting {
  own: { count: number; totals: { currency: CurrencyCode; amount: number }[] };
  shares: { count: number; total: number };
  ownIds?: string[];
  shareRootIds?: string[];
}

export interface EventSavedResponse {
  event: EventView;
  existing: EventExisting;
}

export interface ApplyEventExistingInput {
  tag: boolean;
  ownIds?: string[];
  shareRootIds?: string[];
}

export interface CaptureDraft {
  type: 'expense' | 'income' | 'transfer' | 'buy' | 'sell' | null;
  amount: number | null;
  currency: string | null;
  walletId: string | null;
  categoryId: string | null;
  merchant: string | null;
  occurredAt: string;
  note: null;
  tags: string[];
  /** Transfer destination wallet (sheet imports). */
  toWalletId?: string | null;
  /** Asset for buy/sell (sheet imports). */
  assetId?: string | null;
  /** Asset quantity in the asset's smallest unit (per `decimals`). */
  quantity?: number | null;
  /** HH:MM from the sheet, when given. */
  time?: string | null;
}

export interface CaptureSheetNames {
  wallet: string | null;
  toWallet: string | null;
  category: string | null;
  asset: string | null;
  quantity?: string | null;
}

export interface CaptureRead {
  amount: number | null;
  direction: 'out' | 'in' | null;
  merchant: string | null;
  occurredAt: string | null;
}

export interface CaptureMeta {
  source: string;
  templateId: string | null;
  trusted: boolean;
  explicitFields: boolean;
  notPayment: boolean;
  accountLast4: string | null;
  balance: number | null;
  merchantKey: string | null;
  clue: { total: number; categoryId: string; byBucket: boolean } | null;
  needsAmount: boolean;
  test?: true;
  /** Filled in by the hourly AI reading (#121 §5); never makes the item trusted. */
  ai?: true;
  read?: CaptureRead;
  importId?: string;
  /** The bank's words of a line read from a picture; removed with the line. */
  bankWords?: string;
  /** ISO timestamp when `bankWords` expires and must stop being displayed. */
  bankWordsUntil?: string;
  /** Confirming puts the entry on the "Other, to update" list. */
  toUpdate?: true;
  warnings?: ImportWarning[];
  sheet?: CaptureSheetNames;
}

import type { DupCandidate } from './capture/match';

export interface InboxFlagSummary {
  amount: number;
  currency: string;
  title: string | null;
  at: string | null;
  walletName: string | null;
  groupName: string | null;
}

export interface InboxFlagView {
  kind: DupCandidate['kind'];
  id: string;
  summary?: InboxFlagSummary | null;
  /** True when the item is transfer/buy/sell and the matched transaction is expense/income. */
  conflict?: boolean;
}

export type InboxItemView = PlannedItemView & {
  capture: {
    draft: CaptureDraft;
    meta: CaptureMeta;
    hasRaw: boolean;
    flags: InboxFlagView[];
    looksFine: boolean;
  } | null;
  waitingDays: number;
};

export interface InboxResponse {
  days: { date: string; items: InboxItemView[]; fineCount: number }[];
  dismissed: InboxItemView[];
  notPayment: InboxItemView[];
  oldestWaitingDays: number;
  /** Import groups among waiting items (always sent by the server; optional so older fixtures still type-check). */
  imports?: InboxImportGroup[];
}

export interface InboxImportGroup {
  id: string;
  provider: 'gemini' | 'sheet';
  kind?: 'pictures' | 'video' | 'receipt' | 'statement';
  bank?: string;
  firstDate: string | null;
  lastDate: string | null;
  waiting: number;
  fineCount: number;
  duplicateCount: number;
  tags: string[];
}

export interface BatchConfirmInput {
  ids: string[];
}

export interface BatchConfirmResult {
  results: { id: string; ok: boolean; code?: string }[];
}

export interface BatchDismissInput {
  ids: string[];
  /** Only "skip duplicates" is batched; "not a payment" learns per item on the single route. */
  reason?: 'duplicate';
}

export interface BatchDismissResult {
  dismissed: string[];
  failed: string[];
}

export interface AllocConfirmBatchInput {
  confirmIds: string[];
  skipIds: string[];
}

export interface AllocConfirmBatchResult {
  confirmed: string[];
  skipped: string[];
  failed: string[];
}

export interface LearnedResponse {
  templates: {
    id: string;
    source: string;
    kind: 'payment' | 'incoming' | 'not_payment';
    uses: number;
    trusted: boolean;
    lastUsedAt: string;
  }[];
  accounts: {
    source: string;
    last4: string;
    walletId: string;
  }[];
  merchants: {
    merchantKey: string;
    categoryId: string | null;
    walletId: string | null;
    count: number;
  }[];
}

export type LoanPaidBy = 'owner' | 'other';

export interface ContractLoanRateView extends LoanRateEntry {
  id: string;
}

export interface ContractLoanFigureView {
  id: string;
  date: string;
  principalLeft: number;
  interestDue: number | null;
}

export interface ContractLoanPaymentView {
  id: string;
  date: string;
  part: 'principal' | 'interest' | 'fee';
  amount: number;
  transactionId: string | null;
  source: 'wallet' | 'other';
  createdAt: string;
}

export interface ContractLoanDisbursementView {
  id: string;
  date: string;
  amount: number;
  transactionId: string | null;
  createdAt: string;
}

export interface ContractLoanUpcomingItem {
  kind: 'interest';
  date: string;
  amount: number;
}

export interface LoanChange {
  nextInterest: [number, number];
  endDate: [string | null, string | null];
  coverShort: [number, number];
}

export interface ContractLoanInput {
  name: string;
  lender?: string;
  principal: number;
  startDate: string;
  endDate: string;
  interest: LoanInterestSchedule;
  principalMode?: LoanPrincipalMode;
  graceEnd?: string | null;
  shortenOnPrepay?: boolean;
  dayCount?: 'skip_first' | 'skip_last';
  feeFreePerYear?: number;
  minPrepay?: number;
  minPrincipalPerYear?: number;
  paidBy?: LoanPaidBy;
  fundWalletId?: string | null;
  rates?: LoanRateEntry[];
  fees?: LoanFeeTier[];
}

export interface ContractLoanBase {
  id: string;
  reservationId?: string | null;
  name: string;
  lender: string;
  principal: number;
  totalDisbursed: number;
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
  archivedAt: string | null;
  rates: ContractLoanRateView[];
  fees: LoanFeeTier[];
  figures: ContractLoanFigureView[];
  state: LoanState;
  createdAt: string;
  updatedAt: string;
}

export interface ContractLoanView extends ContractLoanBase {
  upcoming: ContractLoanUpcomingItem[];
  schedule: ScheduleRow[];
  payments: ContractLoanPaymentView[];
  disbursements: ContractLoanDisbursementView[];
  endLump: LoanEndLump | null;
}

export interface ContractLoansResponse {
  loans: ContractLoanBase[];
}

export interface ContractLoanResponse {
  loan: ContractLoanView;
}

export interface ContractLoanRateInput {
  fromDate: string;
  partAMicro: number;
  partBMicro: number;
}

export interface ContractLoanRateResponse {
  rate: ContractLoanRateView;
  loan: ContractLoanView;
  change: LoanChange;
}

export interface ContractLoanFigureInput {
  date: string;
  principalLeft: number;
  interestDue?: number | null;
}

export interface ContractLoanFigureResponse {
  figure: ContractLoanFigureView;
  loan: ContractLoanView;
  change: LoanChange;
}

export type ImportRowType = 'expense' | 'income' | 'transfer' | 'buy' | 'sell';

export type ImportWarning = 'reference_mangled';

export interface ImportRow {
  line: number;
  date: string;
  time: string | null;
  type: ImportRowType;
  amount: number;
  currency: string;
  wallet: string | null;
  toWallet: string | null;
  category: string | null;
  description: string | null;
  asset: string | null;
  quantity: string | null;
  reference: string | null;
  warnings: ImportWarning[];
}
export interface ContractLoanFigureDeleteResponse {
  ok: true;
  loan: ContractLoanView;
  change: LoanChange;
}

export type ContractLoanPaymentPart = 'principal' | 'interest' | 'fee';
export type ContractLoanPaymentSource = 'wallet' | 'other';

export interface ContractLoanPaymentInput {
  part: ContractLoanPaymentPart;
  amount: number;
  date: string;
  source: ContractLoanPaymentSource;
  walletId?: string;
  categoryId?: string;
  excludeFromReports?: boolean;
  tags?: string[];
  note?: string;
}

export interface ContractLoanPaymentResponse {
  payment: ContractLoanPaymentView;
  entry: EntryView | null;
  loan: ContractLoanView;
}

export interface ContractLoanPaymentDeleteResponse {
  ok: true;
  loan: ContractLoanView;
}

export interface ContractLoanDisbursementInput {
  date: string;
  amount: number;
  walletId: string;
  note?: string | null;
}

export interface ContractLoanDisbursementResponse {
  disbursement: ContractLoanDisbursementView;
  entry: EntryView;
  loan: ContractLoanView;
}

export interface ContractLoanDisbursementDeleteResponse {
  loan: ContractLoanView;
}

export interface ContractLoanPartDefault {
  categoryId: string | null;
  excludeFromReports: boolean;
  tags: string[];
}

export interface ContractLoanPartDefaultsResponse {
  contractTagId: string | null;
  principal: ContractLoanPartDefault;
  interest: ContractLoanPartDefault;
  fee: ContractLoanPartDefault;
}

export type TermDepositStatus = 'active' | 'matured' | 'closed_early';

export interface TermDepositInput {
  walletId: string;
  /** Wallet the cash comes from. null = this wallet's own cash; omitted = own cash on create, unchanged on edit. */
  cashWalletId?: string | null;
  amount: number;
  rateBps: number;
  startDate: string;
  endDate: string;
  note?: string | null;
  /** Tags of the opening transaction. In a patch, omission preserves them and [] removes them. */
  tags?: string[];
  /** Loan this deposit saves for. In a patch, null unlinks it and omission keeps the link. */
  loanId?: string | null;
  /** Loans this deposit saves for, in ticked order. When present, replaces all links; [] unlinks. */
  loans?: { loanId: string; amount?: number | null }[];
  requestId?: string;
}

export interface TermDepositCloseInput {
  date?: string;
  /** Actual interest paid by the bank, defaulting to zero. */
  interest?: number;
  requestId?: string;
}

export interface DepositReturnPart {
  walletId: string;
  date: string;
  currency: CurrencyCode;
  amount: number;
}

export interface TermDepositView extends Omit<TermDepositInput, 'loanId' | 'loans' | 'requestId'> {
  id: string;
  /** The API returns this field. Older cached deposits can omit it. */
  loanId?: string | null;
  /** Links to loans, in ticked order. Older cached deposits can omit it. */
  loanLinks?: { loanId: string; typedAmount: number | null; finalAmount: number | null }[];
  /** The API returns this field. Older cached deposits can omit it. */
  reservationId?: string | null;
  /** Used to detect edits or automatic maturity since the sheet opened. */
  updatedAt?: string;
  /** The actual principal return day for an early close. */
  returnedOn?: string | null;
  /** A return was changed separately or is missing. */
  returnChanged?: boolean;
  /** Preserve details added directly to the interest entry when correcting it. */
  returnAnnotated?: boolean;
  status: TermDepositStatus;
  interest: number;
  returnAmount: number;
  depositTxId: string;
  principalTxId: string | null;
  interestTxId: string | null;
  returnParts?: { principal: DepositReturnPart | null; interest: DepositReturnPart | null };
  closedAt: string | null;
}

export interface TermDepositsResponse {
  deposits: TermDepositView[];
}
