import { useState, useMemo, useRef, useEffect, useCallback, type ReactNode } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type {
  TripView,
  ExpenseView,
  ExpenseInput,
  SplitMode,
  SplitEntry,
  SplitError,
  SplitResult,
  SportParticipantEntry,
  SportRule,
  SportCourtSlot,
  SportLocationSnapshot,
  TripLocationView,
  ExtractedSportBooking,
  CurrencyCode,
  FxRateMode,
  FxRateSource,
  NoteSuggestion,
  NoteUse,
} from '@cc/core';
import {
  can,
  computeFxShares,
  computeShares,
  computeSportShares,
  CURRENCIES,
  convertForeignToVnd,
  FIXED_CATEGORIES,
  INVESTMENT_ONLY_CATEGORY_KEYS,
  fixedCategory,
  formatMoneyCode,
  formatVnd,
  isForeignCurrencyCode,
  parseMoney,
  GENERAL_CATEGORY_KEY,
  isFundPaid,
  isPlanningExpense,
  parseVnd,
  roundToThousand,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import type { MessageKey } from '@cc/web-i18n/en';
import { useTripView, usePersonalArea, useMe } from '@cc/web-data-access/hooks';
import { useTrip } from '../lib/tripBase';
import { apiSend, ApiClientError } from '@cc/web-data-access/client';
import { useGroupPeople, importPerson } from '@cc/web-data-access/people';
import { useMyGroups } from '@cc/web-data-access/groups';
import { readLastWallet, useWalletDetails, writeLastWallet } from '@cc/web-data-access/personalMoney';
import { invalidateAfterQuickShare } from '@cc/web-data-access/quickShare';
import { invalidateTripMutation } from '@cc/web-data-access/tripInvalidation';
import { useAttendance } from '@cc/web-data-access/attendance';
import { readSplitInput, fromEntryValue } from '@cc/web-util/splitInput';
import { compressBookingImage } from '@cc/web-util/qr';
import { recentGroups } from '@cc/web-util/recentGroups';
import { useIsMousePointer } from '@cc/web-util/media';
import { SplitBetween } from '../components/SplitBetween';
import { TurnoutCard } from '../components/TurnoutCard';
import { SplitPeopleSheet } from '../components/SplitPeopleSheet';
import { useBack } from '../lib/navHistory';
import { actorOf } from '../lib/rowActions';
import { fundAvailable, fundPaidCheck, isFundAdmin } from '../lib/fund';
import { EntryTypeSwitch, type EntryType } from '../components/EntryTypeSwitch';
import { IncomeForm } from '../components/IncomeForm';
import { FundPaidPanel } from '../components/FundPaidPanel';
import { SplitModePicker } from '../components/SplitModePicker';
import { Screen } from '../components/Screen';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '../components/AmountField';
import { DockedAmountKeypad } from '../components/AmountKeypadDock';
import { SmallAmountModal } from '../components/SmallAmountModal';
import { showUndo } from '../components/UndoSnackbarHost';
import {
  EXPENSE_DRAFT_DEBOUNCE_MS,
  clearExpenseDraft,
  hasExpenseDraftContent,
  readExpenseDraft,
  writeExpenseDraft,
  type ExpenseDraft,
} from './expenseDraft';
import { CurrencyRateSheet, type CurrencyRateResult } from '../components/CurrencyRateSheet';
import { FxRateStrip } from '../components/FxRateStrip';
import {
  DanhMucSheet,
  NoteField,
  type DanhMucValue,
} from '../components/sharedExpense';
import { EntryDateRow } from '../components/EntryDateRow';
import { categoryIconName } from '../components/categoryIcon';
import { NoteCombobox } from '../components/entry/NoteCombobox';
import { RecentCategoryStrip, type RecentCategoryChip } from '../components/entry/RecentCategoryStrip';
import { ChoAiPicker, type ChoAiDestination, type ChoAiGroupOption } from '../components/entry/ChoAiPicker';
import { WalletIcon } from '../components/WalletIcon';
import { WalletPickerSheet } from '../components/WalletPickerSheet';
import { useNoteSuggestions } from './entry/useNoteSuggestions';
import { addCarryState, readAddCarry, type AddCarry } from './entry/addCarry';
import { writeLastDestination } from './entry/lastDestination';
import { AmountSuggestionChips } from '@cc/web-ui/components/AmountKeypad';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Pill } from '@cc/web-ui/components/Pill';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Skeleton, SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { cn } from '@cc/web-ui/lib/utils';

function getTodayLocalDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function focusAndScroll(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  el.focus?.({ preventScroll: true });
}

function parseTimeToMinutes(t: string): number | null {
  const clean = t.trim().toLowerCase();
  const colonMatch = clean.match(/^(\d{1,2})[:.](\d{2})$/);
  if (colonMatch && colonMatch[1] && colonMatch[2]) {
    const h = parseInt(colonMatch[1], 10);
    const m = parseInt(colonMatch[2], 10);
    return h * 60 + m;
  }
  const hMatch = clean.match(/^(\d{1,2})h(\d{1,2})?$/);
  if (hMatch && hMatch[1]) {
    const h = parseInt(hMatch[1], 10);
    const m = hMatch[2] ? parseInt(hMatch[2], 10) : 0;
    return h * 60 + m;
  }
  const numMatch = clean.match(/^(\d{1,2})$/);
  if (numMatch && numMatch[1]) {
    const h = parseInt(numMatch[1], 10);
    return h * 60;
  }
  return null;
}

export function parseStartAndDuration(timeRange: string): { startTime: string; durationHours: number } | null {
  if (!timeRange || typeof timeRange !== 'string') return null;
  const parts = timeRange.split(/[-–—~]|\s+(?:to|đến|tới)\s+/i);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const startMins = parseTimeToMinutes(parts[0]);
  const endMins = parseTimeToMinutes(parts[1]);
  if (startMins === null || endMins === null) return null;

  let adjustedEnd = endMins;
  if (adjustedEnd < startMins) {
    adjustedEnd += 24 * 60;
  }
  const diffMinutes = adjustedEnd - startMins;
  if (diffMinutes <= 0) return null;

  const durationHours = diffMinutes / 60;
  const startH = Math.floor(startMins / 60);
  const startM = startMins % 60;
  const startTime = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;

  return { startTime, durationHours };
}

export function formatTimeRange(startTime: string, durationHours: number): string {
  const mins = parseTimeToMinutes(startTime);
  if (mins === null) return startTime;
  const endMins = Math.round(mins + durationHours * 60);
  const startH = Math.floor(mins / 60) % 24;
  const startM = mins % 60;
  const endH = Math.floor(endMins / 60) % 24;
  const endM = endMins % 60;
  const startStr = `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`;
  const endStr = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
  return `${startStr} - ${endStr}`;
}

export function extractRecentStartTimes(expenses: ExpenseView[] | undefined | null, maxCount = 3): string[] {
  if (!expenses || expenses.length === 0) return [];

  const sorted = [...expenses].sort((a, b) => {
    const dateA = a.spentOn || a.createdAt || '';
    const dateB = b.spentOn || b.createdAt || '';
    return dateB.localeCompare(dateA);
  });

  const uniqueTimes = new Set<string>();
  for (const exp of sorted) {
    const slots = exp.meta?.sport?.courtSlots;
    if (!slots || !Array.isArray(slots)) continue;
    for (const slot of slots) {
      if (!slot.timeRange) continue;
      const parsed = parseStartAndDuration(slot.timeRange);
      if (parsed) {
        uniqueTimes.add(parsed.startTime);
        if (uniqueTimes.size >= maxCount) {
          return Array.from(uniqueTimes);
        }
      }
    }
  }

  return Array.from(uniqueTimes);
}

/**
 * Overall span of the parseable slots, in minutes. Starts are placed on the
 * same night as the first slot (within ±12h), so 23:00–01:00 plus 00:00–02:00
 * spans 3h rather than 25h.
 */
export function slotsSpan(slots: { timeRange: string }[]): { start: number; end: number } | null {
  let anchor: number | null = null;
  let start = Infinity;
  let end = -Infinity;
  for (const slot of slots) {
    const parsed = parseStartAndDuration(slot.timeRange);
    if (!parsed) continue;
    let s = parseTimeToMinutes(parsed.startTime);
    if (s === null) continue;
    if (anchor === null) anchor = s;
    else if (s < anchor - 12 * 60) s += 24 * 60;
    else if (s > anchor + 12 * 60) s -= 24 * 60;
    start = Math.min(start, s);
    end = Math.max(end, s + parsed.durationHours * 60);
  }
  return anchor === null ? null : { start, end };
}

function formatClock(mins: number): string {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function formatSlotsRange(slots: { timeRange: string }[]): string {
  const span = slotsSpan(slots);
  return span ? `${formatClock(span.start)} – ${formatClock(span.end)}` : '';
}

export function calculateSlotsDuration(slots: { courtName: string; timeRange: string }[]): string | null {
  const span = slotsSpan(slots ?? []);
  if (!span) return null;

  const diff = span.end - span.start;
  if (diff <= 0) return null;
  const hours = Math.floor(diff / 60);
  const mins = Math.round(diff % 60);
  if (hours === 0) return `${mins}p`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h${mins}p`;
}

type T = ReturnType<typeof useT>;

/**
 * The line under the split picker: the mode in words, how many people it counts and the result so far. An equal
 * split says what each pays; exact amounts and percentages say what is left (or over), and with blank boxes how many
 * share what is left, naming the person when only one does.
 * `total` is the amount being split (null until it is typed); `assigned` is the sum of the typed values (hundredths of a
 * percent for percentages, dong for exact amounts); `autoCount` and `autoName` describe the blank boxes.
 */
function splitCaption(
  t: T,
  mode: SplitMode,
  people: number,
  result: SplitResult | null,
  total: number | null,
  assigned: number,
  autoCount: number,
  autoName: string,
  fmt: (amount: number) => string = formatVnd,
): string {
  switch (mode) {
    case 'equal': {
      if (!result || !result.ok) return t('split.captionEqualNone', { n: people });
      // The few dong that do not divide evenly make some shares one more than the rest: the line gives the smallest.
      const each = Math.min(...result.shares.map((s) => s.amount));
      const allEqual = result.shares.every((s) => s.amount === each);
      return t(allEqual ? 'split.captionEqual' : 'split.captionEqualAbout', { n: people, each: fmt(each) });
    }
    case 'amounts': {
      if (total === null) return t('split.captionExact', { n: people });
      const left = total - assigned;
      if (left < 0) return t('split.captionExactOver', { n: people, amount: fmt(-left) });
      if (autoCount === 0) {
        return left === 0 ? t('split.captionExact', { n: people }) : t('split.captionExactLeft', { n: people, amount: fmt(left) });
      }
      if (left === 0) {
        return autoCount === 1
          ? t('split.captionExactNothingOne', { n: people, name: autoName })
          : t('split.captionExactNothing', { n: people, k: autoCount });
      }
      return autoCount === 1
        ? t('split.captionExactLeftFor', { n: people, amount: fmt(left), name: autoName })
        : t('split.captionExactShare', { n: people, k: autoCount, amount: fmt(left) });
    }
    case 'percent': {
      const left = 10000 - assigned;
      const pct = fromEntryValue('percent', Math.abs(left));
      if (left < 0) return t('split.captionPercentOver', { n: people, pct });
      if (autoCount === 0) {
        return left === 0 ? t('split.captionPercent', { n: people }) : t('split.captionPercentLeft', { n: people, pct });
      }
      if (left === 0) {
        return autoCount === 1
          ? t('split.captionPercentNothingOne', { n: people, name: autoName })
          : t('split.captionPercentNothing', { n: people, k: autoCount });
      }
      return autoCount === 1
        ? t('split.captionPercentLeftFor', { n: people, pct, name: autoName })
        : t('split.captionPercentShare', { n: people, k: autoCount, pct });
    }
    case 'shares':
      return t('split.captionShares', { n: people });
    case 'adjust':
      return t('split.captionAdjust', { n: people });
  }
}

const SPLIT_ERRORS = new Set<string>([
  'NO_PARTICIPANTS',
  'INVALID_AMOUNT',
  'AMOUNTS_DONT_ADD_UP',
  'PERCENT_NOT_100',
  'SHARES_NOT_POSITIVE',
  'NEGATIVE_SHARE',
]);

/** The Paid by choice for the group fund. It only lives in the form: a fund-paid expense is sent with its recorder as payer. */
const FUND_PAYER = '__fund__';

interface ExpenseFormContentProps {
  view: TripView;
  tripId: string;
  expenseId?: string;
  expense?: ExpenseView;
  title: string;
  /** The Expense / Fund income switcher, shown first in the form (fund admins on a new entry). */
  switcher?: ReactNode;
  isPlanningMode?: boolean;
  isCompleteMode?: boolean;
  leave: () => void;
}

interface ShuttleRow {
  qty: string;
  unitPrice: string;
}

interface SportGuestState {
  guestFemaleSlots: number;
  guestMaleSlots: number;
  fixedText: string;
}

/** Group amounts keep the "180k" / "1,5tr" shorthand on top of the keypad's sums ("120000+35000"). */
function parseGroupAmount(text: string): number | null {
  return parseVnd(text) ?? evaluateAmountExpression(text, 'VND');
}

function sanitizeGroupAmount(raw: string): string {
  return raw.replace(/[^0-9.,+\-− kKtTrR]/g, '');
}

/** A foreign amount: "185", "61,67" or a keypad sum ("120+35"), in the currency's minor units. */
function parseForeignAmount(text: string, currency: CurrencyCode): number | null {
  return parseMoney(text, currency) ?? evaluateAmountExpression(text, currency);
}

function sanitizeForeignAmount(raw: string, currency: CurrencyCode): string {
  return raw.replace(CURRENCIES[currency].decimals > 0 ? /[^0-9.,+\-−]/g : /[^0-9.+\-−]/g, '');
}

function ExpenseFormContent({
  view,
  tripId,
  expenseId,
  expense,
  title,
  switcher,
  isPlanningMode = false,
  isCompleteMode = false,
  leave,
}: ExpenseFormContentProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const bookOn = usePersonalArea();
  const meQuery = useMe({ enabled: view.me.kind === 'member' });
  const myUserId = meQuery.data?.user?.id ?? null;
  const isMousePointer = useIsMousePointer();
  const isDirect = view.trip.preset === 'direct';
  const { data: groupPeople } = useGroupPeople({ enabled: isDirect });
  const { href } = useTrip(view.trip.id);

  const isEdit = Boolean(expenseId);
  const me = view.me.participantId;

  // Fund admins may pay from the group fund. A fund-paid expense keeps the choice while it is edited (the route lets
  // only fund admins open it), and may spend its own amount again on top of the balance.
  const editingFundPaid = expense !== undefined && isFundPaid(expense);
  const offerFund = (isFundAdmin(view) || editingFundPaid) && !isPlanningMode;
  const available = fundAvailable(view, expense);

  // People who left stay only on an expense they are already on; a new expense never offers them.
  const formPeople = useMemo(() => {
    const onExpense = new Set(expense ? [expense.payerId, ...expense.shares.map((s) => s.participantId)] : []);
    return view.people.filter((p) => p.status !== 'left' || onExpense.has(p.id));
  }, [view.people, expense]);

  const splitCandidates = useMemo(() => {
    if (!isDirect || !groupPeople) return [];
    // The server leaves out people already in the ledger by identity; same names stay pickable.
    return groupPeople
      .map((c) => ({
        id: c.participantId,
        name: c.name,
        meta: c.tripName,
      }));
  }, [isDirect, groupPeople]);

  const splitExtra = useMemo(() => {
    if (!isDirect) return undefined;
    return {
      candidates: splitCandidates,
      onPickCandidate: async (id: string) => {
        const { participantId } = await importPerson({ participantId: id });
        await queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
        return participantId;
      },
      onAddName: async (name: string) => {
        // The sheet has already shown the similar names above this button: tapping it is the "yes, someone new".
        const { participantId } = await importPerson({ name, confirmNew: true });
        await queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
        return participantId;
      },
    };
  }, [isDirect, splitCandidates, queryClient, tripId]);

  // The trip refreshes while the form is open: someone removed or leaving meanwhile drops off the split, and is named.
  const [openedWith] = useState(() => new Map(formPeople.map((p) => [p.id, p.name])));
  const goneNames = [...openedWith].filter(([id]) => !formPeople.some((p) => p.id === id)).map(([, name]) => name);

  // Restore an unsaved draft when reopening a new expense in this group.
  const canUseDraft = !isEdit && !isPlanningMode;
  const [initialDraft] = useState<ExpenseDraft | null>(() => (canUseDraft ? readExpenseDraft(tripId) : null));
  const [initialCarry] = useState<AddCarry | null>(() => (!isEdit ? readAddCarry(location.state) : null));
  const [initialAddPerson] = useState<string | null>(() => {
    if (isEdit || !isDirect) return null;
    if (typeof location.state !== 'object' || location.state === null || !('addPerson' in location.state)) {
      return null;
    }
    const raw = (location.state as { addPerson?: unknown }).addPerson;
    return typeof raw === 'string' && raw.trim() !== '' ? raw : null;
  });
  const [draftRestored, setDraftRestored] = useState<boolean>(() => initialDraft !== null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearDraftTimer = useCallback(() => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  }, []);

  // Book wallet linking & Cho ai destination switching (new expenses by members only).
  const walletEnabled = !isEdit && bookOn && view.me.kind === 'member';
  const { data: walletDetails } = useWalletDetails({ enabled: walletEnabled });
  const activeWallets = useMemo(
    () => (walletDetails?.wallets ?? []).filter((w) => !w.archived),
    [walletDetails?.wallets],
  );
  const [walletChoice, setWalletChoice] = useState<string | 'none' | null>(null);
  const [walletSheetOpen, setWalletSheetOpen] = useState(false);

  const canSwitchGroup = !isEdit && view.me.kind === 'member';
  const [choAiOpen, setChoAiOpen] = useState(false);
  const { data: myGroupsData } = useMyGroups({ enabled: canSwitchGroup && choAiOpen });

  // Form field states
  const [description, setDescription] = useState(
    () => expense?.description ?? initialDraft?.description ?? (initialCarry?.note || ''),
  );
  const [titleError, setTitleError] = useState<string | null>(null);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [smallAmountConfirm, setSmallAmountConfirm] = useState<number | null>(null);
  const addAnotherRef = useRef(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const amountAreaRef = useRef<HTMLDivElement>(null);
  const amountButtonRef = useRef<HTMLButtonElement>(null);
  const [keypadOpen, setKeypadOpen] = useState<boolean>(() => !isEdit);
  const [keypadFocusToken, setKeypadFocusToken] = useState(0);
  const splitSectionRef = useRef<HTMLDivElement | null>(null);
  const sportCourtInputRef = useRef<HTMLInputElement | null>(null);
  const sportLocNameRef = useRef<HTMLInputElement | null>(null);
  const sportLocAddressRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<DanhMucValue>(() =>
    expense?.categoryKey ? { kind: 'fixed', key: expense.categoryKey } : null,
  );
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [categoryFromNote, setCategoryFromNote] = useState(false);
  const [note, setNote] = useState(() => expense?.note ?? initialDraft?.note ?? '');
  // Foreign currency (travel groups with multi-currency on, or an expense already paid in one). A new expense starts
  // in the group's last currency at its last rate; an edited one in what it was paid in.
  const existingFx = expense?.meta?.fx;
  const groupMultiCurrency = view.trip.preset === 'trip' && Boolean(view.trip.multiCurrency);
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    if (expense) return existingFx?.currency ?? 'VND';
    const startsSport = isPlanningMode || isCompleteMode || view.trip.preset === 'sport';
    if (groupMultiCurrency && !startsSport) {
      if (initialCarry?.currency && isForeignCurrencyCode(initialCarry.currency)) {
        return initialCarry.currency;
      }
      if (initialCarry && (initialCarry.amountText !== '' || initialCarry.currency === 'VND')) {
        return 'VND';
      }
      return view.fxContext?.lastCurrency ?? 'VND';
    }
    return 'VND';
  });
  const [fxRate, setFxRate] = useState<number | null>(() => {
    if (existingFx) return existingFx.rate;
    return isForeignCurrencyCode(currency) ? (view.fxContext?.rates[currency]?.rate ?? null) : null;
  });
  const [fxRateMode, setFxRateMode] = useState<FxRateMode>(() => existingFx?.rateMode ?? 'rate');
  const [fxRateSource, setFxRateSource] = useState<FxRateSource>(() =>
    existingFx ? (existingFx.rateSource ?? 'manual') : 'group',
  );
  // The exact bank VND total: it holds only until the foreign amount is edited.
  const [lockedVndTotal, setLockedVndTotal] = useState<number | null>(() =>
    existingFx?.rateMode === 'total' && expense ? expense.amount : null,
  );
  const [fxSheet, setFxSheet] = useState<'currency' | 'rate' | null>(null);
  /** True after typing a new amount released a locked bank total, until the next rate change. */
  const [fxLockReleased, setFxLockReleased] = useState(false);
  const [amountText, setAmountText] = useState(() => {
    if (!expense) return initialDraft?.amountText ?? (initialCarry?.amountText || '');
    if (existingFx) return fromEntryValue('amounts', existingFx.amount, existingFx.currency);
    return fromEntryValue('amounts', expense.amount);
  });
  const [spentOn, setSpentOn] = useState(() => {
    if (expense?.spentOn) return expense.spentOn;
    if (initialDraft?.spentOn && /^\d{4}-\d{2}-\d{2}$/.test(initialDraft.spentOn)) return initialDraft.spentOn;
    const carryDate = initialCarry?.date?.slice(0, 10);
    if (carryDate && /^\d{4}-\d{2}-\d{2}$/.test(carryDate)) return carryDate;
    return getTodayLocalDate();
  });
  const [payerId, setPayerId] = useState(() => {
    if (editingFundPaid) return FUND_PAYER;
    if (expense?.payerId) return expense.payerId;
    if (initialDraft?.payerId) {
      if (initialDraft.payerId === FUND_PAYER && offerFund) return FUND_PAYER;
      if (formPeople.some((p) => p.id === initialDraft.payerId)) return initialDraft.payerId;
    }
    return me ?? formPeople[0]?.id ?? '';
  });
  const [mode, setMode] = useState<SplitMode>(() => expense?.mode ?? initialDraft?.mode ?? 'equal');


  // Sport mode toggle
  const [sportSelected, setSportSelected] = useState<boolean>(() => {
    return (
      Boolean(expense?.meta?.sport) ||
      isPlanningMode ||
      isCompleteMode ||
      (!isEdit && view.trip.preset === 'sport')
    );
  });

  // Sport Planning & Location state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [bookingImageDataUrl, setBookingImageDataUrl] = useState<string | null>(
    () => expense?.meta?.sport?.bookingImageDataUrl ?? null,
  );
  const [locationChoice, setLocationChoice] = useState<string>(() => {
    const loc = expense?.meta?.sport?.location;
    if (!loc) return '';
    if (loc.locationId && view.locations?.some((l) => l.id === loc.locationId)) {
      return loc.locationId;
    }
    const byName = view.locations?.find((l) => l.name.toLowerCase() === loc.name.toLowerCase());
    if (byName) return byName.id;
    return '__new__';
  });
  const [locName, setLocName] = useState(() => expense?.meta?.sport?.location?.name ?? '');
  const [locAddress, setLocAddress] = useState(() => expense?.meta?.sport?.location?.address ?? '');
  const [locPhone, setLocPhone] = useState(() => expense?.meta?.sport?.location?.phone ?? '');
  const [locMapUrl, setLocMapUrl] = useState(() => expense?.meta?.sport?.location?.mapUrl ?? '');
  const [courtSlots, setCourtSlots] = useState<SportCourtSlot[]>(() =>
    expense?.meta?.sport?.courtSlots?.map((c) => ({ courtName: c.courtName, timeRange: c.timeRange })) ?? [],
  );
  const [bookingCode, setBookingCode] = useState(() => expense?.meta?.sport?.bookingCode ?? '');
  const [totalDuration, setTotalDuration] = useState(() => expense?.meta?.sport?.totalDuration ?? '');

  // Sport Session Costs
  const [courtText, setCourtText] = useState(() => {
    if (expense?.meta?.sport?.court !== undefined && expense.meta.sport.court > 0) {
      return fromEntryValue('amounts', expense.meta.sport.court);
    }
    return '';
  });

  const [shuttleRows, setShuttleRows] = useState<ShuttleRow[]>(() => {
    if (expense?.meta?.sport?.shuttlecocks && expense.meta.sport.shuttlecocks.length > 0) {
      return expense.meta.sport.shuttlecocks.slice(0, 3).map((r) => ({
        qty: String(r.qty),
        unitPrice: fromEntryValue('amounts', r.unitPrice),
      }));
    }
    return [];
  });

  const [showExtra, setShowExtra] = useState<boolean>(() => {
    return Boolean(expense?.meta?.sport?.extra && expense.meta.sport.extra > 0);
  });

  const [extraText, setExtraText] = useState(() => {
    if (expense?.meta?.sport?.extra !== undefined && expense.meta.sport.extra > 0) {
      return fromEntryValue('amounts', expense.meta.sport.extra);
    }
    return '';
  });

  // Men / Women Rule
  const [ruleKind, setRuleKind] = useState<'equal' | 'discount' | 'ratio'>(() => {
    if (expense?.meta?.sport?.rule) {
      return expense.meta.sport.rule.kind;
    }
    return 'equal';
  });

  const [discountText, setDiscountText] = useState(() => {
    if (expense?.meta?.sport?.rule?.kind === 'discount' && expense.meta.sport.rule.femaleDiscount > 0) {
      return fromEntryValue('amounts', expense.meta.sport.rule.femaleDiscount);
    }
    return '';
  });

  const [maleWeightText, setMaleWeightText] = useState(() => {
    if (expense?.meta?.sport?.rule?.kind === 'ratio') {
      return String(expense.meta.sport.rule.maleWeight / 100);
    }
    return '1';
  });

  const [femaleWeightText, setFemaleWeightText] = useState(() => {
    if (expense?.meta?.sport?.rule?.kind === 'ratio') {
      return String(expense.meta.sport.rule.femaleWeight / 100);
    }
    return '0.75';
  });

  const sportRule: SportRule = useMemo(() => {
    if (ruleKind === 'equal') {
      return { kind: 'equal' };
    }
    if (ruleKind === 'discount') {
      const d = parseVnd(discountText) || 0;
      return { kind: 'discount', femaleDiscount: d };
    }
    const mw = Math.round((parseFloat(maleWeightText) || 1) * 100);
    const fw = Math.round((parseFloat(femaleWeightText) || 0.75) * 100);
    return { kind: 'ratio', maleWeight: mw > 0 ? mw : 100, femaleWeight: fw > 0 ? fw : 75 };
  }, [ruleKind, discountText, maleWeightText, femaleWeightText]);

  // Gender Quick-Edit State
  const [genderOverrides, setGenderOverrides] = useState<Record<string, 'M' | 'F'>>({});
  const [genderPopoverId, setGenderPopoverId] = useState<string | null>(null);

  const getEffectiveGender = (personId: string, rosterGender?: 'M' | 'F' | null): 'M' | 'F' => {
    return genderOverrides[personId] ?? (rosterGender === 'F' ? 'F' : 'M');
  };

  // Sport Participant Guest / Fixed Slots
  const [sportGuests, setSportGuests] = useState<Record<string, SportGuestState>>(() => {
    const init: Record<string, SportGuestState> = {};
    const metaEntries = expense?.meta?.sport?.entries;
    const metaMap = metaEntries ? new Map(metaEntries.map((e) => [e.participantId, e])) : null;

    for (const person of formPeople) {
      const metaEntry = metaMap?.get(person.id);
      if (metaEntry) {
        const baseFemale = person.gender === 'F' ? 1 : 0;
        const baseMale = person.gender === 'F' ? 0 : 1;
        init[person.id] = {
          guestFemaleSlots: Math.max(0, metaEntry.femaleSlots - baseFemale),
          guestMaleSlots: Math.max(0, metaEntry.maleSlots - baseMale),
          fixedText:
            metaEntry.fixedAmount !== undefined && metaEntry.fixedAmount !== null
              ? fromEntryValue('amounts', metaEntry.fixedAmount)
              : '',
        };
      } else {
        init[person.id] = {
          guestFemaleSlots: 0,
          guestMaleSlots: 0,
          fixedText: '',
        };
      }
    }
    return init;
  });

  const [openDrawerId, setOpenDrawerId] = useState<string | null>(null);

  // Split states
  const [included, setIncluded] = useState<Set<string>>(() => {
    // A fund-paid expense has no shares: choosing a person on it starts from everyone, as a new expense does.
    if (expense && !editingFundPaid) {
      return new Set(expense.shares.map((s) => s.participantId));
    }
    if (initialDraft && initialDraft.includedIds.length > 0) {
      const validIds = initialDraft.includedIds.filter((id) => formPeople.some((p) => p.id === id));
      if (validIds.length > 0) return new Set(validIds);
    }
    if (isDirect) {
      const ids = me ? [me] : [];
      if (
        initialAddPerson &&
        initialAddPerson !== me &&
        formPeople.some((p) => p.id === initialAddPerson && p.status === 'active')
      ) {
        ids.push(initialAddPerson);
      }
      return new Set(ids);
    }
    return new Set(formPeople.map((p) => p.id));
  });
  const [peopleSheetOpen, setPeopleSheetOpen] = useState(false);

  const [amountsInputs, setAmountsInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of formPeople) init[p.id] = initialDraft?.amountsInputs[p.id] ?? '';
    if (expense && expense.mode === 'amounts') {
      if (existingFx) {
        for (const s of existingFx.shares) init[s.participantId] = fromEntryValue('amounts', s.inputValue ?? null, existingFx.currency);
      } else {
        for (const s of expense.shares) {
          init[s.participantId] = fromEntryValue('amounts', s.inputValue);
        }
      }
    }
    return init;
  });

  const [percentInputs, setPercentInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of formPeople) init[p.id] = initialDraft?.percentInputs[p.id] ?? '';
    if (expense && expense.mode === 'percent') {
      for (const s of expense.shares) {
        init[s.participantId] = fromEntryValue('percent', s.inputValue);
      }
    }
    return init;
  });

  const [sharesInputs, setSharesInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of formPeople) init[p.id] = initialDraft?.sharesInputs[p.id] ?? '';
    if (expense && expense.mode === 'shares') {
      for (const s of expense.shares) {
        init[s.participantId] = fromEntryValue('shares', s.inputValue);
      }
    }
    return init;
  });

  const [adjustInputs, setAdjustInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of formPeople) init[p.id] = initialDraft?.adjustInputs[p.id] ?? '';
    if (expense && expense.mode === 'adjust') {
      if (existingFx) {
        for (const s of existingFx.shares) init[s.participantId] = fromEntryValue('adjust', s.inputValue ?? null, existingFx.currency);
      } else {
        for (const s of expense.shares) {
          init[s.participantId] = fromEntryValue('adjust', s.inputValue);
        }
      }
    }
    return init;
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);

  useEffect(() => {
    return () => clearDraftTimer();
  }, [clearDraftTimer]);

  // Debounced draft persistence for new expenses.
  useEffect(() => {
    if (!canUseDraft) return;
    clearDraftTimer();
    if (!hasExpenseDraftContent({ description, amountText, note })) return;
    draftTimerRef.current = setTimeout(() => {
      writeExpenseDraft(tripId, {
        description,
        amountText,
        payerId,
        mode,
        includedIds: Array.from(included),
        amountsInputs,
        percentInputs,
        sharesInputs,
        adjustInputs,
        spentOn,
        note,
      });
    }, EXPENSE_DRAFT_DEBOUNCE_MS);
    return () => clearDraftTimer();
  }, [
    canUseDraft,
    tripId,
    description,
    amountText,
    payerId,
    mode,
    included,
    amountsInputs,
    percentInputs,
    sharesInputs,
    adjustInputs,
    spentOn,
    note,
    clearDraftTimer,
  ]);

  // A payer who left while the form was open is not offered any more, nor the fund to someone who stopped being an
  // admin: the form asks who paid instead.
  const payer =
    payerId === FUND_PAYER
      ? (offerFund ? FUND_PAYER : '')
      : formPeople.some((p) => p.id === payerId) ? payerId : '';
  const fromFund = payer === FUND_PAYER;
  // Paid from the fund there is nothing to split: the sport cost card gives way to the plain Amount field.
  const sportShown = sportSelected && !fromFund;
  const canUseKeypad = !isEdit && !sportShown && !fromFund;
  const useTouchKeypad = canUseKeypad && !isMousePointer;
  const effectiveKeypadOpen = keypadOpen && useTouchKeypad;

  // Auto-focus the first field when creating a new expense without scrolling the sticky header away.
  // Skip when the docked touch keypad is in use so the note dropdown and system keyboard don't open over it.
  const initialUseTouchKeypadRef = useRef(useTouchKeypad);
  useEffect(() => {
    if (isEdit || initialUseTouchKeypadRef.current) return;
    titleInputRef.current?.focus({ preventScroll: true });
  }, [isEdit]);

  const defaultWalletId = useMemo<string | 'none'>(() => {
    if (activeWallets.length === 0) return 'none';
    const lastId = readLastWallet();
    if (lastId && activeWallets.some((w) => w.id === lastId)) return lastId;
    return activeWallets[0]!.id;
  }, [activeWallets]);

  const effectiveWalletChoice: string | 'none' =
    walletChoice === null
      ? defaultWalletId
      : walletChoice === 'none' || activeWallets.some((w) => w.id === walletChoice)
        ? walletChoice
        : defaultWalletId;

  const showWalletChip = walletEnabled && !sportShown && !fromFund;
  const payerIsMe = me !== null && payer === me;
  const selectedWallet =
    effectiveWalletChoice !== 'none'
      ? (activeWallets.find((w) => w.id === effectiveWalletChoice) ?? null)
      : null;
  const walletChipText = !payerIsMe
    ? t('entry.notFromWallet')
    : selectedWallet
      ? selectedWallet.name
      : t('entry.notInWallet');

  const choAiGroups = useMemo<ChoAiGroupOption[]>(() => {
    const items = myGroupsData?.items ?? [];
    return items
      .filter((g) => !g.archived && g.preset !== 'direct')
      .map((g) => ({
        tripId: g.id,
        name: g.name,
        kindLabel: g.preset === 'sport' ? t('create.presetSport') : t('create.presetTrip'),
        peopleCount: 0,
        multiCurrency: false,
      }));
  }, [myGroupsData?.items, t]);

  // Fund-paid and sport expenses stay in VND. The currency trigger shows on multi-currency travel groups; an expense
  // already paid in a foreign currency stays editable in it after the group's switch is turned off.
  const isMultiCurrencyTrip = groupMultiCurrency && !fromFund && !sportShown;
  const hasEditableExistingFx = isEdit && Boolean(existingFx) && !fromFund && !sportShown;
  const fxCurrency = isForeignCurrencyCode(currency) && !fromFund && !sportShown ? currency : null;
  const amountCurrency: CurrencyCode = fxCurrency ?? 'VND';

  const parsedForeign = useMemo(
    () => (fxCurrency ? parseForeignAmount(amountText, fxCurrency) : null),
    [fxCurrency, amountText],
  );
  // What the expense comes to in VND: the locked bank total, else the foreign amount at the unit rate.
  const fxVndTotal = useMemo(() => {
    if (!fxCurrency || parsedForeign === null) return null;
    if (fxRateMode === 'total' && lockedVndTotal !== null) return lockedVndTotal;
    return fxRate === null ? null : convertForeignToVnd(parsedForeign, fxCurrency, fxRate);
  }, [fxCurrency, parsedForeign, fxRateMode, lockedVndTotal, fxRate]);
  const parsedAmount = useMemo(
    () => (fxCurrency ? fxVndTotal : parseGroupAmount(amountText)),
    [fxCurrency, fxVndTotal, amountText],
  );

  // Who is in comes from the Split between sheet: one entry each, in group order. A blank exact-amount or percent box
  // is automatic (null), and core gives it an equal part of what the typed boxes leave.
  const { entries, hasInvalidInput, inputErrors } = useMemo(() => {
    const inputsByMode: Record<SplitMode, Record<string, string> | null> = {
      equal: null,
      amounts: amountsInputs,
      percent: percentInputs,
      shares: sharesInputs,
      adjust: adjustInputs,
    };
    const inputs = inputsByMode[mode];
    const errors: Record<string, boolean> = {};
    const resultEntries: SplitEntry[] = [];
    for (const person of formPeople) {
      if (!included.has(person.id)) continue;
      const read = readSplitInput(mode, inputs?.[person.id] ?? '', amountCurrency);
      if (read.ok) resultEntries.push({ participantId: person.id, value: read.value });
      else errors[person.id] = true;
    }
    return { entries: resultEntries, hasInvalidInput: Object.keys(errors).length > 0, inputErrors: errors };
  }, [mode, included, adjustInputs, amountsInputs, percentInputs, sharesInputs, formPeople, amountCurrency]);

  const parsedCourt = useMemo(() => parseVnd(courtText) || 0, [courtText]);
  const parsedExtra = useMemo(() => (showExtra ? parseVnd(extraText) || 0 : 0), [showExtra, extraText]);

  const { parsedShuttlecocks, shuttlecocksTotal } = useMemo(() => {
    const active: { qty: number; unitPrice: number }[] = [];
    let sum = 0;
    for (const row of shuttleRows) {
      const qty = parseInt(row.qty, 10) || 0;
      const unitPrice = parseVnd(row.unitPrice) || 0;
      if (qty > 0 && unitPrice > 0) {
        active.push({ qty, unitPrice });
        sum += qty * unitPrice;
      }
    }
    return { parsedShuttlecocks: active, shuttlecocksTotal: sum };
  }, [shuttleRows]);

  const sportTotal = useMemo(() => {
    return parsedCourt + shuttlecocksTotal + parsedExtra;
  }, [parsedCourt, shuttlecocksTotal, parsedExtra]);

  const { sportEntries, totalMaleSlots, totalFemaleSlots } = useMemo(() => {
    let mTotal = 0;
    let fTotal = 0;
    const list: SportParticipantEntry[] = [];

    for (const person of formPeople) {
      if (!included.has(person.id)) continue;
      const effectiveGender = getEffectiveGender(person.id, person.gender);
      const baseFemale = effectiveGender === 'F' ? 1 : 0;
      const baseMale = effectiveGender === 'F' ? 0 : 1;
      const guest = sportGuests[person.id] ?? {
        guestFemaleSlots: 0,
        guestMaleSlots: 0,
        fixedText: '',
      };
      const fSlots = baseFemale + guest.guestFemaleSlots;
      const mSlots = baseMale + guest.guestMaleSlots;
      const fixed = guest.fixedText.trim() !== '' ? parseVnd(guest.fixedText) : null;

      if (fixed === null) {
        mTotal += mSlots;
        fTotal += fSlots;
      }

      if (fixed !== null || mSlots + fSlots > 0) {
        const entry: SportParticipantEntry = {
          participantId: person.id,
          maleSlots: mSlots,
          femaleSlots: fSlots,
        };
        if (fixed !== null) {
          entry.fixedAmount = fixed;
        }
        list.push(entry);
      }
    }

    return { sportEntries: list, totalMaleSlots: mTotal, totalFemaleSlots: fTotal };
  }, [formPeople, included, sportGuests, genderOverrides]);

  const sportResult = useMemo(() => {
    if (!sportSelected) return null;
    if (sportTotal <= 0) return null;
    return computeSportShares(sportTotal, sportRule, sportEntries);
  }, [sportSelected, sportTotal, sportRule, sportEntries]);

  // A foreign expense splits in its currency; core keeps the VND shares in step (they add up to the VND total).
  const fxSplit = useMemo(() => {
    if (sportSelected || !fxCurrency || parsedForeign === null || fxVndTotal === null) return null;
    return computeFxShares(fxVndTotal, parsedForeign, mode, entries);
  }, [sportSelected, fxCurrency, parsedForeign, fxVndTotal, mode, entries]);

  const splitResult = useMemo((): SplitResult | null => {
    if (sportSelected) return null;
    if (fxCurrency) {
      if (!fxSplit) return null;
      return fxSplit.ok ? { ok: true, shares: fxSplit.vndShares } : fxSplit;
    }
    if (parsedAmount === null) return null;
    return computeShares(parsedAmount, mode, entries);
  }, [sportSelected, fxCurrency, fxSplit, parsedAmount, mode, entries]);

  // The split in the paid currency (what the boxes, caption and rows show first on a foreign expense).
  const fxResult: SplitResult | null = fxSplit ? (fxSplit.ok ? { ok: true, shares: fxSplit.fxShares } : fxSplit) : null;

  const autoEntries = entries.filter((e) => e.value === null);
  const autoCount = autoEntries.length;
  const autoName = autoCount === 1 ? (formPeople.find((p) => p.id === autoEntries[0]!.participantId)?.name ?? '') : '';
  const assigned = entries.reduce((sum, e) => sum + (e.value ?? 0), 0);
  const caption = fxCurrency
    ? splitCaption(t, mode, entries.length, fxResult, parsedForeign, assigned, autoCount, autoName, (a) => formatMoneyCode(a, fxCurrency))
    : splitCaption(t, mode, entries.length, splitResult, parsedAmount, assigned, autoCount, autoName);
  const recent = useMemo(
    () => recentGroups(view.expenses, formPeople, included, expenseId),
    [view.expenses, formPeople, included, expenseId],
  );

  // The grey hint in an empty box: what that person gets. An exact amount shows their share once the split works out;
  // a percentage is what is left of 100% over the blank boxes; a blank share is one share and a blank adjustment none.
  function placeholderFor(personId: string): string {
    switch (mode) {
      case 'amounts': {
        const result = fxCurrency ? fxResult : splitResult;
        const share = result?.ok ? result.shares.find((s) => s.participantId === personId)?.amount : undefined;
        return share === undefined ? '0' : fromEntryValue('amounts', share, amountCurrency);
      }
      case 'percent':
        return autoCount > 0 && assigned < 10000 ? fromEntryValue('percent', Math.round((10000 - assigned) / autoCount)) : '0';
      case 'shares':
        return '1';
      default:
        return '0';
    }
  }

  const splitMode = sportSelected ? 'sport' : mode;
  const displayShare = (amt: number | undefined) => {
    if (amt === undefined) return '';
    const rounded = view.trip.roundTransfers && splitMode !== 'amounts' ? roundToThousand(amt) : amt;
    return formatVnd(rounded);
  };

  // Each person's share as the amount and the split are typed. Once the split adds up it is core's result (which
  // places the leftover dong); before that, exact amounts are what was typed and a percentage is its part of the
  // total rounded to whole dong, so the rows follow every keystroke in every mode.
  const liveShares = useMemo(() => {
    const map = new Map<string, number>();
    if (sportSelected) {
      if (sportResult?.ok) {
        for (const s of sportResult.shares) map.set(s.participantId, s.amount);
      }
      return map;
    }
    if (splitResult?.ok) {
      for (const s of splitResult.shares) map.set(s.participantId, s.amount);
    } else if (mode === 'amounts' && fxCurrency) {
      // Typed in the paid currency: shown in VND at the expense's own rate.
      if (parsedForeign !== null && parsedAmount !== null) {
        for (const e of entries) {
          if (e.value !== null) map.set(e.participantId, Math.round((e.value * parsedAmount) / parsedForeign));
        }
      }
    } else if (mode === 'amounts') {
      for (const e of entries) if (e.value !== null) map.set(e.participantId, e.value);
    } else if (mode === 'percent' && parsedAmount !== null) {
      for (const e of entries) {
        if (e.value === null) continue;
        const share = Math.round((parsedAmount * e.value) / 10000);
        if (Number.isSafeInteger(share)) map.set(e.participantId, share);
      }
    }
    return map;
  }, [sportSelected, sportResult, splitResult, mode, entries, parsedAmount, fxCurrency, parsedForeign]);

  // On a foreign expense each row also shows its share in the paid currency, following the boxes the same way.
  const liveFxShares = useMemo(() => {
    const map = new Map<string, number>();
    if (sportSelected || !fxCurrency) return map;
    if (fxResult?.ok) {
      for (const s of fxResult.shares) map.set(s.participantId, s.amount);
    } else if (mode === 'amounts') {
      for (const e of entries) if (e.value !== null) map.set(e.participantId, e.value);
    } else if (mode === 'percent' && parsedForeign !== null) {
      for (const e of entries) {
        if (e.value === null) continue;
        const share = Math.round((parsedForeign * e.value) / 10000);
        if (Number.isSafeInteger(share)) map.set(e.participantId, share);
      }
    }
    return map;
  }, [sportSelected, fxCurrency, fxResult, mode, entries, parsedForeign]);

  const isDescriptionValid = description.trim().length > 0;
  // Admin-only scores (403 for others → no data, no pill); the turnout card reads the same cached query.
  const attendance = useAttendance(tripId, { enabled: isPlanningMode && sportShown });
  const backIds = useMemo(
    () =>
      new Set(
        (Array.isArray(attendance.data?.people) ? attendance.data.people : [])
          .filter((p) => p?.labels?.includes('rare') || p?.labels?.includes('back'))
          .map((p) => p.participantId),
      ),
    [attendance.data],
  );
  const isPayerValid = payer !== '';
  // Checked as the API checks it. With no amount yet 1₫ stands in, so a fund with nothing to spend says so as soon as
  // it is chosen (spec §9.1).
  const fundCheck = fundPaidCheck(view, expense, parsedAmount ?? 1);
  // Save stays enabled for a missing field (tapping it points at the field), but not while a message already on
  // screen says why it can't save: split amounts that don't add up, or more than the fund holds (spec §9.1).
  const blockedByMessage =
    (fromFund && fundCheck.over) ||
    (!fromFund && !sportSelected && parsedAmount !== null && splitResult != null && !splitResult.ok);

  const isSportAmountValid = sportTotal > 0;
  const isSportSplitValid = Boolean(sportResult?.ok);

  const isLocationValid =
    locationChoice !== '__new__' || (locName.trim().length > 0 && locAddress.trim().length > 0);
  const resolvedLocation: SportLocationSnapshot | null = useMemo(() => {
    if (locationChoice === '__new__') {
      if (!locName.trim() || !locAddress.trim()) return null;
      return {
        name: locName.trim(),
        address: locAddress.trim(),
        phone: locPhone.trim() || null,
        mapUrl: locMapUrl.trim() || null,
      };
    }
    if (locationChoice) {
      const found = view.locations?.find((l) => l.id === locationChoice);
      if (found) {
        return {
          locationId: found.id,
          name: found.name,
          address: found.address,
          phone: found.phone,
          mapUrl: found.mapUrl,
        };
      }
      if (locName.trim() && locAddress.trim()) {
        return {
          locationId: locationChoice,
          name: locName.trim(),
          address: locAddress.trim(),
          phone: locPhone.trim() || null,
          mapUrl: locMapUrl.trim() || null,
        };
      }
    }
    return null;
  }, [locationChoice, locName, locAddress, locPhone, locMapUrl, view.locations]);

  const activeCourtSlots = useMemo(() => {
    const firstNonEmptyTime = courtSlots.find((s) => s.timeRange.trim())?.timeRange.trim() ?? '';
    return courtSlots
      .map((s) => ({
        courtName: s.courtName.trim(),
        timeRange: s.timeRange.trim() || firstNonEmptyTime,
      }))
      .filter((s) => s.courtName.length > 0 && s.timeRange.length > 0);
  }, [courtSlots]);

  const recentStartTimes = useMemo(
    () => extractRecentStartTimes(view.expenses, 3),
    [view.expenses],
  );

  const suggestedDuration = useMemo(
    () => calculateSlotsDuration(courtSlots),
    [courtSlots],
  );

  const overallRangeText = useMemo(() => formatSlotsRange(courtSlots), [courtSlots]);

  const pickedFixed = category?.kind === 'fixed' ? fixedCategory(category.key) : undefined;
  const categoryIcon = pickedFixed?.icon ?? fixedCategory(GENERAL_CATEGORY_KEY)?.icon ?? 'tag';
  const categoryLabel = pickedFixed ? pickedFixed.name : t('sharedExpense.pickCategory');

  const recentCategoryChips = useMemo<RecentCategoryChip[]>(() => {
    const picked: RecentCategoryChip[] = [];
    const seen = new Set<string>();
    const sorted = [...view.expenses].sort((a, b) => {
      const dateA = a.spentOn || a.createdAt || '';
      const dateB = b.spentOn || b.createdAt || '';
      return dateB.localeCompare(dateA);
    });
    for (const exp of sorted) {
      if (picked.length >= 3) break;
      if (exp.status === 'disabled' || exp.status === 'rejected') continue;
      if (!exp.categoryKey || seen.has(exp.categoryKey)) continue;
      const fc = fixedCategory(exp.categoryKey);
      if (!fc || fc.type !== 'expense') continue;
      seen.add(exp.categoryKey);
      picked.push({
        id: fc.key,
        label: fc.name,
        icon: categoryIconName(fc.icon, 'expense'),
      });
    }
    if (picked.length < 3) {
      for (const fc of FIXED_CATEGORIES) {
        if (picked.length >= 3) break;
        if (fc.type !== 'expense' || INVESTMENT_ONLY_CATEGORY_KEYS.has(fc.key) || seen.has(fc.key)) continue;
        seen.add(fc.key);
        picked.push({
          id: fc.key,
          label: fc.name,
          icon: categoryIconName(fc.icon, 'expense'),
        });
      }
    }
    return picked;
  }, [view.expenses]);

  const activeKeypadMinor = fxCurrency ? parsedForeign : parsedAmount;

  const groupExpensePool = useMemo<NoteUse[]>(() => {
    const uses: NoteUse[] = [];
    for (const e of view.expenses) {
      if (e.status === 'disabled' || e.status === 'rejected') continue;
      if (!e.description || !e.description.trim()) continue;
      uses.push({
        note: e.description,
        categoryId: e.categoryKey ?? null,
        destinationId: tripId,
        date: e.spentOn || e.createdAt?.slice(0, 10) || getTodayLocalDate(),
      });
    }
    return uses;
  }, [view.expenses, tripId]);

  const { suggestions: noteSuggestions, heading: noteSuggestionsHeading } = useNoteSuggestions({
    query: description,
    categoryId: category?.kind === 'fixed' ? category.key : null,
    categoryName: pickedFixed ? categoryLabel : null,
    destinationId: tripId,
    destinationName: view.trip.name,
    enabled: true,
    personalEnabled: bookOn && view.me.kind === 'member',
    extraPool: groupExpensePool,
  });

  const noteCategoryInfo = useCallback((id: string | null) => {
    const key = toFixedCategoryKey(id);
    if (!key) return null;
    const fc = fixedCategory(key);
    if (!fc) return null;
    return { icon: categoryIconName(fc.icon, 'expense'), label: fc.name };
  }, []);

  const handlePickNoteSuggestion = useCallback(
    (suggestion: NoteSuggestion) => {
      setDescription(suggestion.note);
      if (titleError) setTitleError(null);
      const key = toFixedCategoryKey(suggestion.categoryId);
      if (!category && key) {
        setCategory({ kind: 'fixed', key });
        setCategoryFromNote(true);
      }
    },
    [category, titleError],
  );


  async function handleBookingImageSelect(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setSubmitError(null);
    const dataUrl = await compressBookingImage(file);
    if (!dataUrl) return;
    setBookingImageDataUrl(dataUrl);

    if (view.aiBookingExtract) {
      setIsExtracting(true);
      try {
        const { extracted } = await apiSend<{ extracted: ExtractedSportBooking }>(
          `/api/trips/${tripId}/sport-booking/extract`,
          'POST',
          { imageDataUrl: dataUrl },
          tripId,
        );
        if (extracted.clubName) {
          const match = (view.locations ?? []).find(
            (l) =>
              l.name.toLowerCase() === extracted.clubName!.trim().toLowerCase() ||
              extracted.clubName!.toLowerCase().includes(l.name.toLowerCase()),
          );
          if (match) {
            setLocationChoice(match.id);
          } else {
            setLocationChoice('__new__');
            setLocName(extracted.clubName);
            if (extracted.address) setLocAddress(extracted.address);
            if (extracted.phone) setLocPhone(extracted.phone);
          }
        }
        if (extracted.date && /^\d{4}-\d{2}-\d{2}$/.test(extracted.date)) {
          setSpentOn(extracted.date);
        }
        if (extracted.courtSlots && extracted.courtSlots.length > 0) {
          setCourtSlots(extracted.courtSlots);
        }
        if (extracted.bookingCode) {
          setBookingCode(extracted.bookingCode);
        }
        if (extracted.totalDuration) {
          setTotalDuration(extracted.totalDuration);
        }
        if (extracted.totalAmount && extracted.totalAmount > 0) {
          setCourtText(fromEntryValue('amounts', extracted.totalAmount));
        }
      } catch (err) {
        setSubmitError(err);
      } finally {
        setIsExtracting(false);
      }
    }
  }

  async function handleUpdateGender(personId: string, gender: 'M' | 'F') {
    setGenderOverrides((prev) => ({ ...prev, [personId]: gender }));
    setGenderPopoverId(null);
    try {
      await apiSend(`/api/trips/${tripId}/people/${personId}`, 'PATCH', { gender }, tripId);
      await queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
    } catch (err) {
      console.error('Failed to update gender', err);
    }
  }

  function formatSubmitError(err: unknown) {
    if (!err) return null;
    if (typeof err === 'object' && err !== null && 'code' in err) {
      const apiErr = err as { code: string; message?: string };
      if (apiErr.code === 'PERSON_LEFT') {
        return ownError(t('expenseForm.personLeft'));
      }
      if (apiErr.code === 'VALIDATION' && apiErr.message && SPLIT_ERRORS.has(apiErr.message)) {
        return ownError(t(`splitError.${apiErr.message as SplitError}` as MessageKey));
      }
    }
    return err;
  }

  const canSaveAndAdd = !isEdit && !isPlanningMode;

  function emptyInputsForPeople() {
    const init: Record<string, string> = {};
    for (const p of formPeople) init[p.id] = '';
    return init;
  }

  function resetForAnotherExpense() {
    setDescription('');
    setTitleError(null);
    setHasAttemptedSubmit(false);
    setCategory(null);
    setCategoryFromNote(false);
    setAmountText('');
    setSpentOn(getTodayLocalDate());
    setNote('');
    setFxLockReleased(false);
    if (fxRateMode === 'total') {
      setFxRateMode('rate');
      setLockedVndTotal(null);
    }
    setAmountsInputs(emptyInputsForPeople());
    setPercentInputs(emptyInputsForPeople());
    setSharesInputs(emptyInputsForPeople());
    setAdjustInputs(emptyInputsForPeople());
    if (sportSelected) {
      setCourtText('');
      setShuttleRows([]);
      setShowExtra(false);
      setExtraText('');
      setBookingCode('');
      setBookingImageDataUrl(null);
      setCourtSlots([]);
      setTotalDuration('');
    }
    setSubmitError(null);
    if (useTouchKeypad) {
      setKeypadOpen(true);
      setKeypadFocusToken((n) => n + 1);
    } else {
      titleInputRef.current?.focus({ preventScroll: true });
    }
  }

  function handleDiscardDraft() {
    clearDraftTimer();
    clearExpenseDraft(tripId);
    setDraftRestored(false);
    setPayerId(me ?? formPeople[0]?.id ?? '');
    setMode('equal');
    setIncluded(isDirect ? new Set(me ? [me] : []) : new Set(formPeople.map((p) => p.id)));
    resetForAnotherExpense();
  }

  function finishSuccessfulSave(fallbackNavigate?: () => void) {
    clearDraftTimer();
    if (!isEdit) {
      clearExpenseDraft(tripId);
      setDraftRestored(false);
    }
    if (addAnotherRef.current && canSaveAndAdd) {
      addAnotherRef.current = false;
      showUndo({
        message:
          view.me.kind === 'guest'
            ? t('entry.groupSavedPending', { group: view.trip.name })
            : t('personalEntry.saved'),
      });
      resetForAnotherExpense();
      return;
    }
    addAnotherRef.current = false;
    if (fallbackNavigate) fallbackNavigate();
    else leave();
  }

  async function submitExpense(options?: { overrideAmount?: number; skipSmallAmountCheck?: boolean }) {
    if (isSubmitting) return;
    setHasAttemptedSubmit(true);

    if (!isDescriptionValid) {
      setTitleError(t('sharedExpense.titleRequired'));
      focusAndScroll(titleInputRef.current);
      addAnotherRef.current = false;
      return;
    }

    const effectiveAmount = options?.overrideAmount ?? parsedAmount;
    if (!sportShown) {
      if (fxCurrency) {
        if (parsedForeign === null) {
          focusAndScroll(amountInputRef.current);
          addAnotherRef.current = false;
          return;
        }
        if (fxRate === null) {
          const strip = document.querySelector<HTMLElement>('[data-testid="fx-rate-strip"]');
          focusAndScroll(strip ?? amountInputRef.current);
          addAnotherRef.current = false;
          return;
        }
        if (fxVndTotal === null) {
          focusAndScroll(amountInputRef.current);
          addAnotherRef.current = false;
          return;
        }
      } else if (effectiveAmount === null) {
        focusAndScroll(amountInputRef.current);
        addAnotherRef.current = false;
        return;
      } else if (fromFund && fundPaidCheck(view, expense, effectiveAmount).over) {
        focusAndScroll(amountInputRef.current);
        addAnotherRef.current = false;
        return;
      }
    }

    if (!isPayerValid) {
      focusAndScroll(document.getElementById('expense-paid-by'));
      addAnotherRef.current = false;
      return;
    }

    if (sportShown) {
      if (!isLocationValid) {
        focusAndScroll(!locName.trim() ? sportLocNameRef.current : sportLocAddressRef.current);
        addAnotherRef.current = false;
        return;
      }
      if (!isPlanningMode && !isSportAmountValid) {
        focusAndScroll(sportCourtInputRef.current);
        addAnotherRef.current = false;
        return;
      }
      if (isPlanningMode ? totalMaleSlots + totalFemaleSlots <= 0 : !isSportSplitValid) {
        splitSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        addAnotherRef.current = false;
        return;
      }
    } else if (!fromFund) {
      const effectiveSplit =
        options?.overrideAmount !== undefined && !fxCurrency
          ? computeShares(options.overrideAmount, mode, entries)
          : splitResult;
      if (hasInvalidInput || !effectiveSplit?.ok) {
        const firstInvalidSplitInput =
          splitSectionRef.current?.querySelector<HTMLElement>(
            'input[aria-invalid="true"], input.fsl-split-row__input',
          ) ?? splitSectionRef.current;
        focusAndScroll(firstInvalidSplitInput);
        addAnotherRef.current = false;
        return;
      }
    }

    if (
      !options?.skipSmallAmountCheck &&
      !fxCurrency &&
      !sportShown &&
      effectiveAmount !== null &&
      effectiveAmount >= 1 &&
      effectiveAmount <= 999
    ) {
      setSmallAmountConfirm(effectiveAmount);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    const categoryKey = category?.kind === 'fixed' ? category.key : null;
    const trimmedNote = note.trim() || null;

    try {
      if (fromFund) {
        if (effectiveAmount === null || me === null) return;
        // Nobody owes a share: no entries, and whoever records it is the payer (the API sets that too).
        const body: ExpenseInput = {
          description: description.trim(),
          categoryKey,
          note: trimmedNote,
          amount: effectiveAmount,
          spentOn,
          payerId: me,
          mode: 'equal',
          entries: [],
          meta: { paidFromFund: true },
        };

        if (isEdit && expenseId) {
          await apiSend(`/api/trips/${tripId}/expenses/${expenseId}`, 'PATCH', body, tripId);
        } else {
          await apiSend(`/api/trips/${tripId}/expenses`, 'POST', body, tripId);
          if (view.me.kind === 'member' && myUserId) {
            const otherIncluded = isDirect ? [...included].filter((id) => id !== me) : [];
            writeLastDestination(myUserId, tripId, otherIncluded.length === 1 ? otherIncluded[0]! : null);
          }
        }
        await invalidateTripMutation(queryClient, tripId);
        finishSuccessfulSave();
      } else if (sportSelected) {
        let finalLocation = resolvedLocation;
        if (
          isPlanningMode &&
          locationChoice === '__new__' &&
          finalLocation &&
          can(actorOf(view), 'plan_session')
        ) {
          try {
            const locRes = await apiSend<{ location: TripLocationView }>(
              `/api/trips/${tripId}/locations`,
              'POST',
              {
                name: finalLocation.name,
                address: finalLocation.address,
                phone: finalLocation.phone ?? null,
                mapUrl: finalLocation.mapUrl ?? null,
              },
              tripId,
            );
            finalLocation = { ...finalLocation, locationId: locRes.location.id };
            setLocationChoice(locRes.location.id);
          } catch {
            // Keep inline snapshot if saving location fails
          }
        }

        if (isPlanningMode) {
          const body: ExpenseInput = {
            description: description.trim(),
            categoryKey,
            note: trimmedNote,
            amount: 0,
            spentOn,
            payerId,
            mode: 'amounts',
            entries: sportEntries.map((en) => ({
              participantId: en.participantId,
              value: 0,
            })),
            meta: {
              sport: {
                planning: true,
                location: finalLocation,
                courtSlots: activeCourtSlots,
                bookingCode: bookingCode.trim() || null,
                totalDuration: (suggestedDuration || totalDuration).trim() || null,
                bookingImageDataUrl,
                court: parsedCourt,
                shuttlecocks: [],
                extra: 0,
                rule: sportRule,
                entries: sportEntries,
                maleSlotRate: 0,
                femaleSlotRate: 0,
              },
            },
          };

          if (isEdit && expenseId) {
            await apiSend(`/api/trips/${tripId}/expenses/${expenseId}`, 'PATCH', body, tripId);
            await invalidateTripMutation(queryClient, tripId);
            leave();
          } else {
            const res = await apiSend<{ expenseId: string }>(`/api/trips/${tripId}/expenses`, 'POST', body, tripId);
            await invalidateTripMutation(queryClient, tripId);
            navigate(href(`/expenses/${res.expenseId}`), { replace: true });
          }
          return;
        }

        if (!sportResult || !sportResult.ok || sportTotal <= 0) return;
        const body: ExpenseInput = {
          description: description.trim(),
          categoryKey,
          note: trimmedNote,
          amount: sportTotal,
          spentOn,
          payerId,
          mode: 'amounts',
          entries: sportResult.shares.map((s) => ({
            participantId: s.participantId,
            value: s.amount,
          })),
          meta: {
            sport: {
              ...(isCompleteMode ? { planning: false } : {}),
              ...(finalLocation ? { location: finalLocation } : {}),
              ...(activeCourtSlots.length > 0 ? { courtSlots: activeCourtSlots } : {}),
              ...(bookingCode.trim() ? { bookingCode: bookingCode.trim() } : {}),
              ...((suggestedDuration || totalDuration).trim() ? { totalDuration: (suggestedDuration || totalDuration).trim() } : {}),
              ...(bookingImageDataUrl ? { bookingImageDataUrl } : {}),
              court: parsedCourt,
              shuttlecocks: parsedShuttlecocks,
              extra: parsedExtra,
              rule: sportRule,
              entries: sportEntries,
              maleSlotRate: sportResult.maleSlotRate,
              femaleSlotRate: sportResult.femaleSlotRate,
            },
          },
        };

        if (isEdit && expenseId) {
          await apiSend(`/api/trips/${tripId}/expenses/${expenseId}`, 'PATCH', body, tripId);
          await invalidateTripMutation(queryClient, tripId);
          finishSuccessfulSave();
        } else {
          const res = await apiSend<{ expenseId: string }>(`/api/trips/${tripId}/expenses`, 'POST', body, tripId);
          await invalidateTripMutation(queryClient, tripId);
          finishSuccessfulSave(() => navigate(href(`/expenses/${res.expenseId}`), { replace: true }));
        }
      } else {
        const finalAmount = effectiveAmount;
        if (finalAmount === null) return;
        const body: ExpenseInput = {
          description: description.trim(),
          categoryKey,
          note: trimmedNote,
          amount: finalAmount,
          spentOn,
          payerId,
          mode,
          entries,
          // The amount stays exact VND; the paid currency, its amount and rate ride along.
          ...(fxCurrency && parsedForeign !== null && fxRate !== null
            ? { fx: { currency: fxCurrency, amount: parsedForeign, rate: fxRate, rateMode: fxRateMode, rateSource: fxRateSource } }
            : {}),
        };

        if (isEdit && expenseId) {
          await apiSend(`/api/trips/${tripId}/expenses/${expenseId}`, 'PATCH', body, tripId);
          await invalidateTripMutation(queryClient, tripId);
          finishSuccessfulSave();
        } else {
          const res = await apiSend<{ expenseId: string; rootId?: string }>(
            `/api/trips/${tripId}/expenses`,
            'POST',
            body,
            tripId,
          );
          if (view.me.kind === 'member' && myUserId) {
            const otherIncluded = isDirect ? [...included].filter((id) => id !== me) : [];
            writeLastDestination(myUserId, tripId, otherIncluded.length === 1 ? otherIncluded[0]! : null);
          }
          const shouldLinkWallet =
            bookOn &&
            view.me.kind === 'member' &&
            payerId === view.me.participantId &&
            effectiveWalletChoice !== 'none';
          let linkFailed = false;
          if (shouldLinkWallet) {
            try {
              await apiSend(
                `/api/me/personal/group-links/${encodeURIComponent(res.rootId ?? res.expenseId)}`,
                'PUT',
                {
                  intent: 'shared',
                  walletId: effectiveWalletChoice,
                  tagIds: [],
                  excludeFromReports: false,
                },
              );
              writeLastWallet(effectiveWalletChoice);
              await Promise.all([
                invalidateTripMutation(queryClient, tripId),
                invalidateAfterQuickShare(queryClient, tripId),
              ]);
            } catch {
              linkFailed = true;
              await invalidateTripMutation(queryClient, tripId);
            }
          } else {
            await invalidateTripMutation(queryClient, tripId);
          }
          finishSuccessfulSave();
          // The group expense is saved and the form leaves; say on the snackbar that the wallet row is missing.
          if (linkFailed) showUndo({ message: t('entry.walletLinkFailed') });
        }
      }
    } catch (err) {
      addAnotherRef.current = false;
      setSubmitError(err);
      // The trip changed under the form: fetch it again so whoever left drops off the split, or so an
      // expense someone approved or edited meanwhile shows as it is now.
      if (err instanceof ApiClientError && (err.code === 'PERSON_LEFT' || err.code === 'ALREADY_HANDLED')) {
        void queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  /** Typing a new amount releases a locked bank total: the VND follows the unit rate again. */
  function changeAmountText(next: string) {
    setAmountText(next);
    if (fxRateMode === 'total') {
      setFxRateMode('rate');
      setLockedVndTotal(null);
      if (fxCurrency) setFxLockReleased(true);
    }
  }

  function applyCurrencyRate(next: CurrencyRateResult) {
    setFxLockReleased(false);
    if (next.currency === 'VND') {
      // Back in VND the amount box holds the VND it came to, as the strip showed it.
      if (fxCurrency && fxVndTotal !== null) setAmountText(fromEntryValue('amounts', fxVndTotal));
      setCurrency('VND');
      setFxRate(null);
      setFxRateMode('rate');
      setFxRateSource('manual');
      setLockedVndTotal(null);
      return;
    }
    // Typed digits stay as they are in the new currency.
    setCurrency(next.currency);
    setFxRate(next.rate);
    setFxRateMode(next.rateMode);
    setFxRateSource(next.rateSource);
    setLockedVndTotal(next.rateMode === 'total' ? next.lockedVndTotal : null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    addAnotherRef.current = false;
    void submitExpense();
  }

  function handlePickChoAi(next: ChoAiDestination) {
    const carry: AddCarry = {
      amountText,
      currency: fxCurrency ?? null,
      note: description,
      date: spentOn,
    };
    if (next.kind === 'me') {
      navigate('/entries/new?type=expense', { replace: true, state: addCarryState(carry) });
      return;
    }
    if (next.kind === 'group' && next.tripId !== tripId) {
      navigate(`/t/${encodeURIComponent(next.tripId)}/expenses/new`, {
        replace: true,
        state: addCarryState(carry),
      });
    }
  }

  const submitText = isPlanningMode
    ? t('sport.savePlanning')
    : isEdit
      ? t('expenseForm.save')
      : view.me.kind === 'guest'
        ? t('expense.sendForApproval')
        : t('expenseForm.add');

  const sportCards = (
    <>
        {isPlanningMode && (
          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(ev) => void handleBookingImageSelect(ev)}
            />
            <Button
              type="button"
              variant="secondary"
              loading={isExtracting}
              disabled={isExtracting}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl"
            >
              <Icon name="camera" size={18} />
              <span>
                {isExtracting
                  ? t('sport.extracting')
                  : view.aiBookingExtract
                    ? t('sport.extractFromImage')
                    : t('sport.includeProofImage')}
              </span>
            </Button>
            {bookingImageDataUrl && (
              <div className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-secondary text-secondary-foreground text-sm font-medium">
                <Icon name="check" size={16} />
                <span>{t('sport.includeProofImage')}</span>
                <button
                  type="button"
                  aria-label={t('common.cancel')}
                  className="inline-flex items-center justify-center size-11 min-h-11 min-w-11 rounded-full bg-transparent border-0 text-secondary-foreground hover:opacity-80 cursor-pointer p-0"
                  onClick={() => setBookingImageDataUrl(null)}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {(isPlanningMode || isCompleteMode) && sportShown && (
          <div className="fsl-sport-schedule-card rounded-xl border border-border bg-card p-3 flex flex-col gap-3">
            <div className="fsl-field flex flex-col gap-1.5">
              <Label htmlFor="sport-location" className="fsl-field-label text-foreground">
                {t('sport.locationLabel')}
              </Label>
              <NativeSelect
                id="sport-location"
                className="fsl-select"
                value={locationChoice}
                onChange={(e) => setLocationChoice(e.target.value)}
              >
                <NativeSelectOption value="">—</NativeSelectOption>
                {(view.locations ?? []).map((loc) => (
                  <NativeSelectOption key={loc.id} value={loc.id}>
                    {loc.name} · {loc.address}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="__new__">{t('sport.addLocation')}</NativeSelectOption>
              </NativeSelect>
            </div>

            {locationChoice === '__new__' && (
              <div className="flex flex-col gap-3 pt-1 border-t border-border">
                <div className="fsl-field flex flex-col gap-1.5">
                  <Label htmlFor="sport-loc-name" className="fsl-field-label text-foreground">
                    {t('sport.locationName')}
                  </Label>
                  <Input
                    ref={sportLocNameRef}
                    id="sport-loc-name"
                    type="text"
                    className="fsl-input"
                    maxLength={120}
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                  />
                </div>
                <div className="fsl-field flex flex-col gap-1.5">
                  <Label htmlFor="sport-loc-address" className="fsl-field-label text-foreground">
                    {t('sport.locationAddress')}
                  </Label>
                  <Input
                    ref={sportLocAddressRef}
                    id="sport-loc-address"
                    type="text"
                    className="fsl-input"
                    maxLength={200}
                    value={locAddress}
                    onChange={(e) => setLocAddress(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="fsl-field flex flex-col gap-1.5">
                    <Label htmlFor="sport-loc-phone" className="fsl-field-label text-foreground">
                      {t('sport.locationPhone')}
                    </Label>
                    <Input
                      id="sport-loc-phone"
                      type="tel"
                      className="fsl-input"
                      maxLength={30}
                      value={locPhone}
                      onChange={(e) => setLocPhone(e.target.value)}
                    />
                  </div>
                  <div className="fsl-field flex flex-col gap-1.5">
                    <Label htmlFor="sport-loc-map" className="fsl-field-label text-foreground">
                      {t('sport.locationMapUrl')}
                    </Label>
                    <Input
                      id="sport-loc-map"
                      type="url"
                      className="fsl-input"
                      maxLength={500}
                      value={locMapUrl}
                      onChange={(e) => setLocMapUrl(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="fsl-field flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="fsl-field-label text-sm font-medium text-foreground">{t('sport.courtSlotsLabel')}</span>
                {courtSlots.length > 0 && (
                  <span className="text-xs font-semibold text-primary">
                    {t('sport.courtCount', { count: courtSlots.length })}
                  </span>
                )}
              </div>

              {courtSlots.map((slot, idx) => {
                const parsed = parseStartAndDuration(slot.timeRange);
                const currentStart = parsed?.startTime ?? (recentStartTimes[0] || '18:00');
                const currentDuration = parsed?.durationHours ?? 2;
                const formattedRange = formatTimeRange(currentStart, currentDuration);

                const handleUpdateSlot = (newStart: string, newDuration: number) => {
                  const updatedRange = formatTimeRange(newStart, newDuration);
                  setCourtSlots((rows) =>
                    rows.map((r, i) => (i === idx ? { ...r, timeRange: updatedRange } : r)),
                  );
                };

                return (
                  <div key={idx} className="flex flex-col gap-2 p-3 rounded-xl border border-border bg-background">
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        type="text"
                        className="fsl-input max-w-[140px]"
                        placeholder={t('sport.courtNamePlaceholder')}
                        aria-label={t('sport.courtNameIndex', { index: idx + 1 })}
                        maxLength={40}
                        value={slot.courtName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCourtSlots((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, courtName: val } : r)),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.preventDefault();
                        }}
                      />
                      <button
                        type="button"
                        className="inline-flex items-center justify-center size-11 shrink-0 rounded-full bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        aria-label={t('sport.removeCourtIndex', { index: idx + 1 })}
                        onClick={() => setCourtSlots((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        <Icon name="x" size={16} />
                      </button>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                        <span>{t('sport.startTimeLabel')}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Input
                          type="time"
                          className="fsl-input w-[110px] text-center font-semibold"
                          value={currentStart}
                          aria-label={t('sport.timeRangeIndex', { index: idx + 1 })}
                          onChange={(e) => {
                            if (e.target.value) {
                              handleUpdateSlot(e.target.value, currentDuration);
                            }
                          }}
                        />
                        {recentStartTimes.map((time) => {
                          const isSelected = currentStart === time;
                          return (
                            <button
                              key={time}
                              type="button"
                              className={cn(
                                'inline-flex items-center justify-center min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                                isSelected
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-card text-foreground border-border hover:bg-muted',
                              )}
                              onClick={() => handleUpdateSlot(time, currentDuration)}
                            >
                              {time}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="text-xs font-medium text-muted-foreground">
                        <span>{t('sport.durationLabel')}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1, 1.5, 2, 2.5, 3].map((dur) => {
                          const isSelected = Math.abs(currentDuration - dur) < 0.01;
                          const durLabel = `${dur}h`;
                          return (
                            <button
                              key={dur}
                              type="button"
                              className={cn(
                                'inline-flex items-center justify-center min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                                isSelected
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-card text-foreground border-border hover:bg-muted',
                              )}
                              onClick={() => handleUpdateSlot(currentStart, dur)}
                            >
                              {durLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-xs text-muted-foreground pt-0.5">
                      {t('sport.calculatedRange', { range: formattedRange })}
                    </div>
                  </div>
                );
              })}

              <div>
                <button
                  type="button"
                  className="fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  onClick={() => {
                    setCourtSlots((rows) => {
                      const lastRow = rows[rows.length - 1];
                      let nextTime = '';
                      if (lastRow && lastRow.timeRange.trim()) {
                        nextTime = lastRow.timeRange.trim();
                      } else {
                        const defaultStart = recentStartTimes[0] || '18:00';
                        nextTime = formatTimeRange(defaultStart, 2);
                      }
                      return [
                        ...rows,
                        { courtName: t('sport.defaultCourtName', { index: rows.length + 1 }), timeRange: nextTime },
                      ];
                    });
                  }}
                >
                  {t('sport.addCourtSlot')}
                </button>
              </div>
            </div>

            <div className="fsl-field flex flex-col gap-1.5">
              <Label htmlFor="sport-booking-code" className="fsl-field-label text-foreground">
                {t('sport.bookingCodeLabel')}
              </Label>
              <Input
                id="sport-booking-code"
                type="text"
                className="fsl-input"
                placeholder={t('sport.bookingCodePlaceholder')}
                maxLength={40}
                value={bookingCode}
                onChange={(e) => setBookingCode(e.target.value)}
              />
            </div>

            {suggestedDuration && (
              <div className="fsl-sport-duration-banner inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-secondary text-secondary-foreground text-sm font-semibold">
                <Icon name="clock" size={16} />
                <span>
                  {t('sport.totalDurationBanner', {
                    duration: suggestedDuration,
                    range: overallRangeText,
                    courts: activeCourtSlots.length,
                  })}
                </span>
              </div>
            )}
          </div>
        )}

        {isPlanningMode && sportShown && <TurnoutCard tripId={tripId} entries={sportEntries} people={formPeople} />}

        {sportShown ? (
          <div className={cn('fsl-sport-costs-card rounded-xl border border-border bg-card p-3 flex flex-col gap-3')}>
            <h3 className={cn('fsl-sport-costs-title m-0 text-base font-semibold text-foreground')}>{t('sport.costsTitle')}</h3>

            <div className={cn('fsl-field flex flex-col gap-1.5')}>
              <Label htmlFor="sport-court" className={cn('fsl-field-label text-foreground')}>
                {t('sport.court')}
              </Label>
              <Input
                ref={sportCourtInputRef}
                id="sport-court"
                type="text"
                inputMode="decimal"
                className="fsl-input fsl-input--amount font-semibold tabular-nums"
                placeholder="0"
                value={courtText}
                onChange={(e) => setCourtText(e.target.value)}
              />
              {parsedCourt > 0 && (
                <div className={cn('fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground')}>
                  {formatVnd(parsedCourt)}
                </div>
              )}
              {hasAttemptedSubmit && !isPlanningMode && !isSportAmountValid && (
                <div id="sport-court-error" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
                  {t('expenseForm.amountInvalid')}
                </div>
              )}
            </div>

            {!isPlanningMode && shuttleRows.length > 0 && (
              <div className={cn('fsl-sport-shuttle-section flex flex-col gap-2')}>
                <span className={cn('fsl-field-label text-sm font-medium text-foreground')}>{t('sport.shuttlecocks')}</span>
                {shuttleRows.map((row, idx) => {
                  const qty = parseInt(row.qty, 10) || 0;
                  const unitPrice = parseVnd(row.unitPrice) || 0;
                  const subtotal = qty * unitPrice;

                  return (
                    <div key={idx} className={cn('fsl-shuttle-row flex items-center gap-2')}>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        className="fsl-input fsl-input--qty w-16 px-2 text-center"
                        aria-label={t('sport.qty')}
                        placeholder="1"
                        value={row.qty}
                        onChange={(e) => {
                          const val = e.target.value;
                          setShuttleRows((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, qty: val } : r)),
                          );
                        }}
                      />
                      <span className={cn('fsl-shuttle-times text-base text-muted-foreground select-none')} aria-hidden="true">×</span>
                      <Input
                        type="text"
                        inputMode="decimal"
                        className="fsl-input fsl-input--unit-price flex-1 tabular-nums"
                        aria-label={t('sport.unitPrice')}
                        placeholder="26.67k"
                        value={row.unitPrice}
                        onChange={(e) => {
                          const val = e.target.value;
                          setShuttleRows((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, unitPrice: val } : r)),
                          );
                        }}
                      />
                      <span className={cn('fsl-shuttle-subtotal text-sm font-semibold tabular-nums text-foreground min-w-[70px] text-right whitespace-nowrap')}>
                        {formatVnd(subtotal)}
                      </span>
                      <button
                        type="button"
                        className={cn(
                          'fsl-shuttle-remove inline-flex items-center justify-center size-11 shrink-0 rounded-lg bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        )}
                        aria-label={t('sport.removeShuttleRow', { n: idx + 1 })}
                        onClick={() => {
                          setShuttleRows((rows) => rows.filter((_, i) => i !== idx));
                        }}
                      >
                        <Icon name="x" size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {!isPlanningMode && showExtra && (
              <div className={cn('fsl-field flex flex-col gap-1.5')}>
                <Label htmlFor="sport-extra" className={cn('fsl-field-label text-foreground')}>
                  {t('sport.extra')}
                </Label>
                <div className={cn('fsl-extra-row flex items-center gap-2')}>
                  <Input
                    id="sport-extra"
                    type="text"
                    inputMode="decimal"
                    className="fsl-input flex-1 tabular-nums"
                    aria-label={t('sport.extra')}
                    placeholder="0"
                    value={extraText}
                    onChange={(e) => setExtraText(e.target.value)}
                  />
                  <button
                    type="button"
                    className={cn(
                      'fsl-extra-remove inline-flex items-center justify-center size-11 shrink-0 rounded-lg bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                    )}
                    aria-label={t('sport.removeExtraFee')}
                    onClick={() => {
                      setShowExtra(false);
                      setExtraText('');
                    }}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>
                {parsedExtra > 0 && (
                  <div className={cn('fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground')}>
                    {formatVnd(parsedExtra)}
                  </div>
                )}
              </div>
            )}

            {!isPlanningMode && (
              <div className={cn('fsl-sport-actions-row flex items-center gap-2 flex-wrap')}>
                {shuttleRows.length < 3 && (
                  <button
                    type="button"
                    className={cn(
                      'fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                    )}
                    onClick={() => {
                      setShuttleRows((rows) => [...rows, { qty: '1', unitPrice: '' }]);
                    }}
                  >
                    + {t('sport.addShuttlecock')}
                  </button>
                )}
                {!showExtra && (
                  <button
                    type="button"
                    className={cn(
                      'fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                    )}
                    onClick={() => setShowExtra(true)}
                  >
                    + {t('sport.addExtraFee')}
                  </button>
                )}
              </div>
            )}

            <div className={cn('fsl-sport-total-bar flex items-center justify-between px-3 py-2 bg-muted rounded-xl mt-1 text-sm text-foreground')}>
              <span className={cn('fsl-sport-total-bar__slots text-muted-foreground')}>
                {t('sport.totalBar', {
                  slots: totalMaleSlots + totalFemaleSlots,
                  f: totalFemaleSlots,
                  m: totalMaleSlots,
                })}
              </span>
              {(!isPlanningMode || sportTotal > 0) && (
                <span className={cn('fsl-sport-total-bar__total tabular-nums text-foreground font-semibold whitespace-nowrap')}>
                  <span className={cn('fsl-sport-total-bar__label font-normal text-muted-foreground')}>{t('sport.totalLabel')}:</span>{' '}
                  <strong>{formatVnd(sportTotal)}</strong>
                </span>
              )}
            </div>
          </div>
        ) : null}
    </>
  );

  const saveAndAddHintId = 'expense-save-and-add-hint';
  const saveReasonId = 'group-save-reason';
  const showSaveTitleReason = !isDescriptionValid && !blockedByMessage && !isSubmitting;
  const handleKeypadDone = (minor: number) => {
    const formatted = formatKeypadValue(minor, amountCurrency);
    if (formatted !== amountText) {
      changeAmountText(formatted);
    }
    setKeypadOpen(false);
  };

  const handleKeypadClose = () => {
    setKeypadOpen(false);
  };

  const handleKeypadEscape = () => {
    setKeypadOpen(false);
    amountButtonRef.current?.focus();
  };

  const spokenAmount =
    fxCurrency && parsedForeign !== null
      ? formatMoneyCode(parsedForeign, fxCurrency)
      : parsedAmount !== null
        ? formatVnd(parsedAmount)
        : amountText || '0';

  const showFxAmountError = (hasAttemptedSubmit || amountText.trim() !== '') && parsedForeign === null;
  const showVndAmountError = (hasAttemptedSubmit || amountText.trim() !== '') && parsedAmount === null;

  return (
    <>
      <Screen
        title={isDirect && !isEdit ? t('home.newExpense') : title}
        onBack={leave}
        bottomBar={
          effectiveKeypadOpen ? undefined : (
            <>
              {submitError ? <InlineError error={formatSubmitError(submitError)} /> : null}
              {goneNames.length > 0 && (
                <p className={cn('fsl-expense-form__gone m-0 mb-2 text-center text-sm leading-snug text-muted-foreground')} role="status">
                  {t('expenseForm.peopleLeft', { names: goneNames.join(', ') })}
                </p>
              )}
              {showSaveTitleReason && (
                <p
                  id={saveReasonId}
                  data-testid="group-save-reason"
                  className="m-0 mb-2 text-center text-sm leading-snug text-muted-foreground"
                >
                  {t('entry.groupNoteRequired')}
                </p>
              )}
              <div className="flex items-stretch gap-2">
                <Button
                  type="submit"
                  form="expense-form"
                  variant="primary"
                  block
                  className="min-w-0 flex-1"
                  loading={isSubmitting && !addAnotherRef.current}
                  disabled={isSubmitting || blockedByMessage}
                  aria-describedby={showSaveTitleReason ? saveReasonId : undefined}
                  onClick={() => {
                    addAnotherRef.current = false;
                  }}
                >
                  {submitText}
                </Button>
                {canSaveAndAdd && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-auto min-h-11 shrink-0"
                      loading={isSubmitting && addAnotherRef.current}
                      disabled={isSubmitting || blockedByMessage}
                      data-testid="expense-save-and-add"
                      title={t('expense.saveAndAddHint')}
                      aria-describedby={saveAndAddHintId}
                      onClick={() => {
                        addAnotherRef.current = true;
                        void submitExpense();
                      }}
                    >
                      <Icon name="plus" size={18} />
                      {t('expense.saveAndAdd')}
                    </Button>
                    <span id={saveAndAddHintId} className="sr-only">
                      {t('expense.saveAndAddHint')}
                    </span>
                  </>
                )}
              </div>
            </>
          )
        }
      >
        <form
          id="expense-form"
          onSubmit={handleSubmit}
          className={cn(
            'fsl-expense-form flex flex-col gap-4 w-full',
            Boolean(submitError || goneNames.length > 0) && 'fsl-expense-form--bar-error max-lg:pb-24',
          )}
        >
          {!isDirect && switcher}

          {draftRestored && canUseDraft && (
            <div
              data-testid="expense-draft-notice"
              role="status"
              className="rounded-xl bg-secondary text-secondary-foreground px-4 py-2 flex items-center justify-between gap-3"
            >
              <span className="text-sm font-medium">{t('expense.draftRestored')}</span>
              <Button
                type="button"
                variant="ghost"
                data-testid="expense-draft-discard"
                className="min-h-11 shrink-0 text-secondary-foreground hover:bg-card/50"
                onClick={handleDiscardDraft}
              >
                {t('expense.draftDiscard')}
              </Button>
            </div>
          )}

          {!sportShown && (
            <div ref={amountAreaRef} className="flex flex-col gap-1.5">
              <AmountField
                label={t('expenseForm.amount')}
                value={amountText}
                currency={amountCurrency}
                tone="neutral"
                inputId="expense-amount"
                inputRef={amountInputRef}
                errorId={(fxCurrency ? showFxAmountError : showVndAmountError) ? 'expense-amount-error' : undefined}
                parseValue={fxCurrency ? (text) => parseForeignAmount(text, fxCurrency) : parseGroupAmount}
                sanitizeValue={fxCurrency ? (raw) => sanitizeForeignAmount(raw, fxCurrency) : sanitizeGroupAmount}
                testId="amount-display"
                inputTestId="amount-input"
                onChange={changeAmountText}
                onCurrencyClick={isMultiCurrencyTrip ? () => setFxSheet('currency') : undefined}
                currencyDisabled={isSubmitting}
                currencyLabel={t('fx.form.currencyButton', { currency: `${amountCurrency} ${CURRENCIES[amountCurrency].symbol}` })}
                tap={
                  useTouchKeypad
                    ? {
                        onOpen: () => {
                          setKeypadOpen(true);
                          setKeypadFocusToken((n) => n + 1);
                        },
                        expanded: effectiveKeypadOpen,
                        ariaLabel: t('personalEntry.amountLabel', { amount: spokenAmount }),
                        buttonRef: amountButtonRef,
                      }
                    : undefined
                }
                topSlot={
                  showWalletChip ? (
                    <button
                      type="button"
                      data-testid="group-wallet-chip"
                      aria-label={`${t('personalEntry.wallet')}: ${walletChipText}`}
                      disabled={!payerIsMe || isSubmitting}
                      onClick={() => setWalletSheetOpen(true)}
                      className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full bg-muted text-sm font-semibold border-0 text-foreground cursor-pointer transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {payerIsMe && selectedWallet ? (
                        <WalletIcon icon={selectedWallet.icon} size="xs" />
                      ) : (
                        <Icon name="wallet" size={16} className="text-muted-foreground shrink-0" />
                      )}
                      <span className="truncate max-w-[160px]">{walletChipText}</span>
                      {payerIsMe && <Icon name="chevronDown" size={14} className="text-muted-foreground shrink-0" />}
                    </button>
                  ) : undefined
                }
              />
              {fxCurrency ? (
                <>
                  <FxRateStrip
                    currency={fxCurrency}
                    rate={fxRate}
                    vndTotal={fxVndTotal}
                    bankTotal={fxRateMode === 'total' && lockedVndTotal !== null}
                    disabled={isSubmitting}
                    onClick={() => setFxSheet('rate')}
                  />
                  <p data-testid="fx-lock-released" role="status" className={cn(fxLockReleased ? 'm-0 px-1 text-sm text-muted-foreground' : 'sr-only')}>
                    {fxLockReleased ? t('fx.form.lockReleased') : null}
                  </p>
                  {showFxAmountError && (
                    <div id="expense-amount-error" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
                      {t('fx.amountInvalid')}
                    </div>
                  )}
                  {parsedForeign !== null && fxRate !== null && fxVndTotal === null && (
                    <div data-testid="fx-over-limit" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
                      {t('fx.form.overLimit')}
                    </div>
                  )}
                </>
              ) : (
              <>
              {!useTouchKeypad && parsedAmount !== null && (
                <div className={cn('fsl-amount-preview px-1 text-sm font-semibold tabular-nums text-muted-foreground')}>
                  {formatVnd(parsedAmount)}
                </div>
              )}
              {showVndAmountError ? (
                <div id="expense-amount-error" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
                  {t('expenseForm.amountInvalid')}
                </div>
              ) : !useTouchKeypad ? (
                <div id="expense-amount-hint" className={cn('fsl-field-hint px-1 text-sm text-muted-foreground')}>
                  {t('expenseForm.amountHint')}
                </div>
              ) : null}
              {parsedAmount !== null && parsedAmount >= 1 && parsedAmount <= 999 && (
                <AmountSuggestionChips
                  value={amountText}
                  currency="VND"
                  onSelect={(next) => setAmountText(next)}
                  chipClassName="border border-border"
                />
              )}
              </>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div
              data-testid="group-essentials"
              className="rounded-xl bg-card divide-y divide-border"
            >
              <div className="min-h-11 px-4 flex items-center gap-2">
                <Label
                  htmlFor="expense-what-for"
                  className="text-sm font-medium text-muted-foreground shrink-0"
                >
                  {t('entry.whatFor')}
                </Label>
                {description.trim() === '' && (
                  <span aria-hidden="true" className="shrink-0">
                    <Pill tone="warning">{t('entry.required')}</Pill>
                  </span>
                )}
                <NoteCombobox
                  id="expense-what-for"
                  inputRef={titleInputRef}
                  testId="shared-title-input"
                  value={description}
                  onChange={(v) => {
                    setDescription(v);
                    if (titleError) setTitleError(null);
                  }}
                  placeholder={t('entry.noteRequiredPlaceholder')}
                  suggestions={noteSuggestions}
                  heading={noteSuggestionsHeading}
                  categoryInfo={noteCategoryInfo}
                  onPick={handlePickNoteSuggestion}
                  required
                  describedBy={titleError ? 'expense-what-for-error' : undefined}
                  invalid={Boolean(titleError)}
                  maxLength={80}
                  className="fsl-input truncate"
                />
              </div>

              <button
                type="button"
                data-testid="group-category-row"
                onClick={() => setCategorySheetOpen(true)}
                className="w-full min-h-11 px-4 flex items-center gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="text-sm font-medium text-muted-foreground flex-1">
                  {t('personalEntry.categoryLine')}
                </span>
                {categoryFromNote && (
                  <span
                    data-testid="group-category-from-note"
                    className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
                  >
                    {t('entry.categoryFromNote')}
                  </span>
                )}
                <span className="flex items-center gap-1.5 min-w-0">
                  <Icon
                    name={categoryIconName(categoryIcon, 'expense')}
                    size={18}
                    className="text-muted-foreground shrink-0"
                  />
                  <span className="text-base font-medium text-foreground truncate">
                    {categoryLabel}
                  </span>
                  <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                </span>
              </button>

              <EntryDateRow
                date={spentOn}
                time={null}
                onChange={(next) => setSpentOn(next.date)}
                showTime={false}
              />
            </div>
            {titleError && (
              <p id="expense-what-for-error" role="alert" className="fsl-field-error text-sm text-danger m-0 px-1">
                {titleError}
              </p>
            )}
          </div>

          <section
            data-testid="group-cho-ai"
            aria-label={t('entry.choAi')}
            className="flex flex-col gap-2"
          >
            <div
              data-testid="shared-details-card"
              className="rounded-xl bg-card divide-y divide-border overflow-hidden"
            >
              {canSwitchGroup ? (
                <button
                  type="button"
                  data-testid="group-cho-ai-group"
                  aria-haspopup="dialog"
                  aria-expanded={choAiOpen}
                  onClick={() => setChoAiOpen(true)}
                  className="w-full min-h-11 px-4 flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="text-sm font-medium text-muted-foreground shrink-0">
                    {t('entry.groupRow')}
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="text-base font-semibold text-foreground truncate">
                      {view.trip.name}
                    </span>
                    <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                  </span>
                </button>
              ) : (
                <div
                  data-testid="group-cho-ai-group"
                  className="min-h-11 px-4 flex items-center justify-between gap-3"
                >
                  <span className="text-sm font-medium text-muted-foreground shrink-0">
                    {t('entry.groupRow')}
                  </span>
                  <span className="text-base font-semibold text-foreground truncate">
                    {view.trip.name}
                  </span>
                </div>
              )}
              <div className="min-h-11 px-4 flex items-center justify-between gap-3">
                <Label htmlFor="expense-paid-by" className="fsl-field-label text-sm font-medium text-muted-foreground shrink-0">
                  {t('expenseForm.paidBy')}
                </Label>
                <div className="relative flex items-center min-w-0">
                  <NativeSelect
                    id="expense-paid-by"
                    data-testid="shared-payer-row"
                    className="fsl-select w-auto min-w-0 [&>select]:border-0 [&>select]:bg-transparent [&>select]:text-right [&>select]:font-semibold [&>select]:pl-0 [&>select]:pr-6 [&>[data-slot=native-select-icon]]:hidden"
                    value={payer}
                    onChange={(e) => {
                      const next = e.target.value;
                      // The sport cost card turns into the plain Amount field: a total typed there carries over.
                      if (next === FUND_PAYER && sportSelected && sportTotal > 0) {
                        setAmountText(fromEntryValue('amounts', sportTotal));
                      }
                      setPayerId(next);
                    }}
                  >
                    {payer === '' && (
                      <NativeSelectOption value="" disabled>
                        {t('expenseForm.choosePayer')}
                      </NativeSelectOption>
                    )}
                    {offerFund && (
                      <NativeSelectOption value={FUND_PAYER}>{t('fund.payerOption', { amount: formatVnd(available) })}</NativeSelectOption>
                    )}
                    {formPeople.map((person) => (
                      <NativeSelectOption key={person.id} value={person.id}>
                        {person.id === me ? t('expenseForm.me', { name: person.name }) : person.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <Icon name="chevronRight" size={18} className="pointer-events-none absolute right-0 text-muted-foreground shrink-0" />
                </div>
              </div>
            </div>
            {hasAttemptedSubmit && !isPayerValid && (
              <div id="expense-payer-error" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
                {t('expenseForm.choosePayer')}
              </div>
            )}

            <div ref={splitSectionRef} className={cn('fsl-expense-form__split-section flex flex-col gap-2')}>
              <h2 className={cn('fsl-section-heading text-sm font-semibold text-muted-foreground m-0')}>{t('splitSheet.title')}</h2>
            {fromFund ? (
              <FundPaidPanel available={available} after={parsedAmount === null ? null : fundCheck.after} over={fundCheck.over} />
            ) : (
            <>
              <SplitBetween people={formPeople} chosen={included} me={me} onOpen={() => setPeopleSheetOpen(true)} />

              {!isPlanningMode && (
                <SplitModePicker
                  value={mode}
                  onChange={(m) => {
                    setSportSelected(false);
                    setMode(m);
                  }}
                  showSport={view.trip.preset === 'sport' || Boolean(expense?.meta?.sport)}
                  sportSelected={sportSelected}
                  onSelectSport={() => setSportSelected(true)}
                />
              )}

              {sportSelected && !isPlanningMode ? (
                <div className={cn('fsl-sport-rule-section flex flex-col gap-2 mt-2')}>
                  <div
                    role="radiogroup"
                    aria-label={t('sport.ruleTitle')}
                    className={cn('fsl-sport-rule-picker flex bg-muted rounded-xl p-1 gap-1')}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={ruleKind === 'equal'}
                      className={cn(
                        'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        ruleKind === 'equal'
                          ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                      onClick={() => setRuleKind('equal')}
                    >
                      <span aria-hidden="true">=</span>
                      <span>{t('sport.ruleEqual')}</span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={ruleKind === 'discount'}
                      className={cn(
                        'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        ruleKind === 'discount'
                          ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                      onClick={() => setRuleKind('discount')}
                    >
                      <span aria-hidden="true">+/−</span>
                      <span>{t('sport.ruleDiscount')}</span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={ruleKind === 'ratio'}
                      className={cn(
                        'fsl-sport-rule-btn flex-1 min-w-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        ruleKind === 'ratio'
                          ? 'fsl-sport-rule-btn--active bg-card text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                      onClick={() => setRuleKind('ratio')}
                    >
                      <Icon name="pie" size={16} />
                      <span>{t('sport.ruleRatio')}</span>
                    </button>
                  </div>

                  {ruleKind === 'discount' && (
                    <div className={cn('fsl-sport-rule-input-row flex items-center gap-2 mt-1')}>
                      <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
                      <Label htmlFor="sport-female-discount" className={cn('fsl-sport-rule-label text-foreground')}>
                        {t('sport.femaleDiscountLabel')}
                      </Label>
                      <Input
                        id="sport-female-discount"
                        type="text"
                        inputMode="decimal"
                        placeholder="15k"
                        className="fsl-input fsl-input--discount w-[120px] tabular-nums"
                        value={discountText}
                        onChange={(e) => setDiscountText(e.target.value)}
                      />
                    </div>
                  )}

                  {ruleKind === 'ratio' && (
                    <div className={cn('fsl-sport-rule-input-row flex items-center gap-2 mt-1')}>
                      <Icon name="mars" size={16} className={cn('fsl-sport-rule-icon--male text-muted-foreground shrink-0')} />
                      <Input
                        type="text"
                        inputMode="decimal"
                        aria-label={t('sport.maleWeightLabel')}
                        className="fsl-input fsl-input--ratio w-20 px-2 text-center tabular-nums"
                        value={maleWeightText}
                        onChange={(e) => setMaleWeightText(e.target.value)}
                      />
                      <span aria-hidden="true">:</span>
                      <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
                      <Input
                        type="text"
                        inputMode="decimal"
                        aria-label={t('sport.femaleWeightLabel')}
                        className="fsl-input fsl-input--ratio w-20 px-2 text-center tabular-nums"
                        value={femaleWeightText}
                        onChange={(e) => setFemaleWeightText(e.target.value)}
                      />
                    </div>
                  )}

                  <div className={cn('fsl-sport-slot-summary text-sm text-muted-foreground tabular-nums mt-1')}>
                    {t('sport.slotSummary', {
                      m: formatVnd(sportResult?.ok ? sportResult.maleSlotRate : 0),
                      f: formatVnd(sportResult?.ok ? sportResult.femaleSlotRate : 0),
                    })}
                  </div>
                </div>
              ) : !isPlanningMode ? (
                <>
                  <p className={cn('fsl-split-caption m-0 text-sm leading-snug text-muted-foreground tabular-nums')}>{caption}</p>
                  {fxCurrency && (mode === 'amounts' || mode === 'adjust') && (
                    <p className={cn('fsl-split-currency-hint m-0 text-sm leading-snug text-muted-foreground')}>
                      {t('fx.splitCurrencyHint', { code: fxCurrency })}
                    </p>
                  )}
                </>
              ) : null}

              {sportSelected && !isPlanningMode && sportResult && !sportResult.ok && (
                <div role="alert" className={cn('fsl-split-error mt-1 text-sm font-medium leading-snug text-danger')}>
                  {t(`splitError.${sportResult.error}` as MessageKey)}
                </div>
              )}

              <div className={cn('fsl-card rounded-xl bg-card border border-border overflow-hidden')}>
                {formPeople.filter((person) => included.has(person.id)).map((person) => {
                  const shareAmount = liveShares.get(person.id);
                  const fxShareAmount = liveFxShares.get(person.id);
                  const isInputInvalid = Boolean(inputErrors[person.id]);

                  if (sportSelected) {
                    const effectiveGender = getEffectiveGender(person.id, person.gender);
                    const baseFemale = effectiveGender === 'F' ? 1 : 0;
                    const baseMale = effectiveGender === 'F' ? 0 : 1;
                    const guest = sportGuests[person.id] ?? {
                      guestFemaleSlots: 0,
                      guestMaleSlots: 0,
                      fixedText: '',
                    };
                    const fSlots = baseFemale + guest.guestFemaleSlots;
                    const mSlots = baseMale + guest.guestMaleSlots;
                    const isFixed = guest.fixedText.trim() !== '' && parseVnd(guest.fixedText) !== null;
                    const isAdminOrOrganiser = Boolean(view.me.isAdmin || view.me.isOrganiser);

                    let badgeText = '';
                    if (isFixed) {
                      badgeText = t('sport.fixedBadge');
                    } else if (mSlots === 1 && fSlots === 0) {
                      badgeText = t('sport.oneMale');
                    } else if (fSlots === 1 && mSlots === 0) {
                      badgeText = t('sport.oneFemale');
                    } else {
                      badgeText = t('sport.slotsBadge', { f: fSlots, m: mSlots });
                    }

                    return (
                      <div
                        key={person.id}
                        className={cn(
                          'fsl-split-row fsl-split-row--sport flex flex-col items-stretch gap-3 px-4 py-2 border-b border-border last:border-b-0 min-h-[52px]',
                        )}
                        data-testid={`split-row-${person.name}`}
                      >
                        <div className={cn('fsl-split-row__main flex items-center gap-3 min-h-[52px] w-full')}>
                          <Avatar name={person.name} avatarUrl={person.avatarUrl} size="sm" />
                          <span className={cn('fsl-split-row__name flex-1 min-w-0 font-semibold text-base text-foreground truncate')}>
                            {person.id === me
                              ? t('expenseForm.me', { name: person.name })
                              : person.name}
                          </span>
                          {person.status === 'left' && <Pill tone="neutral">{t('people.leftBadge')}</Pill>}
                          {isPlanningMode && backIds.has(person.id) && (
                            <Link
                              to={href('/awards')}
                              className="fsl-back-pill inline-flex min-h-11 items-center shrink-0 animate-[fsl-tap-pop_260ms_ease-out] motion-reduce:animate-none"
                              data-testid={`back-pill-${person.id}`}
                            >
                              <Pill tone="success">{t('turnout.back')}</Pill>
                            </Link>
                          )}

                          {isAdminOrOrganiser ? (
                            <Popover
                              open={genderPopoverId === person.id}
                              onOpenChange={(open) => setGenderPopoverId(open ? person.id : null)}
                            >
                              {/* Gender pill look (DESIGN.md); the label leads with the visible slots so a screen reader says them too. */}
                              <PopoverTrigger asChild>
                              <button
                                type="button"
                                className={cn(
                                  // The gender pill's look (DESIGN.md): a 28px Muted Fill pill whose invisible ::after makes the tap area 44px.
                                  'fsl-sport-badge fsl-sport-badge--interactive relative inline-flex items-center h-7 px-2.5 rounded-full border-0 bg-muted text-foreground text-sm font-semibold tabular-nums shrink-0 cursor-pointer select-none after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[\'\'] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                )}
                                data-testid={`gender-badge-${person.id}`}
                                aria-label={`${badgeText} · ${t('sport.editGender')}`}
                              >
                                {badgeText}
                              </button>
                              </PopoverTrigger>
                                <PopoverContent
                                  align="start"
                                  collisionPadding={8}
                                  className={cn('fsl-gender-popover w-auto flex-row gap-1 p-1 rounded-xl')}
                                  aria-label={t('sport.editGender')}
                                >
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-gender-popover__btn inline-flex items-center gap-1.5 px-3 py-1 min-h-11 bg-transparent border border-border rounded-lg text-sm font-medium text-foreground cursor-pointer hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                    )}
                                    onClick={() => handleUpdateGender(person.id, 'M')}
                                  >
                                    <Icon name="mars" size={14} />
                                    <span>{t('people.genderMale')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-gender-popover__btn inline-flex items-center gap-1.5 px-3 py-1 min-h-11 bg-transparent border border-border rounded-lg text-sm font-medium text-foreground cursor-pointer hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                    )}
                                    onClick={() => handleUpdateGender(person.id, 'F')}
                                  >
                                    <Icon name="venus" size={14} />
                                    <span>{t('people.genderFemale')}</span>
                                  </button>
                                </PopoverContent>
                            </Popover>
                          ) : (
                            <span className={cn('fsl-sport-badge inline-flex items-center px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-xs font-medium tabular-nums shrink-0')}>{badgeText}</span>
                          )}

                          <button
                            type="button"
                            className={cn(
                              'fsl-sport-share-btn inline-flex items-center gap-1.5 min-h-11 px-3 py-1 bg-transparent border border-border rounded-xl text-base font-semibold tabular-nums text-foreground cursor-pointer shrink-0 hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            )}
                            data-testid={`sport-share-btn-${person.id}`}
                            aria-expanded={openDrawerId === person.id}
                            onClick={() =>
                              setOpenDrawerId(openDrawerId === person.id ? null : person.id)
                            }
                          >
                            {!isPlanningMode && <span>{displayShare(shareAmount ?? 0)}</span>}
                            <Icon name="edit" size={14} />
                          </button>
                        </div>

                        {openDrawerId === person.id && (
                          <div className={cn('fsl-sport-drawer flex flex-col gap-3 p-3 bg-muted rounded-xl mt-2 w-full')}>
                            <div className={cn('fsl-sport-drawer__guest-section flex flex-col gap-2', !isPlanningMode && 'pb-2 border-b border-border')}>
                              <div className={cn('fsl-sport-drawer__title text-sm font-semibold text-foreground mb-1')}>{t('sport.bringsGuest')}</div>
                              <div className={cn('fsl-sport-drawer__stepper-row flex items-center justify-between gap-2')}>
                                <div className={cn('fsl-sport-drawer__stepper-label flex items-center gap-2 text-sm text-foreground')}>
                                  <Icon name="venus" size={16} className={cn('fsl-sport-rule-icon--female text-muted-foreground shrink-0')} />
                                  <span>{t('sport.femaleGuest')}</span>
                                </div>
                                <div className={cn('fsl-sport-drawer__stepper inline-flex items-center gap-2')}>
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                                    )}
                                    aria-label={`Decrease female guest for ${person.name}`}
                                    disabled={guest.guestFemaleSlots <= 0}
                                    onClick={() => {
                                      setSportGuests((prev) => ({
                                        ...prev,
                                        [person.id]: {
                                          ...prev[person.id]!,
                                          guestFemaleSlots: Math.max(0, prev[person.id]!.guestFemaleSlots - 1),
                                        },
                                      }));
                                    }}
                                  >
                                    −
                                  </button>
                                  <span className={cn('fsl-stepper-count text-base font-semibold tabular-nums min-w-6 text-center text-foreground')} data-testid={`guest-f-${person.id}`}>
                                    {guest.guestFemaleSlots}
                                  </span>
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                                    )}
                                    aria-label={`Increase female guest for ${person.name}`}
                                    disabled={guest.guestFemaleSlots >= 20}
                                    onClick={() => {
                                      setSportGuests((prev) => ({
                                        ...prev,
                                        [person.id]: {
                                          ...prev[person.id]!,
                                          guestFemaleSlots: Math.min(20, prev[person.id]!.guestFemaleSlots + 1),
                                        },
                                      }));
                                    }}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>

                              <div className={cn('fsl-sport-drawer__stepper-row flex items-center justify-between gap-2')}>
                                <div className={cn('fsl-sport-drawer__stepper-label flex items-center gap-2 text-sm text-foreground')}>
                                  <Icon name="mars" size={16} className={cn('fsl-sport-rule-icon--male text-muted-foreground shrink-0')} />
                                  <span>{t('sport.maleGuest')}</span>
                                </div>
                                <div className={cn('fsl-sport-drawer__stepper inline-flex items-center gap-2')}>
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                                    )}
                                    aria-label={`Decrease male guest for ${person.name}`}
                                    disabled={guest.guestMaleSlots <= 0}
                                    onClick={() => {
                                      setSportGuests((prev) => ({
                                        ...prev,
                                        [person.id]: {
                                          ...prev[person.id]!,
                                          guestMaleSlots: Math.max(0, prev[person.id]!.guestMaleSlots - 1),
                                        },
                                      }));
                                    }}
                                  >
                                    −
                                  </button>
                                  <span className={cn('fsl-stepper-count text-base font-semibold tabular-nums min-w-6 text-center text-foreground')} data-testid={`guest-m-${person.id}`}>
                                    {guest.guestMaleSlots}
                                  </span>
                                  <button
                                    type="button"
                                    className={cn(
                                      'fsl-stepper-btn flex items-center justify-center size-11 border border-border bg-card rounded-xl text-base font-semibold text-foreground cursor-pointer p-0 disabled:opacity-40 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-ring hover:not-disabled:bg-accent transition-colors',
                                    )}
                                    aria-label={`Increase male guest for ${person.name}`}
                                    disabled={guest.guestMaleSlots >= 20}
                                    onClick={() => {
                                      setSportGuests((prev) => ({
                                        ...prev,
                                        [person.id]: {
                                          ...prev[person.id]!,
                                          guestMaleSlots: Math.min(20, prev[person.id]!.guestMaleSlots + 1),
                                        },
                                      }));
                                    }}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            </div>

                            {!isPlanningMode && (
                              <div className={cn('fsl-sport-drawer__fixed-section flex flex-col gap-1')}>
                                <Label htmlFor={`sport-fixed-${person.id}`} className={cn('fsl-sport-drawer__subtitle block text-xs font-semibold text-muted-foreground mb-1')}>
                                  {t('sport.orFixedAmount', { name: person.name })}
                                </Label>
                                <div className={cn('fsl-sport-drawer__fixed-row flex items-center gap-2')}>
                                  <Input
                                    id={`sport-fixed-${person.id}`}
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={t('sport.orFixedAmount', { name: person.name })}
                                    placeholder={t('sport.fixedFor', { name: person.name })}
                                    className="fsl-input fsl-input--fixed flex-1 tabular-nums"
                                    value={guest.fixedText}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setSportGuests((prev) => ({
                                        ...prev,
                                        [person.id]: { ...prev[person.id]!, fixedText: val },
                                      }));
                                    }}
                                  />
                                  {guest.fixedText !== '' && (
                                    <button
                                      type="button"
                                      className={cn(
                                        'fsl-sport-drawer__clear-btn flex items-center justify-center size-11 bg-transparent border-0 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors',
                                      )}
                                      aria-label={t('sport.clearFixed', { name: person.name })}
                                      onClick={() => {
                                        setSportGuests((prev) => ({
                                          ...prev,
                                          [person.id]: { ...prev[person.id]!, fixedText: '' },
                                        }));
                                      }}
                                    >
                                      <Icon name="x" size={16} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={person.id}
                      className={cn('fsl-split-row flex items-center gap-3 px-4 py-2 border-b border-border last:border-b-0 min-h-[52px]')}
                      data-testid={`split-row-${person.name}`}
                    >
                      <Avatar name={person.name} avatarUrl={person.avatarUrl} size="sm" />

                      <span className={cn('fsl-split-row__name flex-1 min-w-0 font-semibold text-base text-foreground truncate')}>
                        {person.id === me
                          ? t('expenseForm.me', { name: person.name })
                          : person.name}
                      </span>
                      {person.status === 'left' && <Pill tone="neutral">{t('people.leftBadge')}</Pill>}

                      {mode === 'adjust' && (
                        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
                          <Input
                            type="text"
                            inputMode="decimal"
                            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
                            aria-label={t('expenseForm.adjustFor', { name: person.name })}
                            aria-invalid={isInputInvalid || undefined}
                            value={adjustInputs[person.id] ?? ''}
                            placeholder={placeholderFor(person.id)}
                            onChange={(e) =>
                              setAdjustInputs((prev) => ({
                                ...prev,
                                [person.id]: e.target.value,
                              }))
                            }
                          />
                          {isInputInvalid && (
                            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
                              {t('expenseForm.amountInvalid')}
                            </span>
                          )}
                        </div>
                      )}

                      {mode === 'amounts' && (
                        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
                          <Input
                            type="text"
                            inputMode="decimal"
                            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
                            aria-label={t('expenseForm.amountFor', { name: person.name })}
                            aria-invalid={isInputInvalid || undefined}
                            value={amountsInputs[person.id] ?? ''}
                            placeholder={placeholderFor(person.id)}
                            onChange={(e) =>
                              setAmountsInputs((prev) => ({
                                ...prev,
                                [person.id]: e.target.value,
                              }))
                            }
                          />
                          {isInputInvalid && (
                            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
                              {t('expenseForm.amountInvalid')}
                            </span>
                          )}
                        </div>
                      )}

                      {mode === 'percent' && (
                        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
                          <Input
                            type="text"
                            inputMode="decimal"
                            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
                            aria-label={t('expenseForm.percentFor', { name: person.name })}
                            aria-invalid={isInputInvalid || undefined}
                            value={percentInputs[person.id] ?? ''}
                            placeholder={placeholderFor(person.id)}
                            onChange={(e) =>
                              setPercentInputs((prev) => ({
                                ...prev,
                                [person.id]: e.target.value,
                              }))
                            }
                          />
                          {isInputInvalid && (
                            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
                              {t('expenseForm.amountInvalid')}
                            </span>
                          )}
                        </div>
                      )}

                      {mode === 'shares' && (
                        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
                          <Input
                            type="text"
                            inputMode="decimal"
                            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
                            aria-label={t('expenseForm.sharesFor', { name: person.name })}
                            aria-invalid={isInputInvalid || undefined}
                            value={sharesInputs[person.id] ?? ''}
                            placeholder={placeholderFor(person.id)}
                            onChange={(e) =>
                              setSharesInputs((prev) => ({
                                ...prev,
                                [person.id]: e.target.value,
                              }))
                            }
                          />
                          {isInputInvalid && (
                            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
                              {t('expenseForm.amountInvalid')}
                            </span>
                          )}
                        </div>
                      )}

                      {fxCurrency ? (
                        fxShareAmount !== undefined && (
                          <span className={cn('fsl-split-row__share flex flex-col items-end tabular-nums text-right whitespace-nowrap min-w-16')}>
                            <span className="font-semibold text-base text-foreground">{formatMoneyCode(fxShareAmount, fxCurrency)}</span>
                            {shareAmount !== undefined && (
                              <span className="text-xs font-medium text-muted-foreground">{`≈ ${displayShare(shareAmount)}`}</span>
                            )}
                          </span>
                        )
                      ) : (
                        shareAmount !== undefined && (
                          <span className={cn('fsl-split-row__share font-semibold tabular-nums text-right whitespace-nowrap text-base text-foreground min-w-16')}>
                            {displayShare(shareAmount)}
                          </span>
                        )
                      )}
                    </div>
                  );
                })}
              </div>

              {!sportSelected && parsedAmount !== null && splitResult && !splitResult.ok && (
                <div role="alert" className={cn('fsl-split-error mt-1 text-sm font-medium leading-snug text-danger')}>
                  {t(`splitError.${splitResult.error}` as MessageKey)}
                </div>
              )}

              <SplitPeopleSheet
                open={peopleSheetOpen}
                onClose={() => setPeopleSheetOpen(false)}
                people={formPeople}
                chosen={included}
                onChange={setIncluded}
                me={me}
                recent={recent}
                extra={splitExtra}
              />
            </>
          )}
          </div>
          </section>

          {sportCards}

          <NoteField
            value={note}
            onChange={setNote}
            label={t('sharedExpense.notePlaceholder')}
            placeholder={t('personalEntry.notePlaceholder')}
          />

          {view.me.kind === 'guest' && (
            <p className={cn('fsl-expense-form__guest-note m-0 text-center text-xs text-muted-foreground leading-normal')}>
              {t('expenseForm.guestNote')}
            </p>
          )}
        </form>

        {(isMultiCurrencyTrip || hasEditableExistingFx) && (
          <CurrencyRateSheet
            open={fxSheet !== null}
            initialStep={fxSheet ?? 'currency'}
            onClose={() => setFxSheet(null)}
            tripId={tripId}
            currency={amountCurrency}
            foreignMinor={parsedForeign}
            amountText={amountText}
            rate={fxRate}
            rateMode={fxRateMode}
            rateSource={fxRateSource}
            lockedVndTotal={lockedVndTotal}
            fxContext={view.fxContext}
            lockedToExistingCurrency={!isMultiCurrencyTrip && hasEditableExistingFx}
            onApply={applyCurrencyRate}
          />
        )}

        <DanhMucSheet
          open={categorySheetOpen}
          onClose={() => setCategorySheetOpen(false)}
          value={category}
          onChange={(next) => {
            setCategory(next);
            setCategoryFromNote(false);
          }}
        />

        {showWalletChip && (
          <WalletPickerSheet
            open={walletSheetOpen}
            onClose={() => setWalletSheetOpen(false)}
            wallets={activeWallets}
            selectedId={effectiveWalletChoice === 'none' ? null : effectiveWalletChoice}
            onPick={(walletId) => {
              setWalletChoice(walletId);
              setWalletSheetOpen(false);
            }}
            noneOption={{
              label: t('entry.notInWallet'),
              hint: t('entry.notInWalletHint'),
              selected: effectiveWalletChoice === 'none',
              onPick: () => {
                setWalletChoice('none');
                setWalletSheetOpen(false);
              },
              testId: 'group-wallet-none',
            }}
          />
        )}

        {canSwitchGroup && (
          <ChoAiPicker
            open={choAiOpen}
            onOpenChange={setChoAiOpen}
            value={{ kind: 'group', tripId }}
            onPick={handlePickChoAi}
            allowMe={bookOn}
            showTurnOnBook={!bookOn}
            groups={choAiGroups}
            people={[]}
          />
        )}

        <SmallAmountModal
          minor={smallAmountConfirm}
          onClose={() => {
            setSmallAmountConfirm(null);
            addAnotherRef.current = false;
          }}
          disabled={isSubmitting}
          onKeep={(minor) => {
            setSmallAmountConfirm(null);
            void submitExpense({ overrideAmount: minor, skipSmallAmountCheck: true });
          }}
          onMultiply={(multiplied) => {
            setAmountText(fromEntryValue('amounts', multiplied));
            setSmallAmountConfirm(null);
            if (!fromFund && !fxCurrency) {
              const nextSplit = computeShares(multiplied, mode, entries);
              if (!nextSplit.ok) {
                addAnotherRef.current = false;
                return;
              }
            }
            void submitExpense({ overrideAmount: multiplied, skipSmallAmountCheck: true });
          }}
        />

      </Screen>

      {canUseKeypad && (
        <div className={effectiveKeypadOpen ? 'sticky bottom-0 z-10 flex flex-col' : undefined}>
          {effectiveKeypadOpen &&
            activeKeypadMinor !== null &&
            activeKeypadMinor > 0 &&
            recentCategoryChips.length > 0 && (
              <div
                data-keypad-keep-open="true"
                className="bg-background border-t border-border px-4 py-2"
              >
                <RecentCategoryStrip
                  categories={recentCategoryChips}
                  selectedId={category?.kind === 'fixed' ? category.key : null}
                  onPick={(key) => {
                    setCategory({ kind: 'fixed', key });
                    setCategoryFromNote(false);
                    setKeypadOpen(false);
                  }}
                  onAll={() => {
                    handleKeypadEscape();
                    setCategorySheetOpen(true);
                  }}
                  testIdPrefix="group"
                  className="mx-auto w-full max-w-[480px]"
                />
              </div>
            )}
          <DockedAmountKeypad
            open={keypadOpen}
            onClose={handleKeypadClose}
            onEscape={handleKeypadEscape}
            onHide={handleKeypadEscape}
            focusToken={keypadFocusToken}
            amountAreaRef={amountAreaRef}
            value={amountText}
            currency={amountCurrency}
            onChange={changeAmountText}
            onDone={handleKeypadDone}
            doneVariant="hide"
            doneLabel={t('personalEntry.hideKeypad')}
            deleteLabel={t('personalEntry.deleteDigit')}
            disabled={isSubmitting}
          />
        </div>
      )}
    </>
  );
}

/**
 * A note suggestion's category as a fixed group category key. Suggestions from the Book carry
 * per-user ids (`<userId>:<key>`); the group form uses the bare fixed key.
 */
function toFixedCategoryKey(id: string | null): string | null {
  if (!id) return null;
  const key = id.slice(id.lastIndexOf(':') + 1);
  return fixedCategory(key) ? key : null;
}

export function ExpenseForm() {
  const { tripId } = useTrip();
  const { expenseId, incomeId } = useParams<{ expenseId?: string; incomeId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();
  // Polls like the trip page, so someone removed elsewhere drops off the split before it is saved.
  const { view, error: tripError, isLoading, refetch } = useTripView(tripId, 20000, { stopAfterMs: 15 * 60_000 });
  // Quick expenses live in a hidden trip: leaving goes back to Home, not to that trip's page.
  const { base } = useTrip(tripId);
  const leave = useBack((view?.trip.preset === 'direct' ? '/trips' : undefined) ?? base).goBack;

  const isEdit = Boolean(expenseId);
  const modeParam = searchParams.get('mode');
  const title = incomeId
    ? t('fund.editTitle')
    : modeParam === 'planning'
      ? t('sport.planSession')
      : modeParam === 'complete'
        ? t('sport.completeSession')
        : isEdit
          ? t('expenseForm.titleEdit')
          : t('expenseForm.titleNew');
  const wantsIncome = searchParams.get('type') === 'income';
  const loadTitle = incomeId || wantsIncome ? (incomeId ? title : t('fund.addTitle')) : title;

  if (tripError && !view) {
    return (
      <Screen title={loadTitle} onBack={leave}>
        <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
          <InlineError error={tripError} onRetry={refetch} />
        </div>
      </Screen>
    );
  }

  if (isLoading || !view) {
    if (incomeId || wantsIncome) {
      return (
        <Screen title={incomeId ? title : t('fund.addTitle')} onBack={leave}>
          <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
            {[30, 20, 25].map((w) => (
              <div className={cn('fsl-field flex flex-col gap-1.5')} key={w}>
                <Skeleton width={`${w}%`} height={14} />
                <Skeleton width="100%" height={44} radius="md" />
              </div>
            ))}
            <Skeleton width="100%" height={48} radius="md" />
          </div>
        </Screen>
      );
    }
    return (
      <Screen title={title} onBack={leave}>
        <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
          <div className={cn('fsl-field flex flex-col gap-1.5')}>
            <Skeleton width="30%" height={14} />
            <Skeleton width="100%" height={44} radius="md" />
          </div>
          <div className={cn('fsl-field flex flex-col gap-1.5')}>
            <Skeleton width="20%" height={14} />
            <Skeleton width="100%" height={56} radius="md" />
          </div>
          <div className={cn('fsl-field flex flex-col gap-1.5')}>
            <Skeleton width="20%" height={14} />
            <Skeleton width="100%" height={44} radius="md" />
          </div>
          <div className={cn('fsl-field flex flex-col gap-1.5')}>
            <Skeleton width="25%" height={14} />
            <Skeleton width="100%" height={44} radius="md" />
          </div>
          <div className={cn('fsl-expense-form__split-section flex flex-col gap-2')}>
            <Skeleton width="20%" height={14} />
            <Skeleton width="100%" height={44} radius="md" />
            <SkeletonList rows={4} />
          </div>
          <Skeleton width="100%" height={48} radius="md" />
        </div>
      </Screen>
    );
  }

  if (incomeId) {
    const income = view.fund?.incomes.find((i) => i.id === incomeId);
    if (!income) {
      return (
        <Screen title={title} onBack={leave}>
          <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
            <InlineError error={{ code: 'NOT_FOUND' }} />
          </div>
        </Screen>
      );
    }
    if (!isFundAdmin(view)) {
      return (
        <Screen title={title} onBack={leave}>
          <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
            <p className={cn('fsl-expense-form__not-yours m-0 text-base leading-normal text-foreground')}>{t('fund.readOnly')}</p>
            <Button variant="secondary" onClick={leave}>{t('common.back')}</Button>
          </div>
        </Screen>
      );
    }
    return <IncomeForm view={view} tripId={tripId} income={income} leave={leave} />;
  }

  // Fund admins adding a new entry choose between an expense and fund income; everyone else just gets the expense form.
  const showSwitcher = isFundAdmin(view) && !expenseId && modeParam !== 'planning';
  const entryType: EntryType = showSwitcher && wantsIncome ? 'income' : 'expense';
  const switcher = showSwitcher ? (
    <EntryTypeSwitch
      value={entryType}
      onChange={(next) => {
        const params = new URLSearchParams(searchParams);
        if (next === 'income') params.set('type', 'income');
        else params.delete('type');
        setSearchParams(params, { replace: true });
      }}
    />
  ) : undefined;
  if (entryType === 'income') {
    return <IncomeForm view={view} tripId={tripId} switcher={switcher} leave={leave} />;
  }

  const expense = expenseId ? view.expenses.find((e) => e.id === expenseId) : undefined;
  if (expenseId && !expense) {
    return (
      <Screen title={title} onBack={leave}>
        <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
          <InlineError error={{ code: 'NOT_FOUND' }} />
        </div>
      </Screen>
    );
  }

  const isPlanningMode =
    (modeParam === 'planning' || Boolean(expense?.meta?.sport?.planning)) &&
    modeParam !== 'complete';
  const isCompleteMode =
    modeParam === 'complete' && Boolean(expense?.meta?.sport?.planning);

  // An expense paid from the fund also needs a fund admin, even to edit one they added.
  const actor = actorOf(view);
  if (
    (isPlanningMode && !expense && !can(actor, 'plan_session')) ||
    (expense &&
      (!can(actor, 'edit_expense', {
        expenseCreatedById: expense.createdById,
        expenseStatus: expense.status,
        isPlanning: isPlanningExpense(expense),
      }) ||
        (isFundPaid(expense) && !can(actor, 'manage_fund'))))
  ) {
    return (
      <Screen title={title} onBack={leave}>
        <div className={cn('fsl-expense-form flex flex-col gap-4 w-full')}>
          <p className={cn('fsl-expense-form__not-yours m-0 text-base leading-normal text-foreground')}>{t('expense.notYours')}</p>
          <Button variant="secondary" onClick={leave}>{t('common.back')}</Button>
        </div>
      </Screen>
    );
  }

  return (
    <ExpenseFormContent
      view={view}
      tripId={tripId}
      expenseId={expenseId}
      expense={expense}
      title={isPlanningMode ? t('sport.planSession') : isCompleteMode ? t('sport.completeSession') : title}
      switcher={switcher}
      isPlanningMode={isPlanningMode}
      isCompleteMode={isCompleteMode}
      leave={leave}
    />
  );
}
