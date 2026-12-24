import type { LeanPreset } from './allocation';
import type { AllocTargetType } from './allocationHeld';
import type { ReasonCode, Suggestion } from './allocationSuggest';
import type {
  LoanFeeTier,
  LoanInterestSchedule,
  LoanPrincipalMode,
  LoanRateEntry,
  LoanState,
} from './contractLoan';
import type { LoanEndLump, ScheduleRow } from './contractLoanSchedule';
import type {
  AlreadySaved,
  PlannerMode,
  PlannerResult,
  PlannerSetting,
} from './contractLoanMonthly';
import type { DepositBill, DepositPairing } from './depositBills';
import type {
  PersonalActivityAction,
  PersonalActivityDetails,
  PersonalActivityOrigin,
} from './personalActivity';

export type ApiErrorCode =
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

import type { Gender, SplitEntry, SplitMode, SportParticipantEntry, SportRule } from './split';
import type { Balances, ExpenseStatus, PaymentStatus } from './balances';
import type { Transfer } from './transfers';
import type { ActorKind } from './permissions';
import type { MatchReason, NameCandidate } from './names';
import type { IncomeStatus } from './fund';
import type { PersonKey, PersonItem } from './people';
import type { MergePlan } from './mergePlan';
import type { ThemeId } from './themes';
import type { HistoryGap, HistoryLine, PairHistory } from './history';
import type { AttendanceLabel, AttendanceScore } from './attendance';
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
}

export interface UpdateProfileInput {
  name?: string;
  gender?: Gender | null;
  avatarUrl?: string | null;
  theme?: ThemeId | null;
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

export interface BankFields { bin: string; accountNumber: string; holderName: string }
/** The signed-in user's own saved bank details (GET /api/me/bank). */
export type MyBankResponse = BankFields;
/** A person to add when creating a trip: a plain name, or someone with an account from the recent-people list. */
/** `zaloSub`: a Zalo friend's id (1–64 chars, once per request); they become this person's member on sign-in. */
export type CreateTripPerson = { name: string; userId?: string; gender?: Gender | null; zaloSub?: string };
/** Plain strings are still accepted so an older open client keeps working. */
export interface CreateTripInput {
  name: string;
  myName?: string;
  myGender?: Gender | null;
  preset?: GroupPreset;
  people: (string | CreateTripPerson)[];
  myBank?: BankFields;
  defaultLang?: 'en' | 'vi';
  multiCurrency?: boolean;
}
/** Someone with an account who shared a trip with the caller (`GET /api/me/people`). */
export interface RecentPerson {
  userId: string;
  /** Their name in the most recent shared trip. */
  name: string;
  /** Up to two shared trip names, newest first. */
  trips: string[];
}

/** `GET /api/me/people/candidates`: someone from one of my groups, to pick into a quick expense with `POST /api/me/ledger/people`. */
export interface GroupPerson {
  /** Their participant id in `tripName`; signed-in people appear once, from their newest shared group. */
  participantId: string;
  name: string;
  userId: string | null;
  tripName: string;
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

export interface TripLocationInput {
  name: string;
  address: string;
  phone?: string | null;
  mapUrl?: string | null;
  notes?: string | null;
}

export interface ExtractedSportBooking {
  clubName: string | null;
  address: string | null;
  phone: string | null;
  date: string | null;
  bookingCode: string | null;
  totalDuration: string | null;
  totalAmount: number | null;
  courtSlots: SportCourtSlot[];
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

export interface ExpenseFxInput {
  currency: ForeignCurrencyCode;
  amount: number;
  rate: number;
  rateMode: FxRateMode;
  rateSource?: FxRateSource;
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
export interface IncomeInput {
  amount: number;
  /** YYYY-MM-DD */
  spentOn: string;
  /** 1–80 characters. */
  description: string;
  /** Reserved for categories; v1 accepts only null or leaving it out. */
  category?: null;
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
export interface PaymentMeta { expenseId: string; paidBy: PaidBy }
export interface SlotTile { gender: 'F' | 'M'; amount: number }
/** No row to pay. `claim` is set when a Zalo account waiting to join someone opened it: they owe nothing here. */
export interface ExpensePayNoRow {
  row: null;
  claim?: { name: string; expiresAt: string };
}

export interface ExpensePayView {
  expense: {
    id: string;
    description: string;
    spentOn: string;
    amount: number;
    fx?: { currency: ForeignCurrencyCode; amount: number; rate: number; rateMode?: FxRateMode; shareAmount: number };
  };
  payer: { id: string; name: string };
  row: { participantId: string; name: string; isMember: boolean; slots: number; share: number; remaining: number; tiles: SlotTile[] };
  viewer: PaidBy | 'claim';
  claim?: { name: string; expiresAt: string };
  paid: { paymentId: string; amount: number; status: PaymentStatus; paidBy: PaidBy; notArrived: boolean; claimPending?: true }[];
  pay: PayInfo | null;
}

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

export interface JoinResponse { participantId: string; rejoined: boolean }

/** `GET /api/links/:token`: resolves a shared group or view-only link and the caller's actor status for routing. */
export interface LinkResponse {
  tripId: string;
  tripName: string;
  access: 'group' | 'view';
  theme?: ThemeId | null;
  /** Whether the group is archived; left out by an older server. */
  archived?: boolean;
  /** Caller's actor status in this group so Join can route after one request; left out by an older server. */
  me?: {
    kind: ActorKind;
    participantId: string | null;
    participantPending: boolean;
  };
}

export interface ExpenseInput {
  /** 1–80 characters. */
  description: string;
  /** Fixed expense category key (from FIXED_CATEGORIES), or null to clear; omit on edit to keep. */
  categoryKey?: string | null;
  /** Optional note, trimmed, empty becomes null, max 500 characters; omit on edit to keep. */
  note?: string | null;
  amount: number;
  /** YYYY-MM-DD */
  spentOn: string;
  payerId: string;
  mode: SplitMode;
  entries: SplitEntry[];
  meta?: ExpenseMeta | null;
  fx?: ExpenseFxInput | null;
}

export type BankInput = BankFields & { consent: true };
export interface PayInfo {
  to: { id: string; name: string };
  /** What the actor currently owes `to` (0 when looking at your own details). */
  amount: number;
  bankState: 'ok' | 'none' | 'pending';
  bank: { bin: string; bankName: string; accountNumber: string; accountNumberMasked: string; holderName: string } | null;
  /** Transfer note for this payer → receiver pair; '' when looking at your own details. */
  refCode: string;
  /** VietQR string, only when bankState is 'ok' and someone else is paying. */
  payload: string | null;
  inFlight: PaymentView[];
}

export interface PersonSummary {
  key: PersonKey;
  name: string;
  nickname: string | null;
  userId: string | null;
  groupLabel: string | null;
  total: number;
  items: PersonItem[];
  /**
   * Settlements this person recorded ("I've paid") that the caller can confirm with
   * `POST /api/me/settlements/:sid/confirm`. `amount` is the settlement's net, always > 0;
   * `direction` says who it moves money to, from the caller's side.
   */
  waiting: PersonWaitingSettlement[];
  /**
   * Participants folded into this person by the caller's "same person" links (not the person's
   * own ledger row). Each can be split off with `DELETE /api/me/people/link/:participantId`.
   */
  linked: PersonLinkedEntry[];
}

export interface HistoryPlace {
  tripId: string;
  tripName: string;
  kind: 'group' | 'direct';
  /** 'own' = my ledger row for them; 'merged' = a ledger guest merged into them; 'theirs' = their ledger with me; 'group' otherwise. */
  source: 'own' | 'merged' | 'theirs' | 'group';
  /** The PersonItem amount (owner's view). */
  amount: number;
  /** The two-way lines with the person in this place; set for every place (groups too) in both modes. */
  history: PairHistory | null;
}

/** `GET /api/me/people/:key/history` (mode 'all') and `GET /api/me/trips/:tripId/people/:pid/history` (mode 'group'). */
export interface PersonHistoryView {
  /** Canonical. */
  key: PersonKey;
  name: string;
  mode: 'all' | 'group';
  /** Mode 'all': the person total; mode 'group': that place's amount. */
  total: number;
  /** Mode 'group': exactly one. */
  places: HistoryPlace[];
}

export interface PersonLinkedEntry {
  participantId: string;
  name: string;
  tripName: string;
  kind: 'group' | 'direct';
}

export interface PersonWaitingSettlement {
  settlementId: string;
  amount: number;
  direction: 'toOwner' | 'fromOwner';
}

/** `GET /api/me/people/summary`. `incomplete`: some groups were left out to stay within the query budget; ask again. */
export interface PeopleSummaryResponse {
  people: PersonSummary[];
  incomplete: boolean;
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

/** `GET /api/me/people/:key/merge-options`. Candidates: similar ones first, then A–Z. */
export interface MergeOptionsResponse {
  person: { key: PersonKey; groups: (MergeGroupRef & { participantId: string; name: string; canRename: boolean })[] };
  candidates: MergeCandidate[];
}

/**
 * One row of the public request page with the lines behind it, from the owner's view.
 * Lines carry only the two people's shares; a reroute's `viaPid` is always null here.
 */
export interface RequestItem extends PersonItem {
  /** Newest first. Left out by an older server: read it as []. */
  lines?: HistoryLine[];
  /** Left out by an older server: read it as null. */
  gap?: HistoryGap | null;
}

export interface RequestView {
  ownerName: string;
  total: number;
  items: RequestItem[];
  settled: boolean;
  pay: PayInfo | null;
  settlementWaiting: boolean;
}

/** A merge proposal (someone said a guest is the same person as an account, or as another guest). */
export interface ProposalView {
  id: string;
  tripId: string;
  tripName: string;
  tripKind: 'group' | 'direct';
  guestName: string;
  /** The guest as the caller's people key (canonicalKey of p:guestPid). */
  guestKey: PersonKey;
  requestedByName: string;
  targetUserName: string | null;
  waitingFor: ('user' | 'admin')[];
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
}

/** `GET /api/me/proposals`. Outgoing: pending ones, plus ones decided in the last 7 days. */
export interface ProposalsResponse { incoming: ProposalView[]; outgoing: ProposalView[] }

export type ZaloChatLookup =
  | { linked: false }
  | { linked: true; tripId: string; tripName: string; joinToken: string; isMember: boolean };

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

export type NotificationLogType = 'transaction_crud' | 'loan_reminder' | 'monthly_notice';

export interface AttendancePerson {
  participantId: string;
  score: AttendanceScore;
  labels: AttendanceLabel[];
  wantedStamp: boolean;
}

export interface AttendanceView {
  people: AttendancePerson[];
  latestSession: { rootId: string; spentOn: string } | null;
  pendingSessions: number;
}

export type WalletKind = 'everyday' | 'investment' | 'saving';

export interface WalletSavingGoal {
  targetAmount: number;
  targetDate: string;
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
  savingGoal?: WalletSavingGoal | null;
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
  savingGoal?: WalletSavingGoal | null;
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
  /** Cash originally paid directly from a reservation. It survives unlinking and reassignment. */
  reservationPayments?: import('./reservationCommands').ReservationFunding[];
  /** On a buy, sale or deposit row: the other wallet, when cash moved to or from one. */
  cashWalletId?: string | null;
  /** On a hidden movement: the entry it belongs to. */
  linkedEntry?: LinkedEntryRef;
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

export type ListRow = { kind: 'entry'; entry: EntryView } | PersonRow;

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

export interface CreditCheckView {
  show: boolean;
  reported: number | null;
  computed: number | null;
  reportedAt: string | null;
}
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




import type { DateOrder } from './import/dates';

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

export interface ImportRowsInput {
  rows: ImportRow[];
  answers?: ImportAnswers;
  last: boolean;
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
  undoPreview: ImportUndoPreview;
}

export interface ImportUndoResult {
  done: boolean;
  removed: number;
  import: ImportView;
}

export interface ImportListResponse {
  imports: ImportView[];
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
  /** The whole deposit's purpose. In a patch, null releases it and omission preserves it. */
  reservationId?: string | null;
  /** Previously tracked cash to roll into the deposit. Unfunded principal is fresh cash. */
  fundingLots?: readonly import('./reservations').ReservationLotSelection[];
  requestId?: string;
}

export interface TermDepositCloseInput {
  date?: string;
  /** Actual interest paid by the bank, defaulting to zero. */
  interest?: number;
  requestId?: string;
}

export interface TermDepositView extends Omit<TermDepositInput, 'reservationId' | 'fundingLots' | 'requestId'> {
  id: string;
  /** The API returns this field. Older cached deposits can omit it. */
  reservationId?: string | null;
  status: TermDepositStatus;
  interest: number;
  returnAmount: number;
  depositTxId: string;
  principalTxId: string | null;
  interestTxId: string | null;
  closedAt: string | null;
}

export interface TermDepositsResponse {
  deposits: TermDepositView[];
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

