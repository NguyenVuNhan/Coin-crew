import type {
  ActorKind,
  ExpenseMeta,
  ForeignCurrencyCode,
  FxRateMode,
  FxRateSource,
  Gender,
  GroupPreset,
  MergeCandidate,
  MergeGroupRef,
  PaidBy,
  PaymentStatus,
  PaymentView,
  PersonItem,
  PersonKey,
  SplitMode,
  SportCourtSlot,
  ThemeId,
} from '@cc/core';
import type { SplitEntry } from './split';
import type { HistoryGap, HistoryLine, PairHistory } from './history';
import type { AttendanceLabel, AttendanceScore } from './attendance';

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

/** `GET /api/me/people/candidates`: someone from one of my groups, to pick into a quick expense with `POST /api/me/ledger/people`. */
export interface GroupPerson {
  /** Their participant id in `tripName`; signed-in people appear once, from their newest shared group. */
  participantId: string;
  name: string;
  userId: string | null;
  tripName: string;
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

export interface ExpenseFxInput {
  currency: ForeignCurrencyCode;
  amount: number;
  rate: number;
  rateMode: FxRateMode;
  rateSource?: FxRateSource;
}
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
