import { useCallback, useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  CURRENCIES,
  DIVIDEND_CATEGORY_KEY,
  INVESTMENT_FEE_CATEGORY_KEY,
  computeShares,
  owedLines,
  isCategoryVisibleIn,
  isFixedExpenseKey,
  assetQuantityLabel,
  assetUnitText,
  formatMoney,
  formatQuantity,
  isCurrencyCode,
  isLotAsset,
  parseQuantity,
  quantityInputDecimals,
  eventsForDate,
  HIDDEN_PICKER_CATEGORY_KEYS,
  type AssetView,
  type BudgetDraft,
  type CategoryView,
  type CurrencyCode,
  type EntryInput,
  type EntryReservationInput,
  type ReservationFunding,
  type ReservationLotSelection,
  type EntryView,
  type EventMatch,
  type ListResponse,
  type NoteSuggestion,
  type RecurringDraft,
  type RecurringSchedule,
  type TripView,
  type WalletDetailView,
  depositInterest,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { usePlatform } from '@cc/web-platform';
import { currentMonthLocal, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { useIsMousePointer, useIsWide } from '@cc/web-util/media';
import { Button } from '@cc/web-ui/components/Button';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { ApiClientError } from '@cc/web-data-access/client';
import { fetchPairRate } from '@cc/web-data-access/exchangeRate';
import { useMyGroups } from '@cc/web-data-access/groups';
import { useTripView } from '@cc/web-data-access/hooks';
import { useLedger } from '@cc/web-data-access/people';
import { QuickShareLinkError, useSaveQuickShare } from '@cc/web-data-access/quickShare';
import { useBudgetImpacts } from '@cc/web-data-access/budgets';
import {
  useLoanHistory,
  useLoanPartDefaults,
  useLoans,
  useRecordManualLoanDraw,
  useRecordManualLoanPayment,
  useReverseLoanAction,
} from '@cc/web-data-access/contractLoans';
import { useEvents } from '@cc/web-data-access/events';
import { useCreateDeposit, useDeleteDeposit, type CreateDepositInput } from '@cc/web-data-access/termDeposits';
import { useReservations } from '@cc/web-data-access/reservations';
import {
  useConfirmPlanned,
  useCreateRule,
  usePlannedItems,
  useRecurringRules,
  useUpdateRule,
} from '@cc/web-data-access/recurring';
import {
  PERSONAL_INBOX_KEY,
  useDismissedMatch,
  useInbox,
  useRestoreInboxItem,
} from '@cc/web-data-access/inbox';
import {
  PERSONAL_LIST_KEY,
  readLastWallet,
  useAssets,
  useCategories,
  useCreateEntry,
  useDeleteEntry,
  useDeleteLoanExpense,
  usePersonalEntry,
  useSaveLoanExpense,
  useFxLastRates,
  useGroupSettings,
  useHoldings,
  usePersonalList,
  useTags,
  useUpdateEntry,
  useWalletDetails,
  writeLastWallet,
} from '@cc/web-data-access/personalMoney';
import { Amount } from '@cc/web-ui/components/Amount';
import { AmountSuggestionChips } from '@cc/web-ui/components/AmountKeypad';
import { BottomBar } from '@cc/web-ui/components/BottomBar';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, errorText, ownError, validationReason } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { EntryReservationReview, type ReserveEntryReview } from '@cc/web-loans/components/EntryReservationReview';
import { cashLots, FundingLine, ReservationLotEditor, selectCashLots, selectedEarnings, selectionTotal, validSelection } from '@cc/web-loans/components/ReservationFunding';
import { DepositReservation } from '@cc/web-loans/components/DepositReservation';
import { depositTermLabel } from '@cc/web-loans/components/DepositList';
import { AssetPicker } from '@cc/web-shared/components/AssetPicker';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { categoryLabel } from '@cc/web-shared/lib/categoryLabel';
import { RecentCategoryStrip, type RecentCategoryChip } from '@cc/web-shared/components/RecentCategoryStrip';
import { InvestmentKindPills } from '../components/entry/InvestmentKindPills';
import { CashWalletRow } from '@cc/web-shared/components/CashWalletRow';
import { useCashWallet } from '@cc/web-shared/lib/useCashWallet';
import { remembersAsLast, startingFormKind, tabLabelKey } from './entry/walletForm';
import { EntryDateRow, formatEntryDayLabel, formatHeldDayLabel } from '@cc/web-shared/components/EntryDateRow';
import {
  getHeldDateTime,
  holdDateTime,
  isTodayLocal,
  releaseHeldDateTime,
} from './entry/heldDate';
import { draftTitle } from '@cc/web-shared/components/PlannedItemCard';
import { RepeatField, type RepeatValue } from '../components/RepeatField';
import { TagInput } from '@cc/web-shared/components/TagInput';
import { defaultMonthlySchedule, formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import {
  CaptureClue,
  CaptureRawSheet,
  isoToVnDateTime,
} from '@cc/web-capture/components/inbox/CaptureClue';
import {
  CurrencyRateSheet,
  type CurrencyRateProvider,
  type CurrencyRateResult,
} from '@cc/web-shared/components/CurrencyRateSheet';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';
import { useEntryFx } from './entry/useEntryFx';
import { useNoteSuggestions } from '@cc/web-shared/lib/useNoteSuggestions';
import { NoteCombobox } from '@cc/web-shared/components/NoteCombobox';
import {
  ChoAiPicker,
  type ChoAiDestination,
  type ChoAiGroupOption,
  type ChoAiPersonOption,
} from '@cc/web-shared/components/ChoAiPicker';
import { addCarryState, readAddCarry, type AddCarry } from '@cc/web-shared/lib/addCarry';
import {
  ENTRY_DRAFT_DEBOUNCE_MS,
  clearEntryDraft,
  readEntryDraft,
  writeEntryDraft,
  type DraftEntryTab,
  type EntryDraft,
} from './entry/entryDraft';
import { useEntryFold } from '../components/entryFold';
import { DockedAmountKeypad, useLiveAnnouncer } from '@cc/web-shared/components/AmountKeypadDock';
import { SmallAmountModal } from '@cc/web-shared/components/SmallAmountModal';
import { ForeignWalletModal, type ForeignWalletConfirm } from '../components/ForeignWalletModal';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import {
  BudgetWarning,
  showBudgetSaved,
} from '@cc/web-budgets/components/BudgetWarning';
import { EntryEventRow } from '@cc/web-events/components/EntryEventRow';
import { EntryLoanRow, useEntryLoan } from '@cc/web-loans/components/EntryLoanRow';
import {
  DepositFields,
  depositAlreadyEnded,
  parseRateBps,
} from '@cc/web-loans/components/DepositFields';
import { SplitWithPeople, type GroupSplitOption } from '@cc/web-groups/components/quickShare/SplitWithPeople';
import { SplitFold } from '@cc/web-groups/components/quickShare/SplitFold';
import { PayerChip, type PayerOption } from '@cc/web-groups/components/quickShare/PayerChip';
import { formatOutcomeSentence } from '@cc/web-groups/components/quickShare/OutcomeSentence';
import { useCategoryGuess } from '@cc/web-groups/components/quickShare/useCategoryGuess';
import { entriesForSave, useQuickSplit } from '@cc/web-groups/components/quickShare/useQuickSplit';
import { useBack, useNavEntry } from '@cc/web-shared/lib/navHistory';

type FormEntryType = 'expense' | 'income';
type TabValue = FormEntryType | 'transfer';

function isLoanLinkCategory(c: CategoryView): boolean {
  return (
    c.systemKey === 'lend' ||
    c.systemKey === 'borrow' ||
    c.id.endsWith(':lend') ||
    c.id.endsWith(':borrow')
  );
}

function parseInitialType(
  rawType: string | null,
  rawTile: string | null,
): {
  tab: TabValue;
  type: FormEntryType;
  transfer: boolean;
  trade: boolean;
} {
  if (rawTile === 'buy') {
    return { tab: 'expense', type: 'expense', transfer: false, trade: true };
  }
  if (rawTile === 'sell') {
    return { tab: 'income', type: 'income', transfer: false, trade: true };
  }
  if (rawType === 'income') {
    return { tab: 'income', type: 'income', transfer: false, trade: false };
  }
  if (rawType === 'transfer') {
    return { tab: 'transfer', type: 'expense', transfer: true, trade: false };
  }
  return { tab: 'expense', type: 'expense', transfer: false, trade: false };
}

function nowDatetimeLocal(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function formatImpliedRate(
  fromCur: CurrencyCode,
  toCur: CurrencyCode,
  sentMinor: number,
  receivedMinor: number,
): string {
  const sentMajor = sentMinor / 10 ** CURRENCIES[fromCur].decimals;
  const recMajor = receivedMinor / 10 ** CURRENCIES[toCur].decimals;
  if (sentMajor <= 0 || recMajor <= 0) return '';

  if (fromCur === 'VND' && toCur !== 'VND') {
    const vndPerUnit = Math.round(sentMajor / recMajor);
    return `1 ${toCur} ≈ ${formatMoney(vndPerUnit, 'VND')}`;
  }
  if (toCur === 'VND' && fromCur !== 'VND') {
    const vndPerUnit = Math.round(recMajor / sentMajor);
    return `1 ${fromCur} ≈ ${formatMoney(vndPerUnit, 'VND')}`;
  }
  const ratio = recMajor / sentMajor;
  return `1 ${fromCur} ≈ ${ratio.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${toCur}`;
}

function pickDefaultWallet(activeWallets: WalletDetailView[]): string {
  const lastId = readLastWallet();
  const last = lastId ? activeWallets.find((w) => w.id === lastId) : undefined;
  if (last && remembersAsLast(last.kind)) {
    return last.id;
  }
  const defaultRemembered = activeWallets.find((w) => w.isDefault && remembersAsLast(w.kind));
  if (defaultRemembered) return defaultRemembered.id;
  const firstRemembered = activeWallets.find((w) => remembersAsLast(w.kind));
  if (firstRemembered) return firstRemembered.id;
  return (activeWallets.find((w) => w.isDefault) ?? activeWallets[0])?.id ?? '';
}

export function eventRowTagState(
  match: EventMatch,
  {
    override,
    isEdit,
    hasExistingTag,
  }: {
    override: boolean | undefined;
    isEdit: boolean;
    hasExistingTag: boolean;
  },
): { on: boolean; shouldRemove: boolean } {
  const startedOn = isEdit ? hasExistingTag : match.mode === 'on';
  const on = override !== undefined ? override : startedOn;
  const shouldRemove = override === false || (startedOn && !on);
  return { on, shouldRemove };
}

export function applyEventTagIds({
  baseTagIds,
  matches,
  isOn,
  shouldRemove,
}: {
  baseTagIds: string[];
  matches: EventMatch[];
  isOn: (match: EventMatch) => boolean;
  shouldRemove: (match: EventMatch) => boolean;
}): string[] {
  if (matches.length === 0) return baseTagIds;
  let next = [...baseTagIds];
  for (const match of matches) {
    const evTagId = match.event.tagId;
    if (!evTagId) continue;
    if (isOn(match)) {
      if (!next.includes(evTagId)) next.push(evTagId);
    } else if (shouldRemove(match)) {
      next = next.filter((tid) => tid !== evTagId);
    }
  }
  return next;
}

export function applyEventTagNames({
  baseTagNames,
  matches,
  resolveTagName,
  isOn,
  shouldRemove,
}: {
  baseTagNames: string[];
  matches: EventMatch[];
  resolveTagName: (match: EventMatch) => string | null;
  isOn: (match: EventMatch) => boolean;
  shouldRemove: (match: EventMatch) => boolean;
}): string[] {
  if (matches.length === 0) return baseTagNames;
  let next = [...baseTagNames];
  for (const match of matches) {
    const tagName = resolveTagName(match);
    if (!tagName) continue;
    const needle = tagName.trim().toLowerCase();
    if (isOn(match)) {
      const already = next.some((n) => n.trim().toLowerCase() === needle);
      if (!already) next.push(tagName);
    } else if (shouldRemove(match)) {
      next = next.filter((n) => n.trim().toLowerCase() !== needle);
    }
  }
  return next;
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function EntryPage(): JSX.Element {
  const t = useT();
  const platform = usePlatform();
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const isRuleEdit = Boolean(id) && location.pathname.startsWith('/recurring/');
  const isEntryEdit = Boolean(id) && !isRuleEdit;
  const isEdit = Boolean(id);
  const [searchParams, setSearchParams] = useSearchParams();
  const isDirectEdit = isEntryEdit && searchParams.get('group') === '1';
  const plannedId = !isEdit ? searchParams.get('planned') : null;
  const isPlannedConfirm = Boolean(plannedId);
  const isRepeatPreset = !isEdit && !isPlannedConfirm && searchParams.get('repeat') === '1';
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { goBack } = useBack('/trips');
  const { depth: navDepth } = useNavEntry();
  /** Set by "Lưu & thêm": after this save, open a fresh entry form instead of only going back. */
  const addAnotherRef = useRef(false);
  const [splitSheetOpen, setSplitSheetOpen] = useState(false);
  const [choAiOpen, setChoAiOpen] = useState(false);
  // Mount the Cho ai sheet only once it has been opened (it then stays mounted for its close animation):
  // a closed sheet mounted from the start held up leaving the page after "Lưu & thêm".
  const [choAiMounted, setChoAiMounted] = useState(false);
  const [splitActivated, setSplitActivated] = useState(false);
  const handleSplitSheetOpenChange = useCallback((open: boolean) => {
    setSplitSheetOpen(open);
    if (open) setSplitActivated(true);
  }, []);
  const handleOpenChoAi = useCallback(() => {
    setChoAiMounted(true);
    setChoAiOpen(true);
    setSplitActivated(true);
  }, []);
  const needDirectLedger = isDirectEdit || splitSheetOpen || choAiOpen || splitActivated;
  // The ledger id is one cached read and decides whether the Split row shows; its view (and 20s poll) waits for Split.
  const { ledger, isLoading: ledgerLoading } = useLedger();
  const {
    view: directView,
    error: directViewError,
    isLoading: directViewLoading,
    refetch: refetchDirectView,
  } = useTripView(
    needDirectLedger ? (ledger?.tripId ?? '') : '',
    splitSheetOpen || isDirectEdit ? 20_000 : 0,
    {
      stopAfterMs: 15 * 60_000,
    },
  );
  const quickShare = useSaveQuickShare();

  const stateEntry = (location.state as { entry?: EntryView } | null)?.entry;

  const cachedEntry = useMemo(() => {
    if (!id || !isEntryEdit || isDirectEdit || stateEntry) return stateEntry ?? null;
    const cachedLists = queryClient.getQueriesData<ListResponse>({ queryKey: PERSONAL_LIST_KEY });
    for (const [, data] of cachedLists) {
      if (!data) continue;
      for (const row of data.rows) {
        if (row.kind === 'entry' && row.entry.id === id) {
          return row.entry;
        }
      }
    }
    return null;
  }, [id, isEntryEdit, isDirectEdit, stateEntry, queryClient]);

  const cachedGroupRow = useMemo(() => {
    if (!id || !isDirectEdit) return null;
    const cachedLists = queryClient.getQueriesData<ListResponse>({ queryKey: PERSONAL_LIST_KEY });
    for (const [, data] of cachedLists) {
      if (!data?.groupRows) continue;
      for (const row of data.groupRows) {
        if (row.rootId === id || row.id === id) {
          return row;
        }
      }
    }
    return null;
  }, [id, isDirectEdit, queryClient]);

  const directExpense = useMemo(() => {
    if (!isDirectEdit || !id || !directView) return null;
    return directView.expenses.find((e) => e.id === id || e.rootId === id) ?? null;
  }, [isDirectEdit, id, directView]);

  const preEntry = useMemo(() => {
    if (cachedEntry) return cachedEntry;
    return null;
  }, [cachedEntry]);

  const cachedCounterpart = useMemo(() => {
    if (!preEntry?.transferId) return null;
    const cachedLists = queryClient.getQueriesData<ListResponse>({ queryKey: PERSONAL_LIST_KEY });
    for (const [, data] of cachedLists) {
      if (!data) continue;
      for (const row of data.rows) {
        if (
          row.kind === 'entry' &&
          row.entry.transferId === preEntry.transferId &&
          row.entry.id !== preEntry.id
        ) {
          return row.entry;
        }
      }
    }
    return null;
  }, [preEntry, queryClient]);

  const monthParam =
    preEntry?.date.slice(0, 7) ??
    cachedGroupRow?.date.slice(0, 7) ??
    directExpense?.spentOn.slice(0, 7) ??
    searchParams.get('month') ??
    currentMonthLocal();
  const needsCounterpartFetch = isEntryEdit && !isDirectEdit && Boolean(preEntry?.transferId) && !cachedCounterpart;
  const listQuery = usePersonalList(
    { month: monthParam, ...(isDirectEdit ? { groups: 'show' as const } : {}) },
    {
      enabled:
        isEntryEdit &&
        (isDirectEdit ? !cachedGroupRow : !cachedEntry || needsCounterpartFetch),
    },
  );
  const rulesQuery = useRecurringRules({ enabled: isRuleEdit });
  const editingRule = useMemo(
    () => (isRuleEdit && id ? (rulesQuery.data?.rules.find((r) => r.id === id) ?? null) : null),
    [isRuleEdit, id, rulesQuery.data?.rules],
  );
  const plannedQuery = usePlannedItems({ enabled: isPlannedConfirm });
  const inboxQuery = useInbox({ enabled: isPlannedConfirm });
  const plannedItem = useMemo(() => {
    if (!isPlannedConfirm || !plannedId) return null;
    const found = plannedQuery.data?.items.find((it) => it.id === plannedId) ?? null;
    if (!found || found.kind !== 'recurring_occurrence' || found.status !== 'waiting' || !found.draft) {
      return null;
    }
    return found;
  }, [isPlannedConfirm, plannedId, plannedQuery.data?.items]);
  const captureItem = useMemo(() => {
    if (!isPlannedConfirm || !plannedId || !inboxQuery.data) return null;
    const all = [
      ...inboxQuery.data.days.flatMap((d) => d.items),
      ...inboxQuery.data.notPayment,
    ];
    const found = all.find((it) => it.id === plannedId) ?? null;
    if (!found || found.kind !== 'capture' || found.status !== 'waiting' || !found.capture) {
      return null;
    }
    return found;
  }, [isPlannedConfirm, plannedId, inboxQuery.data]);
  const isCaptureConfirm = Boolean(captureItem);
  const isHoldableNewEntry = !isEdit && !isPlannedConfirm && !isRuleEdit && !isCaptureConfirm;

  const directGroupRow = useMemo(() => {
    if (!isDirectEdit) return null;
    if (cachedGroupRow) return cachedGroupRow;
    if (!id || !listQuery.data?.groupRows) return null;
    return listQuery.data.groupRows.find((r) => r.rootId === id || r.id === id) ?? null;
  }, [isDirectEdit, cachedGroupRow, id, listQuery.data]);

  const entry = useMemo(() => {
    if (cachedEntry) return cachedEntry;
    if (!id || !listQuery.data) return null;
    for (const row of listQuery.data.rows) {
      if (row.kind === 'entry' && row.entry.id === id) {
        return row.entry;
      }
    }
    return null;
  }, [cachedEntry, id, listQuery.data]);

  const counterpartEntry = useMemo(() => {
    if (!entry?.transferId) return null;
    if (cachedCounterpart) return cachedCounterpart;
    if (listQuery.data) {
      for (const row of listQuery.data.rows) {
        if (
          row.kind === 'entry' &&
          row.entry.transferId === entry.transferId &&
          row.entry.id !== entry.id
        ) {
          return row.entry;
        }
      }
    }
    return null;
  }, [entry, cachedCounterpart, listQuery.data]);

  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const createEntry = useCreateEntry();
  const updateEntry = useUpdateEntry();
  const deleteEntry = useDeleteEntry();
  const createRule = useCreateRule();
  const updateRule = useUpdateRule();
  const confirmPlanned = useConfirmPlanned();
  const restoreInboxItem = useRestoreInboxItem();

  const allWallets = useMemo(
    () => walletsQuery.data?.wallets ?? [],
    [walletsQuery.data?.wallets],
  );
  const rememberLastWallet = useCallback(
    (targetWalletId: string | null | undefined) => {
      if (!targetWalletId) return;
      const target = allWallets.find((w) => w.id === targetWalletId);
      if (target && remembersAsLast(target.kind)) {
        writeLastWallet(target.id);
      }
    },
    [allWallets],
  );
  const activeWallets = useMemo(
    () => allWallets.filter((w) => !w.archived),
    [allWallets],
  );
  const vndWallets = useMemo(
    () => activeWallets.filter((w) => w.currency === 'VND'),
    [activeWallets],
  );

  const initial = parseInitialType(
    isEdit ? null : searchParams.get('type'),
    isEdit ? null : searchParams.get('tile'),
  );
  const [initialCarry] = useState<AddCarry | null>(() =>
    !isEdit &&
    !isPlannedConfirm &&
    !isRuleEdit &&
    !initial.transfer &&
    !initial.trade &&
    initial.type === 'expense'
      ? readAddCarry(location.state)
      : null,
  );
  const [activeTab, setActiveTab] = useState<TabValue>(initial.tab);
  const [entryType, setEntryType] = useState<FormEntryType>(initial.type);
  const [iAmPartOfThis, setIAmPartOfThis] = useState<boolean>(true);
  const isLoanMode = entryType === 'income' || !iAmPartOfThis;
  // Reading group settings is what creates the "Cho vay" / "Đi vay" starters on a new account.
  const groupSettingsQuery = useGroupSettings({ enabled: isLoanMode || isDirectEdit });
  const [isTransferMode, setIsTransferMode] = useState<boolean>(initial.transfer);
  const [transferFromLoanId, setTransferFromLoanId] = useState<string | null>(null);
  const [borrowLoanId, setBorrowLoanId] = useState<string | null>(null);
  const [borrowLoanSheetOpen, setBorrowLoanSheetOpen] = useState<boolean>(false);
  const [isTradeMode, setIsTradeMode] = useState<boolean>(initial.trade);
  const [walletId, setWalletId] = useState('');
  const [otherWalletId, setOtherWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [categoryFromNote, setCategoryFromNote] = useState(false);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [pickedAsset, setPickedAsset] = useState<AssetView | null>(null);
  const [quantityText, setQuantityText] = useState('');
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [serverOversellError, setServerOversellError] = useState<unknown>(null);
  const [primaryExpr, setPrimaryExpr] = useState('');
  const [secondaryExpr, setSecondaryExpr] = useState('');
  const [activeTransferField, setActiveTransferField] = useState<'primary' | 'secondary'>('primary');
  // ?date=YYYY-MM-DD (from Transactions narrowed to one day): start on that day. It is not held for later entries.
  const [urlDate] = useState(() => {
    const raw = isHoldableNewEntry ? searchParams.get('date') : null;
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    // A real calendar day only: 2026-13-45 would roll over into another date.
    const [y, m, d] = raw.split('-').map(Number) as [number, number, number];
    const parsed = new Date(y, m - 1, d);
    return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d ? raw : null;
  });
  const [dateTime, setDateTime] = useState(() => {
    const now = nowDatetimeLocal();
    const timePart = now.split('T')[1] ?? '00:00';
    if (initialCarry?.date && /^\d{4}-\d{2}-\d{2}$/.test(initialCarry.date)) {
      return `${initialCarry.date}T${timePart}`;
    }
    if (urlDate) return `${urlDate}T${timePart}`;
    return isHoldableNewEntry ? (getHeldDateTime() ?? now) : now;
  });
  const dateHeld =
    isHoldableNewEntry && (getHeldDateTime() !== null || urlDate !== null) && !isTodayLocal(dateTime, todayLocal());
  const [repeatValue, setRepeatValue] = useState<RepeatValue | null>(() => {
    if (!isRepeatPreset) return null;
    const initDate = nowDatetimeLocal().split('T')[0] || todayLocal();
    return {
      schedule: defaultMonthlySchedule(initDate),
      askMe: initial.trade && initial.type === 'expense',
    };
  });
  const [note, setNote] = useState(() => initialCarry?.note ?? '');
  const [tags, setTags] = useState<string[]>([]);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const tagsQuery = useTags({ enabled: isDirectEdit || tags.length > 0 });
  const [excludeFromReports, setExcludeFromReports] = useState(initial.transfer);
  const [excludeTouched, setExcludeTouched] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(!isEdit && !isPlannedConfirm);
  const [walletSheetTarget, setWalletSheetTarget] = useState<'single' | 'other' | null>(null);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [plannedAlreadyResolved, setPlannedAlreadyResolved] = useState(false);
  const [captureRawOpen, setCaptureRawOpen] = useState(false);
  const [restoredDismissedId, setRestoredDismissedId] = useState<string | null>(null);
  const fx = useEntryFx();
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [categoryError, setCategoryError] = useState(false);
  const [categoryRingActive, setCategoryRingActive] = useState(false);
  const [smallAmountConfirm, setSmallAmountConfirm] = useState<{
    minor: number;
    target: 'primary' | 'secondary';
  } | null>(null);
  const [foreignConfirm, setForeignConfirm] = useState<ForeignWalletConfirm | null>(null);
  const foreignConfirmedRef = useRef(false);
  const [leaveGuardOpen, setLeaveGuardOpen] = useState(false);
  const [initializedId, setInitializedId] = useState<string | null>(null);
  const [counterpartAppliedId, setCounterpartAppliedId] = useState<string | null>(null);
  const [walletDefaultsApplied, setWalletDefaultsApplied] = useState(false);
  const [keypadFocusToken, setKeypadFocusToken] = useState(0);

  const amountAreaRef = useRef<HTMLDivElement>(null);
  const categoryGridRef = useRef<HTMLDivElement>(null);
  const categoryRingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const lastQuickShareMetaRef = useRef<{ walletId: string | null; savedMessage: string } | null>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const primaryButtonRef = useRef<HTMLButtonElement>(null);
  const secondaryButtonRef = useRef<HTMLButtonElement>(null);
  const primaryInputRef = useRef<HTMLInputElement>(null);
  const secondaryInputRef = useRef<HTMLInputElement>(null);
  const assetRowRef = useRef<HTMLButtonElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const quantityInitializedRef = useRef(false);
  const saveBarRef = useRef<HTMLDivElement>(null);
  const categoryRowRef = useRef<HTMLButtonElement>(null);
  const pendingFocusTargetRef = useRef<'category' | 'secondary' | 'asset' | 'quantity' | 'reservation' | 'save' | null>(null);
  const pendingAssetPickFocusRef = useRef(false);
  const wasKeypadOpenBeforeGuardRef = useRef(false);
  const didAutoFocusRef = useRef(false);
  const isMousePointer = useIsMousePointer();
  const isWide = useIsWide();
  const fold = useEntryFold({ enabled: !isMousePointer, isEdit: isEdit || isPlannedConfirm });
  const foldAmountOpen = fold.isOpen('amount');
  const effectiveKeypadOpen = !isMousePointer && keypadOpen;
  const showFormLists = !(foldAmountOpen && effectiveKeypadOpen);
  const { announce, announceSoon, region: liveRegion } = useLiveAnnouncer();

  useEffect(() => {
    if (!categoryRingActive) return;
    if (!categorySheetOpen) {
      setCategorySheetOpen(true);
      return;
    }
    categoryGridRef.current?.scrollIntoView?.({ block: 'nearest' });
    const preferred =
      categoryGridRef.current?.querySelector<HTMLElement>('button[aria-pressed="true"]:not([disabled])') ??
      categoryGridRef.current?.querySelector<HTMLElement>('button:not([disabled])');
    preferred?.focus();
  }, [categoryRingActive, categorySheetOpen]);

  useEffect(() => {
    return () => {
      if (categoryRingTimerRef.current) clearTimeout(categoryRingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (keypadOpen || pendingFocusTargetRef.current === null) return;
    const target = pendingFocusTargetRef.current;
    pendingFocusTargetRef.current = null;
    if (target === 'category') {
      categoryRowRef.current?.focus();
      categoryRowRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'reservation') {
      document.querySelector<HTMLElement>('[data-testid="reservation-picker"]')?.focus();
    } else if (target === 'secondary') {
      secondaryButtonRef.current?.focus();
    } else if (target === 'asset') {
      assetRowRef.current?.focus();
      assetRowRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'quantity') {
      quantityInputRef.current?.focus();
      quantityInputRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else {
      saveBarRef.current?.querySelector<HTMLButtonElement>('[data-testid="entry-save-btn"]')?.focus();
    }
  }, [keypadOpen]);

  // After an asset pick the sheet hands focus to Số lượng (finalFocusRef); keep it in view.
  useEffect(() => {
    if (assetPickerOpen || keypadOpen || !pendingAssetPickFocusRef.current) return;
    pendingAssetPickFocusRef.current = false;
    quantityInputRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [assetPickerOpen, keypadOpen]);

  const typeParam = searchParams.get('type');
  const prevTypeParamRef = useRef<string | null>(typeParam);
  useEffect(() => {
    if (isEdit || isPlannedConfirm) return;
    if (prevTypeParamRef.current === typeParam) return;
    prevTypeParamRef.current = typeParam;
    if (typeParam === 'transfer') {
      setActiveTab('transfer');
      setEntryType('expense');
      setIsTransferMode(true);
      setIsTradeMode(false);
    } else if (typeParam === 'income') {
      setActiveTab((prev) => (prev === 'income' ? prev : 'income'));
      setEntryType((prev) => (prev === 'income' ? prev : 'income'));
      setIsTransferMode(false);
    } else if (typeParam === 'expense') {
      setActiveTab((prev) => (prev === 'expense' ? prev : 'expense'));
      setEntryType((prev) => (prev === 'expense' ? prev : 'expense'));
      setIsTransferMode(false);
    }
  }, [isEdit, isPlannedConfirm, typeParam]);

  // Initialize default wallets in new mode
  useEffect(() => {
    if (isEdit || isPlannedConfirm || walletDefaultsApplied || activeWallets.length === 0) return;
    const urlWalletId = searchParams.get('wallet');
    const validUrlWallet =
      urlWalletId && activeWallets.some((w) => w.id === urlWalletId) ? urlWalletId : null;
    const defId = validUrlWallet ?? pickDefaultWallet(activeWallets);
    const otherId = activeWallets.find((w) => w.id !== defId)?.id ?? '';
    setWalletId(defId);
    setOtherWalletId(otherId);
    const defWallet = activeWallets.find((w) => w.id === defId);
    if (isHoldableNewEntry) {
      setIsTradeMode(startingFormKind(defWallet?.kind, activeTab) === 'trade');
    } else if (defWallet && defWallet.kind !== 'investment') {
      setIsTradeMode(false);
    }
    setWalletDefaultsApplied(true);
  }, [isEdit, isPlannedConfirm, isHoldableNewEntry, activeTab, walletDefaultsApplied, activeWallets, searchParams]);

  // Initialize form from loaded entry in edit mode
  useEffect(() => {
    if (!isEdit || !entry || initializedId === entry.id) return;
    const isTransfer = entry.type === 'transfer_out' || entry.type === 'transfer_in';
    const isTrade = entry.type === 'buy' || entry.type === 'sell';
    setIsTransferMode(isTransfer);
    setIsTradeMode(isTrade);

    if (isTransfer) {
      fx.reset();
      setEntryType('expense');
      setActiveTab('transfer');
      if (entry.type === 'transfer_out') {
        setWalletId(entry.walletId);
        setOtherWalletId(entry.counterpartWalletId ?? '');
        setPrimaryExpr(formatKeypadValue(entry.amount, entry.currency));
        if (counterpartEntry) {
          setSecondaryExpr(formatKeypadValue(counterpartEntry.amount, counterpartEntry.currency));
        }
      } else {
        setWalletId(entry.counterpartWalletId ?? '');
        setOtherWalletId(entry.walletId);
        setSecondaryExpr(formatKeypadValue(entry.amount, entry.currency));
        if (counterpartEntry) {
          setPrimaryExpr(formatKeypadValue(counterpartEntry.amount, counterpartEntry.currency));
        }
      }
    } else if (isTrade) {
      fx.reset();
      setEntryType(entry.type === 'sell' ? 'income' : 'expense');
      setWalletId(entry.walletId);
      setCategoryId(null);
      setAssetId(entry.assetId ?? null);
      setPrimaryExpr(formatKeypadValue(entry.amount, entry.currency));
    } else {
      setEntryType(entry.type === 'income' ? 'income' : 'expense');
      setWalletId(entry.walletId);
      setCategoryId(entry.categoryId);
      if (entry.fx) {
        fx.fromEntry(entry);
        setPrimaryExpr(formatKeypadValue(entry.fx.amount, entry.fx.currency));
      } else {
        fx.reset();
        setPrimaryExpr(formatKeypadValue(entry.amount, entry.currency));
      }
    }

    const hhmm = entry.time && /^\d{2}:\d{2}/.test(entry.time) ? entry.time.slice(0, 5) : '00:00';
    setDateTime(`${entry.date}T${hhmm}`);
    setNote(entry.note ?? '');
    setTags(entry.tags);
    setExcludeFromReports(entry.excludeFromReports);
    setExcludeTouched(true);
    setInitializedId(entry.id);
    if (counterpartEntry) {
      setCounterpartAppliedId(entry.id);
    }
  }, [isEdit, entry, counterpartEntry, initializedId, fx.fromEntry, fx.reset]);

  useEffect(() => {
    if (!isEdit || !entry || !counterpartEntry || counterpartAppliedId === entry.id) return;
    if (entry.type === 'transfer_out') {
      setSecondaryExpr(formatKeypadValue(counterpartEntry.amount, counterpartEntry.currency));
    } else if (entry.type === 'transfer_in') {
      setPrimaryExpr(formatKeypadValue(counterpartEntry.amount, counterpartEntry.currency));
    }
    setCounterpartAppliedId(entry.id);
  }, [isEdit, entry, counterpartEntry, counterpartAppliedId]);

  // Initialize form from loaded rule in rule edit mode (/recurring/:id/edit)
  useEffect(() => {
    if (!isRuleEdit || !editingRule || walletsQuery.isPending || initializedId === editingRule.id) {
      return;
    }
    const d = editingRule.draft;
    const wCurrency = allWallets.find((w) => w.id === d.walletId)?.currency ?? 'VND';
    if (d.type === 'transfer') {
      setIsTransferMode(true);
      setIsTradeMode(false);
      setEntryType('expense');
      setActiveTab('transfer');
      setWalletId(d.walletId);
      setOtherWalletId(d.toWalletId ?? '');
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
      if (d.amountReceived != null) {
        const toCur = allWallets.find((w) => w.id === d.toWalletId)?.currency ?? 'VND';
        setSecondaryExpr(formatKeypadValue(d.amountReceived, toCur));
      }
    } else if (d.type === 'buy') {
      setIsTradeMode(true);
      setIsTransferMode(false);
      setEntryType('expense');
      setActiveTab('expense');
      setWalletId(d.walletId);
      setCategoryId(null);
      setAssetId(d.assetId ?? null);
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
    } else {
      setIsTradeMode(false);
      setIsTransferMode(false);
      setEntryType(d.type);
      setActiveTab(d.type);
      setWalletId(d.walletId);
      setCategoryId(d.categoryId ?? null);
      setCategoryPicked(Boolean(d.categoryId));
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
    }

    setDateTime(`${editingRule.schedule.startDate}T00:00`);
    setNote(d.note ?? '');
    setTags(d.tags ?? []);
    setExcludeFromReports(Boolean(d.excludeFromReports));
    setExcludeTouched(true);
    setRepeatValue({
      schedule: editingRule.schedule,
      askMe: d.type === 'buy' ? true : editingRule.askMe,
    });
    setInitializedId(editingRule.id);
  }, [isRuleEdit, editingRule, walletsQuery.isPending, allWallets, initializedId]);

  // Initialize form from loaded planned item in confirm mode (/entries/new?planned=<id>)
  useEffect(() => {
    if (
      !isPlannedConfirm ||
      !plannedItem?.draft ||
      walletsQuery.isPending ||
      initializedId === plannedItem.id
    ) {
      return;
    }
    const d = plannedItem.draft;
    const wCurrency = allWallets.find((w) => w.id === d.walletId)?.currency ?? 'VND';
    if (d.type === 'transfer') {
      setIsTransferMode(true);
      setIsTradeMode(false);
      setEntryType('expense');
      setActiveTab('transfer');
      setWalletId(d.walletId);
      setOtherWalletId(d.toWalletId ?? '');
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
      if (d.amountReceived != null) {
        const toCur = allWallets.find((w) => w.id === d.toWalletId)?.currency ?? 'VND';
        setSecondaryExpr(formatKeypadValue(d.amountReceived, toCur));
      }
    } else if (d.type === 'buy') {
      setIsTradeMode(true);
      setIsTransferMode(false);
      setEntryType('expense');
      setActiveTab('expense');
      setWalletId(d.walletId);
      setCategoryId(null);
      setCategoryPicked(false);
      setAssetId(d.assetId ?? null);
      setQuantityText('');
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
    } else {
      setIsTradeMode(false);
      setIsTransferMode(false);
      setEntryType(d.type);
      setActiveTab(d.type);
      setWalletId(d.walletId);
      setCategoryId(d.categoryId ?? null);
      setCategoryPicked(Boolean(d.categoryId));
      setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
    }

    setDateTime(`${plannedItem.dueOn}T00:00`);
    setNote(d.note ?? '');
    setTags(d.tags ?? []);
    setExcludeFromReports(Boolean(d.excludeFromReports));
    setExcludeTouched(true);
    setInitializedId(plannedItem.id);
  }, [isPlannedConfirm, plannedItem, walletsQuery.isPending, allWallets, initializedId]);

  // Initialize form from loaded capture item in confirm mode (/entries/new?planned=<id>)
  useEffect(() => {
    if (
      !isCaptureConfirm ||
      !captureItem?.capture ||
      walletsQuery.isPending ||
      initializedId === captureItem.id
    ) {
      return;
    }
    const d = captureItem.capture.draft;
    const m = captureItem.capture.meta;
    const resolvedWalletId =
      d.walletId && allWallets.some((w) => w.id === d.walletId)
        ? d.walletId
        : pickDefaultWallet(activeWallets);
    const resolvedWallet = allWallets.find((w) => w.id === resolvedWalletId);
    const wCurrency: CurrencyCode = resolvedWallet?.currency ?? 'VND';
    const foreignToWallet = Boolean(
      d.currency && resolvedWallet && d.currency !== resolvedWallet.currency,
    );

    if (d.type === 'transfer') {
      setIsTransferMode(true);
      setIsTradeMode(false);
      setEntryType('expense');
      setActiveTab('transfer');
      setWalletId(resolvedWalletId);
      if (d.toWalletId && allWallets.some((w) => w.id === d.toWalletId)) {
        setOtherWalletId(d.toWalletId);
      }
      setCategoryId(null);
      setCategoryPicked(false);
    } else if (d.type === 'buy' || d.type === 'sell') {
      const tradeEntryType: FormEntryType = d.type === 'sell' ? 'income' : 'expense';
      setIsTradeMode(true);
      setIsTransferMode(false);
      setEntryType(tradeEntryType);
      setActiveTab(tradeEntryType);
      setWalletId(resolvedWalletId);
      setCategoryId(null);
      setCategoryPicked(false);
      setAssetId(d.assetId ?? null);
      setQuantityText(
        d.quantity == null ? (m.sheet?.quantity?.replace(/\./g, ',') ?? '') : '',
      );
      quantityInitializedRef.current = d.quantity == null;
    } else {
      const nextType: FormEntryType = d.type === 'income' ? 'income' : 'expense';
      setIsTradeMode(false);
      setIsTransferMode(false);
      setEntryType(nextType);
      setActiveTab(nextType);
      setWalletId(resolvedWalletId);
      setCategoryId(d.categoryId ?? null);
      setCategoryPicked(Boolean(d.categoryId));
    }

    if (foreignToWallet && d.currency && isCurrencyCode(d.currency)) {
      fx.fromCapture(d, resolvedWallet);
      if (d.amount !== null && d.amount > 0) {
        setPrimaryExpr(formatKeypadValue(d.amount, d.currency));
      } else {
        setPrimaryExpr('');
      }
    } else {
      fx.reset();
      if (d.amount !== null && d.amount > 0) {
        setPrimaryExpr(formatKeypadValue(d.amount, wCurrency));
      } else {
        setPrimaryExpr('');
      }
    }

    const { dateTime: vnDt } = isoToVnDateTime(d.occurredAt, captureItem.dueOn);
    setDateTime(vnDt);

    const baseNote = d.note ?? d.merchant ?? '';
    setNote(baseNote);

    setTags(d.tags ?? []);
    setExcludeFromReports(false);
    setExcludeTouched(true);

    if (d.amount === null || (!foreignToWallet && m.needsAmount)) {
      fold.open('amount');
      setKeypadOpen(true);
      setKeypadFocusToken((n) => n + 1);
    }

    setInitializedId(captureItem.id);
  }, [
    isCaptureConfirm,
    captureItem,
    walletsQuery.isPending,
    allWallets,
    activeWallets,
    initializedId,
    fold.open,
    fx.fromCapture,
    fx.reset,
  ]);

  const selectedWallet = useMemo(() => {
    if (isEdit || isPlannedConfirm) return allWallets.find((w) => w.id === walletId);
    return activeWallets.find((w) => w.id === walletId) ?? activeWallets[0];
  }, [isEdit, isPlannedConfirm, allWallets, activeWallets, walletId]);

  const carryAmountAppliedRef = useRef(false);
  useEffect(() => {
    if (carryAmountAppliedRef.current) return;
    if (!initialCarry || !walletDefaultsApplied || !selectedWallet) return;
    carryAmountAppliedRef.current = true;
    if (
      initialCarry.currency === null &&
      selectedWallet.currency === 'VND' &&
      initialCarry.amountText.trim().length > 0 &&
      primaryExpr.trim().length === 0
    ) {
      setPrimaryExpr(initialCarry.amountText);
    }
  }, [initialCarry, walletDefaultsApplied, selectedWallet, primaryExpr]);
  const otherWallet = useMemo(
    () =>
      isEdit || isPlannedConfirm
        ? allWallets.find((w) => w.id === otherWalletId)
        : (activeWallets.find((w) => w.id === otherWalletId) ??
          activeWallets.find((w) => w.id !== selectedWallet?.id)),
    [isEdit, isPlannedConfirm, allWallets, activeWallets, otherWalletId, selectedWallet?.id],
  );

  const isInvestmentWallet = selectedWallet?.kind === 'investment';
  const walletDecides = isHoldableNewEntry;
  const isInvestmentWalletNew = walletDecides && isInvestmentWallet;
  // A saving wallet's tab 1 records a term deposit (new entries only); Thu and Chuyển stay as they are.
  const isSavingWalletNew =
    selectedWallet?.kind === 'saving' && !isEdit && !isPlannedConfirm && !isRuleEdit;
  // The one ordinary expense a saving wallet takes is a loan payment. Kept beside useEntryLoan's own choice
  // (selectLoan below sets both) because the form's mode has to be known before that hook runs.
  const [payingLoan, setPayingLoan] = useState(
    () => !isEdit && Boolean(searchParams.get('loanId') ?? searchParams.get('loan')),
  );
  const isSavingLoanPayment =
    isSavingWalletNew && payingLoan && !isTransferMode && entryType === 'expense';
  const isDepositMode =
    isSavingWalletNew && !isTransferMode && entryType === 'expense' && !isSavingLoanPayment;
  const depositNeedsVnd = isDepositMode && selectedWallet?.currency !== 'VND';
  const createDeposit = useCreateDeposit();
  const deleteDeposit = useDeleteDeposit();
  const depositReasonId = useId();
  const depositBalanceErrorId = useId();
  const transferReasonId = useId();
  const splitReasonId = useId();
  const tradeReasonId = useId();
  const saveAmountReasonId = useId();
  const [depositStartDate, setDepositStartDate] = useState<string>(() => todayLocal());
  const [depositEndDate, setDepositEndDate] = useState<string | null>(null);
  const [depositRateText, setDepositRateText] = useState('');
  const [urlReservationId] = useState(() => searchParams.get('reservation'));
  const [depositPurpose, setDepositPurpose] = useState(() => searchParams.get('reservation'));
  const [depositFunding, setDepositFunding] = useState<{ walletId: string; purposeId: string; lots: ReservationLotSelection[] } | null>(null);
  const [reviewDepositFunding, setReviewDepositFunding] = useState(false);
  const [carryReservation, setCarryReservation] = useState(() => Boolean(searchParams.get('reservation')));
  const [reservationReview, setReservationReview] = useState<ReserveEntryReview | null>(null);
  const reservationConflictKey = useRef<string | null>(null);
  const pendingReservationSave = useRef<{
    entryKey: string;
    funding: ReservationFunding[];
    requestId: string;
  } | null>(null);
  const reservationQuery = useReservations({ enabled: selectedWallet?.currency === 'VND' || isTransferMode });
  // A server balance error, kept with the amount, wallet and payer it was about: changing any of them drops it.
  const [depositErrorFor, setDepositErrorFor] = useState<{
    text: string;
    minor: number;
    walletId: string;
    cashWalletId: string | null;
  } | null>(null);
  const assetsQuery = useAssets({ enabled: isInvestmentWallet || isTradeMode });
  const holdingsQuery = useHoldings(selectedWallet?.id, {
    enabled: isTradeMode && entryType === 'income' && Boolean(selectedWallet?.id),
  });

  const allAssets = useMemo(
    () => assetsQuery.data?.assets ?? [],
    [assetsQuery.data?.assets],
  );
  const selectedAsset = useMemo(
    () =>
      allAssets.find((a) => a.id === assetId) ??
      (pickedAsset && pickedAsset.id === assetId ? pickedAsset : null),
    [allAssets, assetId, pickedAsset],
  );

  useEffect(() => {
    if (!isTradeMode || quantityInitializedRef.current || !selectedAsset) return;
    if (isEdit && entry && entry.quantity != null) {
      setQuantityText(formatQuantity(entry.quantity, quantityInputDecimals(selectedAsset)));
      quantityInitializedRef.current = true;
      return;
    }
    const capQty = captureItem?.capture?.draft.quantity;
    if (isCaptureConfirm && capQty != null && capQty > 0) {
      setQuantityText(formatQuantity(capQty, quantityInputDecimals(selectedAsset)));
      quantityInitializedRef.current = true;
    }
  }, [isEdit, entry, isCaptureConfirm, captureItem, isTradeMode, selectedAsset]);

  const parsedQuantity = useMemo(
    () =>
      isTradeMode && selectedAsset
        ? parseQuantity(quantityText, quantityInputDecimals(selectedAsset))
        : null,
    [isTradeMode, selectedAsset, quantityText],
  );

  const heldQuantity = useMemo(() => {
    if (!isTradeMode || entryType !== 'income' || !selectedAsset || !holdingsQuery.data) return null;
    const baseHeld =
      holdingsQuery.data.holdings.find((h) => h.assetId === selectedAsset.id)?.quantity ?? 0;
    if (
      isEdit &&
      entry?.type === 'sell' &&
      entry.walletId === selectedWallet?.id &&
      entry.assetId === selectedAsset.id &&
      entry.quantity != null
    ) {
      return baseHeld + entry.quantity;
    }
    return baseHeld;
  }, [isTradeMode, entryType, selectedAsset, holdingsQuery.data, isEdit, entry, selectedWallet?.id]);

  const isClientOversell =
    isTradeMode &&
    entryType === 'income' &&
    parsedQuantity !== null &&
    heldQuantity !== null &&
    parsedQuantity > heldQuantity;
  const showOversellError = isClientOversell || Boolean(serverOversellError);

  const fromWallet = isTransferMode
    ? entryType === 'expense'
      ? selectedWallet
      : otherWallet
    : undefined;
  const toWallet = isTransferMode
    ? entryType === 'expense'
      ? otherWallet
      : selectedWallet
    : undefined;

  const hasArchivedWallet =
    isEntryEdit &&
    (isTransferMode
      ? Boolean(fromWallet?.archived || toWallet?.archived)
      : Boolean(selectedWallet?.archived));

  const isDiffCurrencyTransfer =
    isTransferMode &&
    !transferFromLoanId &&
    Boolean(fromWallet && toWallet && fromWallet.currency !== toWallet.currency);

  const canUseFx =
    !isTransferMode &&
    !isTradeMode &&
    !isRuleEdit &&
    !isDirectEdit &&
    !(isPlannedConfirm && !isCaptureConfirm) &&
    repeatValue === null;

  const walletCurrency: CurrencyCode = selectedWallet?.currency ?? 'VND';
  const isForeignEntry = canUseFx && fx.currency !== null && fx.currency !== walletCurrency;
  const primaryCurrency: CurrencyCode =
    isForeignEntry && fx.currency ? fx.currency : walletCurrency;
  const secondaryCurrency: CurrencyCode = otherWallet?.currency ?? 'VND';

  const activeCurrency: CurrencyCode =
    isTransferMode && activeTransferField === 'secondary' && isDiffCurrencyTransfer
      ? secondaryCurrency
      : primaryCurrency;

  const activeExpr =
    isTransferMode && activeTransferField === 'secondary' && isDiffCurrencyTransfer
      ? secondaryExpr
      : primaryExpr;

  const spokenAmountRef = useRef('');

  const setActiveExpr = (next: string) => {
    announceSoon(() => spokenAmountRef.current);
    setValidationError(null);
    if (isTransferMode && activeTransferField === 'secondary' && isDiffCurrencyTransfer) {
      setSecondaryExpr(next);
    } else {
      fx.onAmountEdited();
      setPrimaryExpr(next);
    }
  };

  const primaryMinor = evaluateAmountExpression(primaryExpr, primaryCurrency);
  const secondaryMinor = evaluateAmountExpression(secondaryExpr, secondaryCurrency);
  const fxWalletMinor = useMemo(
    () => (isForeignEntry ? fx.convert(primaryMinor, walletCurrency) : primaryMinor),
    [isForeignEntry, fx.convert, primaryMinor, walletCurrency],
  );
  const activeMinor =
    isTransferMode && activeTransferField === 'secondary' && isDiffCurrencyTransfer
      ? secondaryMinor
      : primaryMinor;
  const sentMinor = isTransferMode
    ? entryType === 'expense'
      ? primaryMinor
      : secondaryMinor
    : primaryMinor;
  const receivedMinor = isTransferMode
    ? entryType === 'expense'
      ? secondaryMinor
      : primaryMinor
    : null;

  const fxLastRatesQuery = useFxLastRates(walletCurrency, {
    enabled: canUseFx && Boolean(selectedWallet) && (fx.sheetEverOpened || fx.currency !== null),
  });
  const fxRateProvider = useMemo<CurrencyRateProvider>(() => {
    const rawRates = fxLastRatesQuery.data?.rates ?? {};
    const remembered: Record<string, { rate: number; label?: string }> = {};
    for (const [code, item] of Object.entries(rawRates)) {
      const ms = Date.parse(item.at);
      let label: string | undefined;
      if (Number.isFinite(ms)) {
        const days = Math.floor((Date.now() - ms) / 86_400_000);
        if (days <= 0) label = t('fx.ageToday');
        else if (days >= 60) label = t('fx.ageMonths', { n: Math.floor(days / 30) });
        else label = t('fx.ageDays', { n: days });
      }
      remembered[code] = label ? { rate: item.rate, label } : { rate: item.rate };
    }
    return {
      remembered,
      pinned: fxLastRatesQuery.data?.used ?? [],
      rememberedSource: 'last',
      fetchOnline: (from) =>
        fetchPairRate(from, walletCurrency).then((r) => ({ rate: r.rate, stale: r.stale })),
    };
  }, [fxLastRatesQuery.data, walletCurrency, t]);

  const handleApplyCurrencyRate = useCallback(
    (result: CurrencyRateResult) => {
      setValidationError(null);
      const { switchedToWallet } = fx.apply(result, walletCurrency);
      if (switchedToWallet && isForeignEntry && fxWalletMinor !== null) {
        setPrimaryExpr(formatKeypadValue(fxWalletMinor, walletCurrency));
      }
    },
    [fx.apply, walletCurrency, isForeignEntry, fxWalletMinor],
  );

  const isPlainNewEntry =
    !isEdit && !isPlannedConfirm && !isTransferMode && !isTradeMode;
  const dismissedMatchDate = dateTime.split('T')[0] || todayLocal();
  const dismissedMatchCandidate =
    isPlainNewEntry && primaryMinor !== null && primaryMinor > 0;
  const debouncedDismissedAmount = useDebouncedValue(
    dismissedMatchCandidate ? primaryMinor : null,
    400,
  );
  const debouncedDismissedCurrency = useDebouncedValue(primaryCurrency, 400);
  const debouncedDismissedDate = useDebouncedValue(dismissedMatchDate, 400);
  const dismissedMatchEnabled =
    dismissedMatchCandidate &&
    debouncedDismissedAmount !== null &&
    debouncedDismissedAmount > 0;
  const dismissedMatchQuery = useDismissedMatch(
    dismissedMatchEnabled
      ? {
          amount: debouncedDismissedAmount,
          currency: debouncedDismissedCurrency,
          at: debouncedDismissedDate,
        }
      : null,
    { enabled: dismissedMatchEnabled },
  );
  const dismissedMatchItem =
    dismissedMatchQuery.data?.item &&
    dismissedMatchQuery.data.item.id !== restoredDismissedId
      ? dismissedMatchQuery.data.item
      : null;

  const isBuyMode = isTradeMode && entryType === 'expense';
  const isSellMode = isTradeMode && entryType === 'income';
  const canRepeat = !isSellMode && !isSavingLoanPayment && !isPlannedConfirm && (!isEdit || isRuleEdit);
  const isRecurringSave = canRepeat && (isRuleEdit || repeatValue !== null);

  const tradeRequestRef = useRef<{ key: string; requestId: string } | null>(null);
  const cashWalletBlockedId = useId();
  const lastUsedWalletIdForCash = useMemo(() => readLastWallet(), [walletId, entryType]);

  const walletAvailableMap = useMemo(() => {
    const map = new Map<string, { available: number; reserved: number }>();
    for (const rw of reservationQuery.data?.wallets ?? []) {
      map.set(rw.walletId, { available: rw.availableMinor, reserved: rw.reservedMinor });
    }
    return map;
  }, [reservationQuery.data?.wallets]);

  const ownWalletCashInfo = useMemo(() => {
    if (!selectedWallet) return { available: 0, reserved: 0 };
    return walletAvailableMap.get(selectedWallet.id) ?? { available: selectedWallet.balance, reserved: 0 };
  }, [selectedWallet, walletAvailableMap]);

  const everydayCashWalletOptions = useMemo(() => {
    if (!selectedWallet) return [];
    return activeWallets
      .filter(
        (w) =>
          w.kind === 'everyday' &&
          w.currency === selectedWallet.currency &&
          w.id !== selectedWallet.id,
      )
      .map((wallet) => ({
        wallet,
        available: walletAvailableMap.get(wallet.id)?.available ?? wallet.balance,
      }));
  }, [activeWallets, selectedWallet, walletAvailableMap]);

  const everydayCashCandidates = useMemo(
    () => everydayCashWalletOptions.map((o) => ({ id: o.wallet.id, isDefault: o.wallet.isDefault })),
    [everydayCashWalletOptions],
  );

  const tradeCashDirection: 'from' | 'to' = entryType === 'income' ? 'to' : 'from';
  const tradeCashResetKey = isEdit
    ? `edit:${entry?.id ?? ''}`
    : `${selectedWallet?.id ?? ''}:${activeTab}`;
  const tradeCashWallet = useCashWallet({
    direction: tradeCashDirection,
    ownWallet: selectedWallet,
    ownCash: ownWalletCashInfo.available,
    everyday: everydayCashCandidates,
    lastUsedId: lastUsedWalletIdForCash,
    amount: primaryMinor ?? 0,
    resetKey: tradeCashResetKey,
    fixed: isEdit,
    initialValue: isEdit ? (entry?.cashWalletId ?? null) : null,
  });

  const savedCashWallet = useMemo(() => {
    if (!isEdit || !entry?.cashWalletId) return null;
    return allWallets.find((w) => w.id === entry.cashWalletId) ?? null;
  }, [isEdit, entry?.cashWalletId, allWallets]);

  const showTradeCashWalletRow =
    isTradeMode &&
    !isPlannedConfirm &&
    !isCaptureConfirm &&
    !isRecurringSave &&
    !isRuleEdit &&
    Boolean(selectedWallet) &&
    (everydayCashWalletOptions.length > 0 || (isEdit && Boolean(entry?.cashWalletId)));

  const tradePayerWallet = useMemo(() => {
    if (!selectedWallet) return undefined;
    if (tradeCashWallet.value === null) return selectedWallet;
    return (
      everydayCashWalletOptions.find((o) => o.wallet.id === tradeCashWallet.value)?.wallet ??
      (savedCashWallet?.id === tradeCashWallet.value ? savedCashWallet : undefined) ??
      selectedWallet
    );
  }, [selectedWallet, tradeCashWallet.value, everydayCashWalletOptions, savedCashWallet]);

  const tradePayerCashInfo = useMemo(() => {
    if (!tradePayerWallet) return { available: 0, reserved: 0 };
    const base = walletAvailableMap.get(tradePayerWallet.id) ?? {
      available: tradePayerWallet.balance,
      reserved: 0,
    };
    const restoring =
      isEdit &&
      entry?.type === 'buy' &&
      (entry.cashWalletId ?? null) === tradeCashWallet.value
        ? entry.amount
        : 0;
    return {
      available: base.available + restoring,
      reserved: base.reserved,
    };
  }, [tradePayerWallet, walletAvailableMap, isEdit, entry, tradeCashWallet.value]);

  const tradeCashBlocked = Boolean(
    isBuyMode &&
      !isPlannedConfirm &&
      !isCaptureConfirm &&
      !isRecurringSave &&
      !isRuleEdit &&
      primaryMinor !== null &&
      primaryMinor > 0 &&
      tradePayerCashInfo.reserved > 0 &&
      primaryMinor > tradePayerCashInfo.available,
  );

  const tradeCashBlockedText =
    tradeCashBlocked && tradePayerWallet
      ? t('personalEntry.cashWalletReservedBlocked', { wallet: tradePayerWallet.name })
      : null;

  const tradeCashShortfallText =
    !tradeCashBlocked &&
    isBuyMode &&
    showTradeCashWalletRow &&
    primaryMinor !== null &&
    primaryMinor > 0 &&
    tradePayerWallet &&
    primaryMinor > tradePayerCashInfo.available
      ? t('personalEntry.cashWalletShortfall', {
          wallet: tradePayerWallet.name,
          amount: formatMoney(primaryMinor - tradePayerCashInfo.available, tradePayerWallet.currency),
        })
      : null;

  const tradeCashReasonText =
    tradeCashWallet.movedOffOwn &&
    showTradeCashWalletRow &&
    selectedWallet &&
    tradePayerWallet &&
    tradePayerWallet.id !== selectedWallet.id
      ? t('personalEntry.cashWalletReason', {
          wallet: selectedWallet.name,
          amount: formatMoney(ownWalletCashInfo.available, selectedWallet.currency),
          payer: tradePayerWallet.name,
        })
      : null;

  const depositOwnCash = ownWalletCashInfo.available + ownWalletCashInfo.reserved;
  const depositLockedToReservation = Boolean(urlReservationId && depositPurpose === urlReservationId);
  const depositCashWallet = useCashWallet({
    direction: 'from',
    ownWallet: selectedWallet,
    ownCash: depositOwnCash,
    everyday: everydayCashCandidates,
    lastUsedId: lastUsedWalletIdForCash,
    amount: activeMinor ?? 0,
    resetKey: `deposit:${selectedWallet?.id ?? ''}`,
    fixed: depositLockedToReservation,
    initialValue: null,
  });

  const showDepositCashWalletRow =
    isDepositMode &&
    !depositNeedsVnd &&
    Boolean(selectedWallet) &&
    everydayCashWalletOptions.length > 0;
  const depositCashWalletId = showDepositCashWalletRow ? depositCashWallet.value : null;
  const depositHasEverydayPayer = depositCashWalletId !== null;
  const depositPayerEntry = depositHasEverydayPayer
    ? everydayCashWalletOptions.find((o) => o.wallet.id === depositCashWalletId)
    : undefined;
  const depositPayerWallet = depositPayerEntry?.wallet ?? selectedWallet;
  const depositPayerAvailable = depositPayerEntry?.available ?? 0;

  const depositCashReasonText =
    depositCashWallet.movedOffOwn &&
    showDepositCashWalletRow &&
    selectedWallet &&
    depositPayerWallet &&
    depositPayerWallet.id !== selectedWallet.id
      ? t('personalEntry.cashWalletReason', {
          wallet: selectedWallet.name,
          amount: formatMoney(depositOwnCash, selectedWallet.currency),
          payer: depositPayerWallet.name,
        })
      : null;

  const canShare =
    !isRuleEdit &&
    !repeatValue &&
    !isForeignEntry &&
    !isTransferMode &&
    !isTradeMode &&
    !isDepositMode &&
    !isSavingLoanPayment &&
    selectedWallet?.currency === 'VND' &&
    Boolean(ledger);

  const quickSplitKind = isLoanMode ? 'loan' : 'shared';
  // "Paid by": someone else in the split paid (Expense only). One id, valid in whichever split is active.
  const [payerOverride, setPayerOverride] = useState<string | null>(null);
  const quickSplit = useQuickSplit({
    view: directView ?? null,
    me: ledger?.ownerPid ?? null,
    kind: quickSplitKind,
    amount: primaryMinor,
    forceFlipped: entryType === 'income',
    payerOverride: entryType === 'expense' ? payerOverride : null,
  });

  const [pickedGroupId, setPickedGroupId] = useState<string | null>(null);
  const canPickGroup = canShare && !isEdit && !isPlannedConfirm && entryType === 'expense';
  const myGroupsQuery = useMyGroups({
    enabled: canPickGroup && (choAiOpen || splitSheetOpen || splitActivated || pickedGroupId !== null),
  });
  const myGroups = useMemo(
    () => (myGroupsQuery.data?.items ?? []).filter((g) => !g.archived && g.preset !== 'direct'),
    [myGroupsQuery.data?.items],
  );
  const [groupChosenIds, setGroupChosenIds] = useState<Set<string>>(() => new Set());
  const [groupMembersInitKey, setGroupMembersInitKey] = useState<string | null>(null);

  const activeGroup = useMemo(
    () => (canPickGroup && pickedGroupId ? (myGroups.find((g) => g.id === pickedGroupId) ?? null) : null),
    [canPickGroup, pickedGroupId, myGroups],
  );

  const {
    view: pickedGroupView,
    error: pickedGroupViewError,
    isLoading: pickedGroupViewLoading,
    refetch: refetchPickedGroupView,
  } = useTripView(activeGroup?.id ?? '', splitSheetOpen ? 20_000 : 0, {
    stopAfterMs: 15 * 60_000,
  });

  const myGroupParticipantId = pickedGroupView?.me.participantId ?? null;
  const groupActivePeople = useMemo(
    () => (pickedGroupView ? pickedGroupView.people.filter((p) => p.status === 'active') : []),
    [pickedGroupView],
  );
  const groupOtherMembers = useMemo(
    () => groupActivePeople.filter((p) => p.id !== myGroupParticipantId),
    [groupActivePeople, myGroupParticipantId],
  );

  // The group's split (mode, per-person values), the same model as the split with people.
  const groupQuickSplit = useQuickSplit({
    view: activeGroup ? (pickedGroupView ?? null) : null,
    me: myGroupParticipantId,
    kind: quickSplitKind,
    amount: primaryMinor,
    payerOverride: entryType === 'expense' ? payerOverride : null,
  });
  const setGroupQuickSplitChosen = groupQuickSplit.setChosen;
  useEffect(() => {
    setGroupQuickSplitChosen(new Set(activeGroup ? groupChosenIds : []));
  }, [activeGroup, groupChosenIds, setGroupQuickSplitChosen]);
  const groupQuickSplitNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of groupActivePeople) {
      map.set(p.id, p.id === myGroupParticipantId ? t('entry.me') : p.name);
    }
    return map;
  }, [groupActivePeople, myGroupParticipantId, t]);

  useEffect(() => {
    if (!activeGroup || !pickedGroupView || pickedGroupView.trip.id !== activeGroup.id) return;
    if (groupMembersInitKey === activeGroup.id) return;
    setGroupChosenIds(new Set(groupOtherMembers.map((p) => p.id)));
    setGroupMembersInitKey(activeGroup.id);
  }, [activeGroup, pickedGroupView, groupMembersInitKey, groupOtherMembers]);

  const groupOptions = useMemo<GroupSplitOption[]>(() => {
    if (!canPickGroup) return [];
    return myGroups.map((g) => {
      const view =
        pickedGroupView && pickedGroupView.trip.id === g.id
          ? pickedGroupView
          : queryClient.getQueryData<TripView>(['trip', g.id]);
      const memberCount = view
        ? view.people.filter((p) => p.status === 'active').length
        : undefined;
      return { id: g.id, name: g.name, ...(memberCount !== undefined ? { memberCount } : {}) };
    });
  }, [canPickGroup, myGroups, pickedGroupView, queryClient]);

  const handedOverGroupRef = useRef<string | null>(null);
  const groupQuickSplitReset = groupQuickSplit.reset;
  const handleSelectGroup = useCallback(
    (groupId: string | null) => {
      handedOverGroupRef.current = null;
      setPickedGroupId(groupId);
      setGroupMembersInitKey(null);
      setGroupChosenIds(new Set());
      setPayerOverride(null);
      groupQuickSplitReset();
      if (groupId !== null) {
        quickSplit.setChosen(new Set());
      }
    },
    [quickSplit.setChosen, groupQuickSplitReset],
  );

  // Hand over to the per-group expense form when the picked trip group uses multi-currency.
  useEffect(() => {
    if (!pickedGroupId || !pickedGroupView) return;
    if (pickedGroupView.trip.id !== pickedGroupId) return;
    if (pickedGroupView.trip.preset !== 'trip' || !pickedGroupView.trip.multiCurrency) return;
    if (handedOverGroupRef.current === pickedGroupId) return;
    handedOverGroupRef.current = pickedGroupId;
    navigate(`/t/${encodeURIComponent(pickedGroupId)}/expenses/new`, {
      replace: true,
      state: addCarryState({
        amountText: primaryExpr,
        currency: primaryCurrency === 'VND' ? null : primaryCurrency,
        note,
        date: dateTime.split('T')[0] || null,
      }),
    });
  }, [pickedGroupId, pickedGroupView, navigate, primaryExpr, primaryCurrency, note, dateTime]);

  const handleToggleGroupMember = useCallback((memberId: string) => {
    setGroupChosenIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }, []);

  const handleSelectAllGroupMembers = useCallback(() => {
    setGroupChosenIds(new Set(groupOtherMembers.map((m) => m.id)));
  }, [groupOtherMembers]);

  const handleClearAllGroupMembers = useCallback(() => {
    setGroupChosenIds(new Set());
  }, []);

  const groupMyShare = useMemo(() => {
    if (!activeGroup || !iAmPartOfThis || !myGroupParticipantId) return null;
    const res = groupQuickSplit.result;
    if (!res?.ok) return null;
    return res.shares.find((sh) => sh.participantId === myGroupParticipantId)?.amount ?? null;
  }, [activeGroup, iAmPartOfThis, myGroupParticipantId, groupQuickSplit.result]);

  const isActiveSplit = canShare && (quickSplit.chosen.size > 0 || activeGroup !== null);
  const isActiveLoan = isActiveSplit && isLoanMode;
  // Every VND-only user still needs this button: it is how a foreign amount (paying abroad) is entered on a VND wallet.
  const showCurrencyButton =
    canUseFx && !isActiveSplit;

  // Initialize form from a direct quick expense in edit mode (/entries/:id/edit?group=1)
  useEffect(() => {
    if (
      !isDirectEdit ||
      !directExpense ||
      !ledger ||
      (!directGroupRow && !listQuery.isFetched) ||
      initializedId === directExpense.id
    ) {
      return;
    }
    const link = directGroupRow?.link ?? null;
    const isLoan = link?.intent === 'loan';
    const nextKind = isLoan ? 'loan' : 'shared';
    const isBorrowed = isLoan && Boolean(ledger.ownerPid && directExpense.payerId !== ledger.ownerPid);
    const nextTab: FormEntryType = isBorrowed ? 'income' : 'expense';

    setActiveTab(nextTab);
    setEntryType(nextTab);
    setIAmPartOfThis(!isLoan);
    setIsTransferMode(false);
    setIsTradeMode(false);

    const defVndId = (vndWallets.find((w) => w.isDefault) ?? vndWallets[0])?.id ?? '';
    setWalletId(link?.walletId ?? defVndId);

    const cats = categoriesQuery.data?.categories ?? [];
    if (isLoan) {
      if (link?.categoryId) {
        const linkCat = cats.find((c) => c.id === link.categoryId);
        const isAutomaticLoanCat =
          (linkCat ? isLoanLinkCategory(linkCat) : false) ||
          link.categoryId.endsWith(':lend') ||
          link.categoryId.endsWith(':borrow');
        setCategoryId(link.categoryId);
        setCategoryPicked(!isAutomaticLoanCat);
      } else if (directExpense.categoryKey) {
        const matched =
          cats.find((c) => c.systemKey === directExpense.categoryKey) ??
          cats.find((c) => c.id.endsWith(`:${directExpense.categoryKey}`)) ??
          null;
        setCategoryId(matched?.id ?? null);
        setCategoryPicked(Boolean(matched));
      } else {
        setCategoryId(null);
        setCategoryPicked(false);
      }
    } else {
      const fallbackGroupCatId =
        cats.find((c) => c.type === 'expense' && c.name === 'Nhóm')?.id ??
        cats.find((c) => c.type === 'expense' && c.systemKey === 'general')?.id ??
        cats.find((c) => c.type === 'expense' && !c.hidden)?.id ??
        null;
      const resolvedCatId =
        link?.categoryId ??
        groupSettingsQuery.data?.settings.defaultGroupCategoryId ??
        fallbackGroupCatId;
      setCategoryId(resolvedCatId);
      setCategoryPicked(Boolean(resolvedCatId));
    }

    setPrimaryExpr(formatKeypadValue(directExpense.amount, 'VND'));
    setDateTime(`${directExpense.spentOn}T00:00`);
    setNote(directExpense.description);
    setTags(link?.tagIds ?? []);
    setExcludeFromReports(link?.excludeFromReports ?? false);
    setExcludeTouched(true);
    quickSplit.loadExpense(directExpense, ledger.ownerPid, nextKind);
    setInitializedId(directExpense.id);
  }, [
    isDirectEdit,
    directExpense,
    ledger,
    directGroupRow,
    listQuery.isFetched,
    initializedId,
    vndWallets,
    categoriesQuery.data?.categories,
    groupSettingsQuery.data?.settings.defaultGroupCategoryId,
    quickSplit,
  ]);

  const lendCategory = useMemo(
    () =>
      (categoriesQuery.data?.categories ?? []).find(
        (c) => c.type === 'expense' && !c.hidden && (c.systemKey === 'lend' || c.id.endsWith(':lend')),
      ) ?? null,
    [categoriesQuery.data?.categories],
  );
  const borrowCategory = useMemo(
    () =>
      (categoriesQuery.data?.categories ?? []).find(
        (c) => c.type === 'income' && !c.hidden && (c.systemKey === 'borrow' || c.id.endsWith(':borrow')),
      ) ?? null,
    [categoriesQuery.data?.categories],
  );
  const isExpenseForLoan =
    !isPlannedConfirm && !isRuleEdit && !isDirectEdit && !isRecurringSave &&
    !isActiveSplit && !isTradeMode && !isDepositMode && !isTransferMode &&
    activeTab === 'expense' && entryType === 'expense';
  const supportsContractLoan = isExpenseForLoan && walletCurrency === 'VND' && !isForeignEntry;
  const isBorrowEligibleContext =
    !isTransferMode &&
    !isTradeMode &&
    !isDepositMode &&
    entryType === 'income' &&
    !isActiveSplit &&
    !isEdit &&
    !isPlannedConfirm &&
    !isRuleEdit;
  const loansQuery = useLoans({
    enabled:
      supportsContractLoan ||
      (isTransferMode && !isEdit && !isPlannedConfirm) ||
      isBorrowEligibleContext,
  });
  const activeLoans = useMemo(
    () => (loansQuery.data?.loans ?? []).filter((l) => !l.archivedAt),
    [loansQuery.data?.loans],
  );
  const allowBorrowCategoryInPicker = isBorrowEligibleContext && activeLoans.length > 0;
  const pickerCategories = useMemo(
    () =>
      (categoriesQuery.data?.categories ?? []).filter((c) => {
        if (HIDDEN_PICKER_CATEGORY_KEYS.has(c.systemKey ?? '')) return false;
        if (isLoanLinkCategory(c)) {
          return (
            allowBorrowCategoryInPicker &&
            c.type === 'income' &&
            (c.systemKey === 'borrow' || c.id.endsWith(':borrow'))
          );
        }
        return true;
      }),
    [categoriesQuery.data?.categories, allowBorrowCategoryInPicker],
  );

  // A category list loaded before group settings created the loan starters lacks them: load it again once.
  const loanStartersRefetchedRef = useRef(false);
  useEffect(() => {
    if (!isLoanMode || !groupSettingsQuery.isSuccess || !categoriesQuery.data) return;
    if (lendCategory && borrowCategory) return;
    if (loanStartersRefetchedRef.current) return;
    loanStartersRefetchedRef.current = true;
    void categoriesQuery.refetch();
  }, [isLoanMode, groupSettingsQuery.isSuccess, categoriesQuery, lendCategory, borrowCategory]);

  const quickSplitNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of quickSplit.people) {
      map.set(p.id, p.id === ledger?.ownerPid ? t('entry.me') : p.name);
    }
    return map;
  }, [quickSplit.people, ledger?.ownerPid, t]);

  const choAiValue = useMemo<ChoAiDestination>(() => {
    if (activeGroup) {
      return { kind: 'group', tripId: activeGroup.id };
    }
    if (quickSplit.chosen.size === 1) {
      const onlyId = [...quickSplit.chosen][0]!;
      return {
        kind: 'person',
        key: onlyId,
        name: quickSplitNames.get(onlyId) ?? onlyId,
      };
    }
    return { kind: 'me' };
  }, [activeGroup, quickSplit.chosen, quickSplitNames]);

  const choAiGroups = useMemo<
    Array<Omit<ChoAiGroupOption, 'peopleCount'> & { peopleCount: number | null }>
  >(() => {
    if (!canPickGroup) return [];
    const memberCountById = new Map<string, number>();
    for (const g of groupOptions) {
      if (g.memberCount !== undefined) memberCountById.set(g.id, g.memberCount);
    }
    return myGroups.map((g) => {
      const cachedView =
        pickedGroupView && pickedGroupView.trip.id === g.id
          ? pickedGroupView
          : queryClient.getQueryData<TripView>(['trip', g.id]);
      const count =
        memberCountById.get(g.id) ??
        (cachedView ? cachedView.people.filter((p) => p.status === 'active').length : null);
      return {
        tripId: g.id,
        name: g.name,
        kindLabel: g.preset === 'sport' ? t('create.presetSport') : t('create.presetTrip'),
        peopleCount: count,
        multiCurrency: Boolean(cachedView?.trip.multiCurrency),
      };
    });
  }, [canPickGroup, myGroups, groupOptions, pickedGroupView, queryClient, t]);

  const choAiPeople = useMemo<ChoAiPersonOption[]>(() => {
    const meId = ledger?.ownerPid ?? null;
    const rank = new Map(quickSplit.chipIds.map((pid, i) => [pid, i]));
    const order = (pid: string) => rank.get(pid) ?? Number.MAX_SAFE_INTEGER;
    return quickSplit.people
      .filter((p) => p.id !== meId)
      .sort((a, b) => order(a.id) - order(b.id))
      .slice(0, 6)
      .map((p) => ({ key: p.id, name: p.name, avatarUrl: p.avatarUrl }));
  }, [quickSplit.people, quickSplit.chipIds, ledger?.ownerPid]);

  const handlePickChoAi = useCallback(
    (next: ChoAiDestination) => {
      if (next.kind === 'me') {
        handleSelectGroup(null);
        quickSplit.setChosen(new Set());
        return;
      }
      if (next.kind === 'group') {
        setSplitActivated(true);
        handleSelectGroup(next.tripId);
        return;
      }
      setSplitActivated(true);
      handleSelectGroup(null);
      quickSplit.setChosen(new Set([next.key]));
    },
    [handleSelectGroup, quickSplit.setChosen],
  );

  // The people sheet opened from Cho ai → "Người khác" and closed with nobody picked: its "Chia cho" row goes away,
  // so give focus back to the Cho ai row instead of losing it.
  const choAiRowRef = useRef<HTMLButtonElement>(null);
  const wasSplitSheetOpen = useRef(false);
  useEffect(() => {
    if (wasSplitSheetOpen.current && !splitSheetOpen && activeGroup === null && quickSplit.chosen.size === 0) {
      choAiRowRef.current?.focus();
    }
    wasSplitSheetOpen.current = splitSheetOpen;
  }, [splitSheetOpen, activeGroup, quickSplit.chosen.size]);

  const choAiRowLabel =
    entryType === 'income'
      ? t('entry.fromWho')
      : activeGroup
        ? t('entry.groupRow')
        : t('entry.choAi');

  const choAiRowValue = activeGroup
    ? activeGroup.name
    : quickSplit.chosen.size > 0
      ? [...quickSplit.chosen].map((pid) => quickSplitNames.get(pid) ?? pid).join(', ')
      : t('choAi.me');

  // "Paid by": you, or one of the people / group members in the split (Expense only).
  const activeSplitState = activeGroup ? groupQuickSplit : quickSplit;
  const splitMeId = activeGroup ? myGroupParticipantId : (ledger?.ownerPid ?? null);
  const setActiveSplitFlipped = activeSplitState.setFlipped;
  // Also true when an edit loads an expense someone else paid.
  const someoneElsePaid =
    entryType === 'expense' && isActiveSplit && quickSplitKind === 'shared' && activeSplitState.flipped;
  const payerOptions = useMemo<PayerOption[]>(() => {
    if (entryType !== 'expense' || !isActiveSplit || !splitMeId) return [];
    const people = activeGroup ? groupActivePeople : quickSplit.people;
    const chosen = activeGroup ? groupChosenIds : quickSplit.chosen;
    const others = people.filter((p) => p.id !== splitMeId && chosen.has(p.id));
    if (others.length === 0) return [];
    const meView = people.find((p) => p.id === splitMeId);
    return [
      { id: splitMeId, name: t('entry.me'), avatarUrl: meView?.avatarUrl ?? null },
      ...others.map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null })),
    ];
  }, [entryType, isActiveSplit, splitMeId, activeGroup, groupActivePeople, quickSplit.people, groupChosenIds, quickSplit.chosen, t]);
  const payerDisplayName = someoneElsePaid
    ? (payerOptions.find((o) => o.id === activeSplitState.payerId)?.name ?? null)
    : null;
  const handlePickPayer = useCallback(
    (id: string) => {
      if (id === splitMeId) {
        setPayerOverride(null);
        setActiveSplitFlipped(false);
        return;
      }
      // Someone else paid: it's your expense only if you're in it.
      setIAmPartOfThis(true);
      setPayerOverride(id);
    },
    [splitMeId, setActiveSplitFlipped],
  );
  // The payer was unticked (or the split went away): back to you.
  useEffect(() => {
    if (payerOverride !== null && isActiveSplit && !payerOptions.some((o) => o.id === payerOverride)) {
      setPayerOverride(null);
    }
  }, [payerOverride, isActiveSplit, payerOptions]);

  const otherChosenNames = useMemo(() => {
    if (!canShare || quickSplit.chosen.size === 0) return [];
    const byId = new Map(quickSplit.people.map((p) => [p.id, p.name]));
    const names: string[] = [];
    for (const pid of quickSplit.chosen) {
      if (pid === ledger?.ownerPid) continue;
      const name = byId.get(pid);
      if (name) names.push(name);
    }
    return names;
  }, [canShare, quickSplit.chosen, quickSplit.people, ledger?.ownerPid]);

  const chosenPersonNames = useMemo(
    () => (isLoanMode ? [] : otherChosenNames),
    [isLoanMode, otherChosenNames],
  );

  const splitNoteTargetName = activeGroup
    ? t('entry.splitNoteGroup')
    : otherChosenNames.length === 1
      ? otherChosenNames[0]!
      : t('entry.splitNoteThey');

  const guessEnabled =
    !isEdit &&
    !isPlannedConfirm &&
    activeTab === 'expense' &&
    !isTransferMode &&
    !isTradeMode &&
    !isActiveLoan &&
    !activeGroup &&
    !categoryPicked;

  const rawGuessedCategoryId = useCategoryGuess({
    personNames: chosenPersonNames,
    amount: primaryMinor,
    enabled: guessEnabled,
  });

  const guessedCategoryId = useMemo(() => {
    if (!rawGuessedCategoryId) return null;
    const cats = categoriesQuery.data?.categories;
    if (!cats) return rawGuessedCategoryId;
    return cats.some((c) => c.id === rawGuessedCategoryId && c.type === 'expense' && !c.hidden)
      ? rawGuessedCategoryId
      : null;
  }, [rawGuessedCategoryId, categoriesQuery.data?.categories]);

  const autoLoanCategory = entryType === 'income' ? borrowCategory : lendCategory;

  const recentCategories = useMemo(() => {
    if (isTransferMode || isTradeMode || isDepositMode) return [];
    const visible = pickerCategories.filter(
      (c) =>
        c.type === entryType &&
        !c.hidden &&
        (!selectedWallet || isCategoryVisibleIn(c, pickerCategories, selectedWallet)),
    );
    const byId = new Map(visible.map((c) => [c.id, c]));
    const picked: CategoryView[] = [];
    const seen = new Set<string>();
    for (const id of categoriesQuery.data?.recentIds ?? []) {
      if (picked.length >= 4) break;
      const cat = byId.get(id);
      if (cat && !seen.has(cat.id)) {
        seen.add(cat.id);
        picked.push(cat);
      }
    }
    if (picked.length < 4) {
      const topLevel = visible
        .filter((c) => c.parentId === null && !seen.has(c.id))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      for (const cat of topLevel) {
        if (picked.length >= 4) break;
        seen.add(cat.id);
        picked.push(cat);
      }
    }
    return picked;
  }, [
    isTransferMode,
    isTradeMode,
    isDepositMode,
    pickerCategories,
    entryType,
    selectedWallet,
    categoriesQuery.data?.recentIds,
  ]);
  // A guess still needs the grid so the user can confirm it; a loan's automatic category counts as chosen.
  const hasPickedCategory = Boolean(categoryId) || (isActiveLoan && Boolean(autoLoanCategory));
  const effectiveCategoryId = isActiveLoan
    ? (autoLoanCategory?.id ?? null)
    : categoryPicked
      ? categoryId
      : (categoryId ?? guessedCategoryId);
  const activeGuessedId = !categoryPicked && !categoryId && !isActiveLoan ? guessedCategoryId : null;
  const isCategoryGuessed = Boolean(activeGuessedId && effectiveCategoryId === activeGuessedId);

  const pickedSuggestionCategory =
    categoryPicked && effectiveCategoryId
      ? ((categoriesQuery.data?.categories ?? []).find((c) => c.id === effectiveCategoryId) ?? null)
      : null;
  const { suggestions: noteSuggestions, heading: noteSuggestionsHeading } = useNoteSuggestions({
    query: note,
    categoryId: categoryPicked ? (effectiveCategoryId ?? null) : null,
    categoryName: pickedSuggestionCategory ? categoryLabel(pickedSuggestionCategory, t) : null,
    destinationId: activeGroup?.id ?? null,
    destinationName: activeGroup?.name ?? null,
    enabled: !isTransferMode && !isTradeMode && !isDepositMode && !isRuleEdit,
  });
  const noteCategoryInfo = useCallback(
    (cid: string | null) => {
      if (!cid) return null;
      const cat = (categoriesQuery.data?.categories ?? []).find((c) => c.id === cid);
      if (!cat) return null;
      return { icon: categoryIconName(cat.icon, entryType), label: categoryLabel(cat, t) };
    },
    [categoriesQuery.data?.categories, entryType, t],
  );
  const recentRowCategories = useMemo(() => {
    const guessedCat = activeGuessedId
      ? pickerCategories.find((c) => c.id === activeGuessedId)
      : undefined;
    const combined = guessedCat
      ? [guessedCat, ...recentCategories.filter((c) => c.id !== guessedCat.id)]
      : recentCategories;
    return combined.slice(0, 3);
  }, [activeGuessedId, pickerCategories, recentCategories]);

  const recentStripChips = useMemo<RecentCategoryChip[]>(
    () =>
      recentRowCategories.map((cat) => ({
        id: cat.id,
        label: categoryLabel(cat, t),
        icon: categoryIconName(cat.icon, entryType),
      })),
    [recentRowCategories, t, entryType],
  );

  const supportsEventTags = !isTransferMode && !isTradeMode && !isDepositMode;
  const entryDate = dateTime.split('T')[0] || todayLocal();

  const transferPickerLoans = useMemo(
    () =>
      activeLoans.map((l) => ({
        id: l.id,
        name: l.name,
        lender: l.lender,
        principalLeft: l.state.principalLeft,
      })),
    [activeLoans],
  );
  const transferFromLoan = useMemo(
    () =>
      isTransferMode && !isEdit && !isPlannedConfirm && transferFromLoanId
        ? (activeLoans.find((l) => l.id === transferFromLoanId) ?? null)
        : null,
    [isTransferMode, isEdit, isPlannedConfirm, transferFromLoanId, activeLoans],
  );
  const isLoanDisburseTransfer = Boolean(transferFromLoan);
  const selectedEffectiveCategory = useMemo(
    () =>
      effectiveCategoryId
        ? (categoriesQuery.data?.categories ?? []).find((c) => c.id === effectiveCategoryId) ?? null
        : null,
    [effectiveCategoryId, categoriesQuery.data?.categories],
  );
  const isBorrowCategoryPicked = Boolean(
    selectedEffectiveCategory &&
      (selectedEffectiveCategory.systemKey === 'borrow' ||
        selectedEffectiveCategory.id.endsWith(':borrow')),
  );
  const showBorrowLoanRow =
    isBorrowEligibleContext &&
    isBorrowCategoryPicked &&
    activeLoans.length > 0 &&
    selectedWallet?.currency === 'VND';
  const selectedBorrowLoan = useMemo(
    () =>
      showBorrowLoanRow && borrowLoanId
        ? (activeLoans.find((l) => l.id === borrowLoanId) ?? null)
        : null,
    [showBorrowLoanRow, borrowLoanId, activeLoans],
  );
  const activeDisbursementLoan = isLoanDisburseTransfer ? transferFromLoan : selectedBorrowLoan;
  const isLoanDisbursementLinked = Boolean(activeDisbursementLoan);
  const disbursementLoanHistory = useLoanHistory(activeDisbursementLoan?.id, {
    enabled: Boolean(activeDisbursementLoan),
  });
  const recordLoanDisbursement = useRecordManualLoanDraw(activeDisbursementLoan?.id ?? '');
  const reverseLoanDisbursement = useReverseLoanAction(activeDisbursementLoan?.id ?? '');

  useEffect(() => {
    if (borrowLoanId && selectedWallet && selectedWallet.currency !== 'VND') {
      setBorrowLoanId(null);
    }
  }, [borrowLoanId, selectedWallet]);

  const loanEditQuery = usePersonalEntry(id, { enabled: isEdit && !isDirectEdit && entry?.type === 'expense' && entry.currency === 'VND' });
  const loanEntry: (EntryView & EntryReservationInput) | null = loanEditQuery.data?.entry ?? entry;
  const loanChoices = (loansQuery.data?.loans ?? []).filter((loan) => !loan.archivedAt || loan.id === loanEntry?.loanAllocation?.loanId);
  const urlLoanId = isEdit ? null : searchParams.get('loanId') ?? searchParams.get('loan');
  const entryLoan = useEntryLoan({
    enabled: supportsContractLoan,
    loans: loanChoices,
    entry: loanEntry,
    initialLoanId: urlLoanId,
    initialDueId: searchParams.get('dueId'),
    initialPart: searchParams.get('part'),
    amount: activeMinor,
    date: entryDate,
    walletId: selectedWallet?.id,
    fx: isForeignEntry,
    editing: isEdit,
    reservationLots: reservationQuery.data?.lots,
  });
  const loanPayment = {
    ...entryLoan,
    selectLoan: (loanId: string | null) => {
      entryLoan.selectLoan(loanId);
      setPayingLoan(loanId !== null);
    },
  };
  const isContractLoanActive = isExpenseForLoan && Boolean(loanPayment.loanId);
  const isContractLoanOtherPayer = loanPayment.isOther;
  const saveLoanExpense = useSaveLoanExpense();
  const deleteLoanExpense = useDeleteLoanExpense();
  const recordOtherLoanPayment = useRecordManualLoanPayment(loanPayment.loanId ?? '');
  const reverseOtherLoanPayment = useReverseLoanAction(loanPayment.loanId ?? '');
  const loanConflict = [saveLoanExpense.error, recordOtherLoanPayment.error].find((error) => error?.status === 409);
  const [acceptedLoanConflict, setAcceptedLoanConflict] = useState<ApiClientError>();
  const mustReviewLoan = Boolean(loanConflict && loanConflict !== acceptedLoanConflict);
  const loanPartDefaults = useLoanPartDefaults(urlLoanId, { enabled: isContractLoanActive && Boolean(urlLoanId) });
  const appliedLoanDefaults = useRef<string | null>(null);
  const appliedLoanWallet = useRef(false);
  useEffect(() => {
    if (!urlLoanId || activeTab !== 'expense' || !walletDefaultsApplied || appliedLoanWallet.current) return;
    appliedLoanWallet.current = true;
    // A saving wallet pays only when it was asked for; otherwise start on an everyday one.
    const askedFor = selectedWallet?.id === searchParams.get('wallet');
    if (selectedWallet?.currency === 'VND' && (selectedWallet.kind !== 'saving' || askedFor)) return;
    const vndWallet = activeWallets.find((wallet) => wallet.currency === 'VND' && wallet.kind !== 'saving');
    if (vndWallet) setWalletId(vndWallet.id);
  }, [activeTab, activeWallets, searchParams, selectedWallet, urlLoanId, walletDefaultsApplied]);
  const loanDefaultPart = loanPayment.purpose === 'fee' ? 'fee'
    : loanPayment.due?.type === 'monthly' || searchParams.get('part') === 'interest' ? 'interest' : 'principal';
  const loanDefaultCategory = loanPartDefaults.data?.[loanDefaultPart]?.categoryId;
  const initialDueAmount = loanPayment.limits
    ? loanPayment.limits.principal + loanPayment.limits.interest : 0;
  const appliedLoanAmount = useRef(false);
  useEffect(() => {
    if (!urlLoanId || !searchParams.get('dueId') || !loanPayment.ready || !initialDueAmount ||
      appliedLoanAmount.current || loanPayment.loanId !== urlLoanId) return;
    appliedLoanAmount.current = true;
    if (!primaryExpr.trim()) {
      setPrimaryExpr(formatKeypadValue(initialDueAmount, 'VND'));
      setKeypadOpen(false);
    }
  }, [urlLoanId, searchParams, loanPayment.ready, loanPayment.loanId, initialDueAmount, primaryExpr]);

  useEffect(() => {
    if (!loanDefaultCategory || !urlLoanId || appliedLoanDefaults.current === urlLoanId ||
      !isContractLoanActive || categoryPicked || loanPayment.loanId !== urlLoanId) return;
    appliedLoanDefaults.current = urlLoanId;
    setCategoryId(loanDefaultCategory);
    setCategoryPicked(true);
  }, [loanDefaultCategory, urlLoanId, loanPayment.loanId, isContractLoanActive, categoryPicked]);

  const loanWalletCash = reservationQuery.data?.wallets.find(({ walletId }) => walletId === selectedWallet?.id);
  const sameDebitWallet = loanEntry?.walletId === selectedWallet?.id;
  const priorLoanCash = sameDebitWallet ? loanEntry?.reservationPayments?.reduce((total, funding) => total + funding.amount, 0) ?? 0 : 0;
  const loanFundingShortfall = isContractLoanActive && !isContractLoanOtherPayer && loanWalletCash
    ? Math.max(0, (activeMinor ?? 0) - loanWalletCash.availableMinor -
        (sameDebitWallet ? (loanEntry?.amount ?? 0) - priorLoanCash : 0) - loanPayment.reservedAmount)
    : 0;
  const otherWalletRowRef = useRef<HTMLButtonElement>(null);
  const focusOtherWalletRowRef = useRef(false);
  useEffect(() => {
    if (focusOtherWalletRowRef.current && !isLoanDisburseTransfer) {
      focusOtherWalletRowRef.current = false;
      otherWalletRowRef.current?.focus();
    }
  }, [isLoanDisburseTransfer]);
  const eventsQuery = useEvents({ enabled: supportsEventTags });
  const eventMatches = useMemo(
    () => (supportsEventTags ? eventsForDate(eventsQuery.data?.events ?? [], entryDate) : []),
    [supportsEventTags, eventsQuery.data?.events, entryDate],
  );
  const eventViewById = useMemo(
    () => new Map((eventsQuery.data?.events ?? []).map((ev) => [ev.id, ev])),
    [eventsQuery.data?.events],
  );
  const [eventOnById, setEventOnById] = useState<Record<string, boolean>>({});
  const eventMatchKey = eventMatches.map((m) => m.event.id).join(',');
  const prevEventMatchKeyRef = useRef<string>(eventMatchKey);
  useEffect(() => {
    if (prevEventMatchKeyRef.current !== eventMatchKey) {
      prevEventMatchKeyRef.current = eventMatchKey;
      const activeIds = new Set(eventMatchKey ? eventMatchKey.split(',') : []);
      setEventOnById((prev) => {
        const next: Record<string, boolean> = {};
        let changed = false;
        for (const [evId, val] of Object.entries(prev)) {
          if (activeIds.has(evId)) {
            next[evId] = val;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [eventMatchKey]);

  const resolveEventTagName = useCallback(
    (match: EventMatch): string | null => {
      const tagId = match.event.tagId;
      if (tagId) {
        const matchedTag = (tagsQuery.data?.tags ?? []).find((tg) => tg.id === tagId);
        if (matchedTag) return matchedTag.name;
      }
      const view = eventViewById.get(match.event.id);
      if (view?.tagName) return view.tagName;
      return tagId ? match.event.name : null;
    },
    [tagsQuery.data?.tags, eventViewById],
  );

  const existingHasEventTag = useCallback(
    (match: EventMatch): boolean => {
      if (!isEdit) return false;
      if (isDirectEdit) {
        return match.event.tagId !== null && tags.includes(match.event.tagId);
      }
      const tagName = resolveEventTagName(match);
      if (!tagName) return false;
      const needle = tagName.trim().toLowerCase();
      return tags.some((name) => name.trim().toLowerCase() === needle);
    },
    [isEdit, isDirectEdit, tags, resolveEventTagName],
  );

  const getEventRowState = useCallback(
    (match: EventMatch) =>
      eventRowTagState(match, {
        override: eventOnById[match.event.id],
        isEdit,
        hasExistingTag: existingHasEventTag(match),
      }),
    [eventOnById, isEdit, existingHasEventTag],
  );

  const isEventOn = useCallback(
    (match: EventMatch): boolean => getEventRowState(match).on,
    [getEventRowState],
  );

  const shouldRemoveEventTag = useCallback(
    (match: EventMatch): boolean => getEventRowState(match).shouldRemove,
    [getEventRowState],
  );

  const draftTagIds = useMemo(() => {
    const baseIds = (() => {
      if (tags.length === 0) return [];
      if (isDirectEdit) return tags;
      const allTags = tagsQuery.data?.tags ?? [];
      if (allTags.length === 0) return [];
      const idByName = new Map(allTags.map((tg) => [tg.name.toLowerCase(), tg.id]));
      return tags
        .map((name) => idByName.get(name.trim().toLowerCase()))
        .filter((tid): tid is string => Boolean(tid));
    })();
    return applyEventTagIds({
      baseTagIds: baseIds,
      matches: eventMatches,
      isOn: isEventOn,
      shouldRemove: shouldRemoveEventTag,
    });
  }, [tags, isDirectEdit, tagsQuery.data?.tags, eventMatches, isEventOn, shouldRemoveEventTag]);

  const budgetDraftAmount = useMemo(() => {
    const walletMinor = isForeignEntry ? fxWalletMinor : primaryMinor;
    if (walletMinor === null || walletMinor <= 0) return 0;
    if (activeGroup && !isLoanMode) {
      return groupMyShare ?? 0;
    }
    if (isActiveSplit && !isLoanMode && ledger?.ownerPid) {
      if (!quickSplit.result?.ok) return 0;
      return (
        quickSplit.result.shares.find((s) => s.participantId === ledger.ownerPid)?.amount ?? 0
      );
    }
    return walletMinor;
  }, [
    isForeignEntry,
    fxWalletMinor,
    primaryMinor,
    activeGroup,
    groupMyShare,
    isActiveSplit,
    isLoanMode,
    quickSplit.result,
    ledger?.ownerPid,
  ]);

  const budgetDraft = useMemo<BudgetDraft | null>(() => {
    if (
      isRuleEdit ||
      isActiveLoan ||
      isContractLoanOtherPayer ||
      entryType !== 'expense' ||
      isTransferMode ||
      isTradeMode ||
      excludeFromReports ||
      !selectedWallet ||
      budgetDraftAmount <= 0
    ) {
      return null;
    }
    const draftDate = dateTime.split('T')[0] || todayLocal();
    const replacesId = isEdit
      ? isDirectEdit
        ? (directExpense?.rootId ?? directExpense?.id ?? id)
        : id
      : undefined;
    return {
      amount: budgetDraftAmount,
      categoryId: effectiveCategoryId,
      tagIds: draftTagIds,
      date: draftDate,
      walletId: selectedWallet.id,
      currency: selectedWallet.currency,
      ...(replacesId ? { replacesId } : {}),
    };
  }, [
    isRuleEdit,
    isActiveLoan,
    entryType,
    isTransferMode,
    isTradeMode,
    excludeFromReports,
    selectedWallet,
    budgetDraftAmount,
    effectiveCategoryId,
    draftTagIds,
    dateTime,
    isEdit,
    isDirectEdit,
    directExpense?.rootId,
    directExpense?.id,
    id,
  ]);

  const budgetImpacts = useBudgetImpacts(budgetDraft);

  const multipliedBudgetDraft = useMemo<BudgetDraft | null>(() => {
    if (!budgetDraft || smallAmountConfirm?.target !== 'primary') return null;
    const multiplied = smallAmountConfirm.minor * 1000;
    const amount =
      isActiveSplit &&
      !isLoanMode &&
      ledger?.ownerPid &&
      primaryMinor !== null &&
      primaryMinor > 0
        ? Math.round((budgetDraft.amount * multiplied) / primaryMinor)
        : multiplied;
    return { ...budgetDraft, amount };
  }, [
    budgetDraft,
    smallAmountConfirm,
    isActiveSplit,
    isLoanMode,
    ledger?.ownerPid,
    primaryMinor,
  ]);

  const multipliedBudgetImpacts = useBudgetImpacts(multipliedBudgetDraft);

  useEffect(() => {
    if (
      isMousePointer ||
      foldAmountOpen ||
      !isDiffCurrencyTransfer ||
      (secondaryMinor !== null && secondaryMinor > 0) ||
      (isEdit && Boolean(entry?.transferId) && counterpartAppliedId !== entry?.id)
    ) {
      return;
    }
    fold.open('amount');
    setActiveTransferField('secondary');
    setKeypadOpen(true);
    setKeypadFocusToken((n) => n + 1);
  }, [
    isMousePointer,
    foldAmountOpen,
    isDiffCurrencyTransfer,
    secondaryMinor,
    isEdit,
    entry?.transferId,
    entry?.id,
    counterpartAppliedId,
    fold.open,
  ]);

  const amountLabelFor = (expr: string, cur: CurrencyCode, evaluated: number | null): string =>
    evaluated !== null
      ? formatMoney(evaluated, cur)
      : expr || t('personalEntry.amountNotEntered');

  const primaryAmountText = amountLabelFor(primaryExpr, primaryCurrency, primaryMinor);
  const secondaryAmountText = amountLabelFor(secondaryExpr, secondaryCurrency, secondaryMinor);
  const secondaryLabel = entryType === 'expense' ? t('personalEntry.amountReceived') : t('personalEntry.amountSent');
  const activeIsSecondary =
    isTransferMode && activeTransferField === 'secondary' && isDiffCurrencyTransfer;
  spokenAmountRef.current = activeIsSecondary
    ? `${secondaryLabel}: ${secondaryAmountText}`
    : t('personalEntry.amountLabel', { amount: primaryAmountText });

  useEffect(() => {
    if (smallAmountConfirm) {
      announce(
        `${t('personalEntry.smallAmountTitle')} ${t('personalEntry.smallAmountBody', {
          amount: formatMoney(smallAmountConfirm.minor, 'VND'),
        })}`,
      );
    }
  }, [smallAmountConfirm]);

  useEffect(() => {
    if (foreignConfirm) {
      announce(
        `${t('personalEntry.foreignTitle', { currency: foreignConfirm.currency })} ${t(
          'personalEntry.foreignBody',
          {
            amount: formatMoney(foreignConfirm.minor, foreignConfirm.currency),
            wallet: foreignConfirm.walletName,
          },
        )}`,
      );
    }
  }, [foreignConfirm]);

  useEffect(() => {
    if (validationError !== null) announce(errorText(validationError, t));
  }, [validationError]);

  const clearCategoryError = () => {
    setCategoryError(false);
    setCategoryRingActive(false);
    if (categoryRingTimerRef.current) {
      clearTimeout(categoryRingTimerRef.current);
      categoryRingTimerRef.current = null;
    }
  };

  const triggerCategoryError = () => {
    setCategoryError(true);
    setCategoryRingActive(true);
    setCategorySheetOpen(true);
    if (categoryRingTimerRef.current) clearTimeout(categoryRingTimerRef.current);
    categoryRingTimerRef.current = setTimeout(() => {
      setCategoryRingActive(false);
      categoryRingTimerRef.current = null;
    }, 1500);
  };

  const resetSplit = () => {
    setPickedGroupId(null);
    setGroupMembersInitKey(null);
    setGroupChosenIds(new Set());
    setPayerOverride(null);
    groupQuickSplitReset();
    quickSplit.setChosen(new Set());
  };

  const enterWalletForm = (wallet: WalletDetailView | undefined, tab: TabValue) => {
    if (!walletDecides) return;
    const staysLoanPayment = payingLoan && wallet?.kind === 'saving' && tab === 'expense';
    const formKind = staysLoanPayment ? 'standard' : startingFormKind(wallet?.kind, tab);
    if (staysLoanPayment) resetSplit();
    if (tab === 'transfer') {
      setIsTransferMode(true);
      setIsTradeMode(false);
      return;
    }
    setIsTransferMode(false);
    setIsTradeMode(formKind === 'trade');
    if (formKind === 'trade') {
      fx.reset();
    }
    if (formKind !== 'standard') {
      setCategoryId(null);
      setCategoryPicked(false);
      setCategoryFromNote(false);
      clearCategoryError();
      resetSplit();
      setServerOversellError(null);
      setValidationError(null);
    }
  };

  const handleInvestmentKindChange = (next: 'trade' | 'other') => {
    if (next === 'trade') {
      setIsTradeMode(true);
      setIsTransferMode(false);
      fx.reset();
      setActiveTransferField('primary');
      setCategoryId(null);
      setCategoryPicked(false);
      setCategoryFromNote(false);
      setServerOversellError(null);
      setValidationError(null);
      clearCategoryError();
      return;
    }
    setIsTradeMode(false);
    setIsTransferMode(false);
    setActiveTransferField('primary');
    const targetKey =
      entryType === 'expense' ? INVESTMENT_FEE_CATEGORY_KEY : DIVIDEND_CATEGORY_KEY;
    const preselected = (categoriesQuery.data?.categories ?? []).find(
      (c) => c.systemKey === targetKey && c.type === entryType && !c.hidden,
    );
    if (preselected) {
      setCategoryId(preselected.id);
      setCategoryPicked(true);
    } else {
      setCategoryId(null);
      setCategoryPicked(false);
    }
    setCategoryFromNote(false);
    setServerOversellError(null);
    setValidationError(null);
    clearCategoryError();
  };

  const handleTabChange = (next: TabValue) => {
    const currentTab: TabValue = isTransferMode
      ? 'transfer'
      : isEdit && !isDirectEdit
        ? entryType
        : activeTab;
    if (next === currentTab) return;
    if (isEdit && (isTransferMode || isTradeMode)) return;
    // Coming back to a saving wallet's first tab means a deposit again.
    if (isSavingLoanPayment) loanPayment.selectLoan(null);
    if (next === 'transfer') {
      setActiveTab('transfer');
      setEntryType('expense');
      setIsTransferMode(true);
      setIsTradeMode(false);
      if (isNewEntryForm && primaryExpr.trim().length === 0) {
        setPendingDraft(readEntryDraft('transfer'));
      }
      fx.reset();
      setActiveTransferField('primary');
      setCategoryId(null);
      setCategoryPicked(false);
      setCategoryFromNote(false);
      setServerOversellError(null);
      setValidationError(null);
      clearCategoryError();
      if (!excludeTouched) {
        setExcludeFromReports(true);
      }
    } else {
      setActiveTab(next);
      setEntryType(next);
      if (isNewEntryForm && primaryExpr.trim().length === 0) {
        setPendingDraft(readEntryDraft(next));
      }
      if (next === 'income') {
        setPickedGroupId(null);
        setGroupMembersInitKey(null);
        setGroupChosenIds(new Set());
      }
      if (transferFromLoanId) {
        setTransferFromLoanId(null);
      }
      if (borrowLoanId) {
        setBorrowLoanId(null);
      }
      setActiveTransferField('primary');
      setCategoryId(null);
      setCategoryPicked(false);
      setCategoryFromNote(false);
      setServerOversellError(null);
      setValidationError(null);
      clearCategoryError();
      if (walletDecides) {
        enterWalletForm(selectedWallet, next);
      } else {
        setIsTransferMode(false);
        setIsTradeMode(false);
      }
      if (!excludeTouched) {
        setExcludeFromReports(false);
      }
    }
    if (!isEdit) {
      const params = new URLSearchParams(searchParams);
      params.set('type', next);
      setSearchParams(params, { replace: true });
    }
  };

  const isWaitingForSecondary = () =>
    isTransferMode &&
    isDiffCurrencyTransfer &&
    activeTransferField === 'primary' &&
    (secondaryMinor === null || secondaryMinor <= 0);

  const foldOpenAmountIfValid = () => {
    if (
      !isMousePointer &&
      fold.isOpen('amount') &&
      activeMinor !== null &&
      activeMinor > 0 &&
      !isWaitingForSecondary()
    ) {
      fold.finish('amount');
      setKeypadOpen(false);
    }
  };

  const handleSelectCategory = (cid: string) => {
    if (isEdit && isTradeMode) return;
    setIsTransferMode(false);
    setIsTradeMode(false);
    setActiveTransferField('primary');
    setCategoryId(cid);
    setCategoryPicked(true);
    setCategoryFromNote(false);
    setServerOversellError(null);
    setValidationError(null);
    clearCategoryError();
    if (!excludeTouched) {
      setExcludeFromReports(false);
    }
    foldOpenAmountIfValid();
    setCategorySheetOpen(false);
  };

  const handlePickNoteSuggestion = (suggestion: NoteSuggestion) => {
    setNote(suggestion.note);
    if (
      !categoryPicked &&
      suggestion.categoryId &&
      pickerCategories.some((c) => c.id === suggestion.categoryId && c.type === entryType)
    ) {
      if (isEdit && isTradeMode) return;
      if (transferFromLoanId) {
        setTransferFromLoanId(null);
      }
      if (borrowLoanId) {
        setBorrowLoanId(null);
      }
      setIsTransferMode(false);
      setIsTradeMode(false);
      setActiveTransferField('primary');
      setCategoryId(suggestion.categoryId);
      setCategoryPicked(true);
      setCategoryFromNote(true);
      setServerOversellError(null);
      setValidationError(null);
      clearCategoryError();
      if (!excludeTouched) {
        setExcludeFromReports(false);
      }
    }
  };

  const handleSelectTrade = () => {
    setIsTradeMode(true);
    setIsTransferMode(false);
    fx.reset();
    setActiveTransferField('primary');
    setCategoryId(null);
    setCategoryPicked(false);
    setCategoryFromNote(false);
    setServerOversellError(null);
    setValidationError(null);
    clearCategoryError();
    foldOpenAmountIfValid();
    setCategorySheetOpen(false);
  };

  const handleFieldDone = (field: 'primary' | 'secondary') => {
    if (isTradeMode) {
      if (!assetId) {
        assetRowRef.current?.focus();
        assetRowRef.current?.scrollIntoView?.({ block: 'nearest' });
      } else if (!quantityText.trim()) {
        quantityInputRef.current?.focus();
        quantityInputRef.current?.scrollIntoView?.({ block: 'nearest' });
      } else {
        saveBarRef.current?.querySelector<HTMLButtonElement>('[data-testid="entry-save-btn"]')?.focus();
      }
      return;
    }
    if (!isTransferMode && !hasPickedCategory) {
      categoryRowRef.current?.focus();
      categoryRowRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (
      isTransferMode &&
      isDiffCurrencyTransfer &&
      field === 'primary' &&
      (secondaryMinor === null || secondaryMinor <= 0)
    ) {
      secondaryInputRef.current?.focus();
    } else {
      saveBarRef.current?.querySelector<HTMLButtonElement>('[data-testid="entry-save-btn"]')?.focus();
    }
  };

  const setPendingFocusAfterAmount = (waitingForSecondary: boolean) => {
    if (isDepositMode && !depositNeedsVnd) {
      pendingFocusTargetRef.current = 'reservation';
    } else if (isTradeMode) {
      if (!assetId) {
        pendingFocusTargetRef.current = 'asset';
      } else if (!quantityText.trim()) {
        pendingFocusTargetRef.current = 'quantity';
      } else {
        pendingFocusTargetRef.current = 'save';
      }
    } else if (!isTransferMode && !isContractLoanOtherPayer && !hasPickedCategory) {
      pendingFocusTargetRef.current = 'category';
    } else if (waitingForSecondary) {
      pendingFocusTargetRef.current = 'secondary';
    } else {
      pendingFocusTargetRef.current = 'save';
    }
  };

  const finishAmountOrClose = (minor: number | null, moveFocus: boolean) => {
    const waitingForSecondary = isWaitingForSecondary();
    const willFold = minor !== null && minor > 0 && !waitingForSecondary;
    if (moveFocus) {
      if (willFold || waitingForSecondary) {
        setPendingFocusAfterAmount(waitingForSecondary);
      } else {
        (activeIsSecondary ? secondaryButtonRef : primaryButtonRef).current?.focus();
      }
    }
    if (willFold) {
      fold.finish('amount');
    }
    setKeypadOpen(false);
  };

  const handleKeypadDone = (minor: number) => {
    const formatted = formatKeypadValue(minor, activeCurrency);
    if (formatted !== activeExpr) {
      setActiveExpr(formatted);
    }
    finishAmountOrClose(minor, true);
  };

  const handleKeypadEscape = () => {
    setKeypadOpen(false);
    (activeIsSecondary ? secondaryButtonRef : primaryButtonRef).current?.focus();
  };

  const isSaving =
    createEntry.isPending ||
    updateEntry.isPending ||
    quickShare.isSaving ||
    createRule.isPending ||
    updateRule.isPending ||
    confirmPlanned.isPending ||
    saveLoanExpense.isPending ||
    recordOtherLoanPayment.isPending ||
    recordLoanDisbursement.isPending ||
    createDeposit.isPending;

  const handleRetryQuickShareLink = async () => {
    if (isSaving || savingRef.current) return;
    savingRef.current = true;
    setValidationError(null);
    try {
      await quickShare.retryLink();
      const lastSaved = lastQuickShareMetaRef.current;
      if (lastSaved) {
        rememberLastWallet(lastSaved.walletId);
        showUndo({
          message: lastSaved.savedMessage,
          actionLabel: t('common.close'),
          onAction: () => {},
        });
      }
      goBack();
    } catch (err) {
      setValidationError(err);
    } finally {
      savingRef.current = false;
    }
  };

  /** After a successful save: go back, or with "Lưu & thêm", go back and open a fresh form of the same type. */
  const finishSave = () => {
    if (!addAnotherRef.current) {
      goBack();
      return;
    }
    addAnotherRef.current = false;
    // Opened on a chosen day and still on it: the next form starts on that day too.
    const keepDay = urlDate !== null && dateTime.startsWith(urlDate) ? `&date=${urlDate}` : '';
    const next = `/entries/new?type=${entryType}${keepDay}`;
    if (navDepth > 0) {
      // Going back is a history pop that lands later; push the fresh form only once it has.
      window.addEventListener('popstate', () => setTimeout(() => navigate(next), 0), { once: true });
      goBack();
    } else {
      // Opened directly: back replaces this page with its parent; let that render before opening the fresh form.
      goBack();
      setTimeout(() => navigate(next), 50);
    }
  };

  const depositRateBps = parseRateBps(depositRateText);
  const depositError =
    depositErrorFor &&
    depositErrorFor.minor === activeMinor &&
    depositErrorFor.walletId === selectedWallet?.id &&
    depositErrorFor.cashWalletId === depositCashWalletId
      ? depositErrorFor.text
      : null;
  // A deposit that has already ended comes straight back, so today's balance doesn't limit it (own cash only).
  const depositEnded = depositAlreadyEnded(depositEndDate);
  const depositAmount = activeMinor ?? 0;
  const purposeRows = reservationQuery.data?.reservations ?? [];
  const availableDepositCash = reservationQuery.data?.wallets.find(({ walletId }) => walletId === selectedWallet?.id)?.availableMinor ??
    selectedWallet?.balance ?? 0;
  const eligibleDepositLots = cashLots(reservationQuery.data?.lots, selectedWallet?.id, depositStartDate);
  const reservedDepositLots = depositPurpose === null ? [] : eligibleDepositLots.filter(
    ({ location }) => location.purposeId === depositPurpose,
  );
  const selectedDepositLots = depositPurpose && depositFunding?.walletId === selectedWallet?.id && depositFunding?.purposeId === depositPurpose
    ? depositFunding.lots : undefined;
  const depositSelection = selectedDepositLots ?? selectCashLots(reservedDepositLots, depositAmount);
  const depositReservedUsed = selectionTotal(depositSelection);
  const depositEarningsUsed = selectedEarnings(reservedDepositLots, depositSelection);
  const depositUnreservedUsed = Math.max(0, depositAmount - depositReservedUsed);
  const depositReleasedUsed = selectionTotal(selectCashLots(
    eligibleDepositLots.filter(({ location }) => location.purposeId === null), depositUnreservedUsed,
  ));
  const depositSelectionInvalid = !validSelection(reservedDepositLots, depositSelection, depositAmount);
  const effectiveDepositSelectionInvalid = !depositHasEverydayPayer && depositSelectionInvalid;
  const effectiveReviewDepositFunding = !depositHasEverydayPayer && reviewDepositFunding;
  const depositExceeds =
    isDepositMode &&
    activeMinor !== null &&
    selectedWallet !== undefined &&
    (depositHasEverydayPayer
      ? depositAmount > depositPayerAvailable
      : !depositEnded && depositUnreservedUsed > availableDepositCash);
  const depositCashBlockedText =
    depositExceeds && depositHasEverydayPayer && depositPayerWallet
      ? t('deposit.payerOnlyHave', {
          wallet: depositPayerWallet.name,
          balance: formatMoney(depositPayerAvailable, 'VND'),
        })
      : null;
  const depositInput: CreateDepositInput | null =
    selectedWallet && depositRateBps !== null && depositEndDate && depositAmount > 0
      ? {
          walletId: selectedWallet.id,
          ...(depositHasEverydayPayer ? { cashWalletId: depositCashWalletId } : {}),
          amount: depositAmount,
          rateBps: depositRateBps,
          startDate: depositStartDate,
          endDate: depositEndDate,
          ...(depositPurpose ? { reservationId: depositPurpose } : {}),
          ...(!depositHasEverydayPayer && (selectedDepositLots || depositSelection.length)
            ? { fundingLots: depositSelection }
            : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }
      : null;
  const renewalCandidate: CreateDepositInput | null =
    !depositHasEverydayPayer && depositInput && depositPurpose
      ? {
          ...depositInput,
          renewalFunding: selectedDepositLots ? 'selected' : 'automatic',
        }
      : null;
  const replayDeposit = renewalCandidate !== null && createDeposit.hasPendingCommand(renewalCandidate);
  const depositCommand =
    !depositHasEverydayPayer && (replayDeposit || selectedDepositLots || depositSelection.length)
      ? renewalCandidate ?? depositInput
      : depositInput;
  const depositDisabledReason = !isDepositMode || depositNeedsVnd || replayDeposit
    ? null
    : depositRateBps === null
      ? t('deposit.needRate')
      : depositEndDate === null
        ? t('deposit.needEndDate')
        : depositEndDate <= depositStartDate
          ? t('deposit.endAfterStart')
          : effectiveDepositSelectionInvalid
            ? t('reservation.fundingLimit')
          : depositExceeds && !depositHasEverydayPayer && selectedWallet
            ? t('deposit.onlyHave', { balance: formatMoney(availableDepositCash + depositReservedUsed, 'VND') })
            : null;
  const depositInvalid = !depositCommand || depositNeedsVnd ||
    (!replayDeposit && (depositExceeds || effectiveDepositSelectionInvalid || effectiveReviewDepositFunding || depositCommand.endDate <= depositStartDate));


  const saveDeposit = async (doneMinor: number) => {
    if (depositInvalid || !depositCommand || doneMinor !== depositCommand.amount) return;
    setDepositErrorFor(null);
    savingRef.current = true;
    try {
      const created = await createDeposit.mutateAsync(depositCommand);
      // No writeLastWallet: the next "+" should open on the everyday wallet, not the saving one.
      const createdId = created?.deposit?.id;
      showBudgetSaved({
        impact: null,
        fallbackMessage: depositAlreadyEnded(depositCommand.endDate)
          ? t('deposit.savedEndedSnack', {
              interest: formatMoney(
                depositInterest(doneMinor, depositCommand.rateBps, depositStartDate, depositCommand.endDate),
                'VND',
              ),
            })
          : t('deposit.savedSnack', {
              amount: formatMoney(doneMinor, 'VND'),
              date: formatDayMonthYear(depositCommand.endDate),
            }),
        t,
        navigate,
        undo: () => {
          if (!createdId) return;
          deleteDeposit.mutateAsync(createdId).catch(() => {
            showUndo({ message: t('deposit.undoFailed') });
          });
        },
      });
      goBack();
    } catch (err) {
      // The deposit may have been saved: refreshed balances must not move the payer and make a retry a new deposit.
      if (!(err instanceof ApiClientError) || !err.status || err.status >= 500) {
        depositCashWallet.pick(depositCashWallet.value);
      }
      if (err instanceof ApiClientError && err.status === 409) {
        if (!depositHasEverydayPayer) {
          setDepositFunding(null);
          setReviewDepositFunding(true);
        }
        setValidationError(err);
      } else if (validationReason(err) === 'depositExceedsBalance') {
        setDepositErrorFor({
          text:
            depositHasEverydayPayer && depositPayerWallet
              ? t('deposit.payerOnlyHave', {
                  wallet: depositPayerWallet.name,
                  balance: formatMoney(depositPayerAvailable, 'VND'),
                })
              : t('deposit.onlyHave', {
                  balance: formatMoney(availableDepositCash + depositReservedUsed, 'VND'),
                }),
          minor: doneMinor,
          walletId: depositCommand.walletId,
          cashWalletId: depositCashWalletId,
        });
      } else {
        setValidationError(err);
      }
    } finally {
      savingRef.current = false;
    }
  };

  const handleSave = async (
    doneMinor: number,
    confirmedOverride?: { target: 'primary' | 'secondary'; minor: number },
    confirmedFunding?: ReservationFunding[],
  ) => {
    if (isSaving || savingRef.current || hasArchivedWallet) return;
    if (loanSaveBlocked) return;
    setValidationError(null);
    if (isDepositMode) {
      await saveDeposit(doneMinor);
      return;
    }

    const [rawDate, rawTime] = dateTime.split('T');
    const date = rawDate || todayLocal();
    const time = rawTime ? rawTime.slice(0, 5) : null;
    const withSavedDay = (message: string): string =>
      !isTodayLocal(date, todayLocal())
        ? t('entry.savedOnDay', { message, day: formatHeldDayLabel(date, t) })
        : message;

    let input: (EntryInput & EntryReservationInput) | null = null;
    let ruleDraft: RecurringDraft | null = null;
    let lastUsedWalletId: string | null;
    let savedMessage: string;

    const isMultipliedPrimary =
      confirmedOverride?.target === 'primary' &&
      smallAmountConfirm?.target === 'primary' &&
      confirmedOverride.minor === smallAmountConfirm.minor * 1000;
    const savedBudgetImpact =
      !isActiveLoan && !isTransferMode && !isTradeMode && entryType === 'expense' && !excludeFromReports
        ? ((isMultipliedPrimary ? multipliedBudgetImpacts : budgetImpacts)[0] ?? null)
        : null;
    const savedBudgetCurrency = selectedWallet?.currency ?? 'VND';

    const effectivePrimaryMinor =
      confirmedOverride?.target === 'primary' ? confirmedOverride.minor : primaryMinor;
    const effectiveSecondaryMinor =
      confirmedOverride?.target === 'secondary' ? confirmedOverride.minor : secondaryMinor;

    const resolvedShareTagIds = supportsEventTags
      ? applyEventTagIds({
          baseTagIds: tags,
          matches: eventMatches,
          isOn: isEventOn,
          shouldRemove: shouldRemoveEventTag,
        })
      : tags;

    if (activeDisbursementLoan) {
      const amountToSave =
        confirmedOverride?.target === 'primary' ? confirmedOverride.minor : doneMinor;
      const revision = disbursementLoanHistory.data?.revision;
      if (amountToSave <= 0 || !selectedWallet || revision === undefined) return;
      if (
        !confirmedOverride &&
        selectedWallet.currency === 'VND' &&
        amountToSave >= 1 &&
        amountToSave <= 999
      ) {
        setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
        return;
      }

      savingRef.current = true;
      try {
        const created = await recordLoanDisbursement.mutateAsync({
          revision,
          date,
          amount: amountToSave,
          walletId: selectedWallet.id,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        const createdDisbursementId = created?.disbursement?.id;
        const undoRevision = created?.history?.revision;
        if (isNewEntryForm) clearEntryDraft(currentDraftTab);
        rememberLastWallet(selectedWallet.id);
        showUndo({
          message: withSavedDay(t('loans.disbursementSaved')),
          ...(createdDisbursementId && undoRevision !== undefined
            ? {
                actionLabel: t('common.undo'),
                onAction: () => {
                  reverseLoanDisbursement.mutate({
                    kind: 'disbursements',
                    actionId: createdDisbursementId,
                    revision: undoRevision,
                  });
                },
              }
            : {}),
        });
        if (isLoanDisburseTransfer) {
          goBack();
        } else {
          finishSave();
        }
      } catch (err) {
        setValidationError(err);
      } finally {
        savingRef.current = false;
      }
      return;
    }

    if (isContractLoanOtherPayer && loanPayment.allocation) {
      const { dueId, principal, extraPrincipal, interest, fee, revision, baselinePrincipal } = loanPayment.allocation;
      savingRef.current = true;
      try {
        const saved = await recordOtherLoanPayment.mutateAsync({
          date, revision, source: 'other', obligationId: dueId ?? null, principal, extraPrincipal, interest, fee,
          ...(baselinePrincipal !== undefined ? { baselinePrincipal } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        showUndo({
          message: withSavedDay(t('loans.entrySavedSnack')),
          actionLabel: t('common.undo'),
          onAction: () => reverseOtherLoanPayment.mutate({
            kind: 'payments', actionId: saved.payment.id, revision: saved.history.revision,
            ...(loanPayment.undoBaselinePrincipal !== undefined ? { baselinePrincipal: loanPayment.undoBaselinePrincipal } : {}),
          }),
        });
        clearDraftTimer();
        clearEntryDraft(currentDraftTab);
        finishSave();
      } catch (err) {
        setValidationError(err);
      } finally {
        savingRef.current = false;
      }
      return;
    }

    if (isTransferMode) {
      if (!fromWallet || !toWallet || fromWallet.id === toWallet.id) {
        setValidationError(ownError(t('personalEntry.differentWalletsError')));
        return;
      }

      let sent: number;
      let received: number | undefined;

      if (entryType === 'expense') {
        const s =
          confirmedOverride?.target === 'primary'
            ? confirmedOverride.minor
            : activeTransferField === 'primary'
              ? doneMinor
              : effectivePrimaryMinor;
        if (s === null || s <= 0) {
          setActiveTransferField('primary');
          return;
        }
        sent = s;
        if (isDiffCurrencyTransfer) {
          const r =
            confirmedOverride?.target === 'secondary'
              ? confirmedOverride.minor
              : activeTransferField === 'secondary'
                ? doneMinor
                : effectiveSecondaryMinor;
          if (r === null || r <= 0) {
            setActiveTransferField('secondary');
            setValidationError(ownError(t('personalEntry.amountReceivedError')));
            return;
          }
          received = r;
        }
      } else {
        const r =
          confirmedOverride?.target === 'primary'
            ? confirmedOverride.minor
            : activeTransferField === 'primary'
              ? doneMinor
              : effectivePrimaryMinor;
        if (r === null || r <= 0) {
          setActiveTransferField('primary');
          return;
        }
        if (isDiffCurrencyTransfer) {
          const s =
            confirmedOverride?.target === 'secondary'
              ? confirmedOverride.minor
              : activeTransferField === 'secondary'
                ? doneMinor
                : effectiveSecondaryMinor;
          if (s === null || s <= 0) {
            setActiveTransferField('secondary');
            setValidationError(ownError(t('personalEntry.amountReceivedError')));
            return;
          }
          sent = s;
          received = r;
        } else {
          sent = r;
        }
      }

      if (!confirmedOverride) {
        if (fromWallet.currency === 'VND' && sent >= 1 && sent <= 999) {
          const target = entryType === 'expense' || !isDiffCurrencyTransfer ? 'primary' : 'secondary';
          setSmallAmountConfirm({ minor: sent, target });
          return;
        }
        if (
          isDiffCurrencyTransfer &&
          toWallet.currency === 'VND' &&
          received !== undefined &&
          received >= 1 &&
          received <= 999
        ) {
          const target = entryType === 'expense' ? 'secondary' : 'primary';
          setSmallAmountConfirm({ minor: received, target });
          return;
        }
      }

      if (isRecurringSave) {
        ruleDraft = {
          type: 'transfer',
          walletId: fromWallet.id,
          toWalletId: toWallet.id,
          amount: sent,
          ...(received !== undefined ? { amountReceived: received } : {}),
          tags,
          note: note.trim() ? note.trim() : null,
          excludeFromReports,
        };
      } else {
        input = {
          type: 'transfer',
          fromWalletId: fromWallet.id,
          toWalletId: toWallet.id,
          amountSent: sent,
          ...(received !== undefined ? { amountReceived: received } : {}),
          date,
          time,
          note: note.trim() ? note.trim() : null,
          tags,
          excludeFromReports,
        };
      }
      lastUsedWalletId = null; // transfers never change the remembered wallet
      savedMessage = t('personalEntry.savedTransfer', {
        amount: formatMoney(sent, fromWallet.currency),
        wallet: toWallet.name,
      });
    } else if (isTradeMode) {
      const isBuyRule = isBuyMode && isRecurringSave;
      if (!selectedWallet || !selectedAsset || (!isBuyRule && (parsedQuantity === null || isClientOversell))) return;
      if (tradeCashBlocked) return;
      const amountToSave =
        confirmedOverride?.target === 'primary' ? confirmedOverride.minor : doneMinor;
      if (!confirmedOverride && selectedWallet.currency === 'VND' && amountToSave >= 1 && amountToSave <= 999) {
        setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
        return;
      }
      if (
        !isEdit &&
        !isPlannedConfirm &&
        !confirmedOverride &&
        selectedWallet.currency !== 'VND' &&
        !foreignConfirmedRef.current
      ) {
        setForeignConfirm({
          minor: amountToSave,
          currency: selectedWallet.currency,
          walletName: selectedWallet.name,
        });
        return;
      }

      if (isBuyRule) {
        ruleDraft = {
          type: 'buy',
          walletId: selectedWallet.id,
          assetId: selectedAsset.id,
          amount: amountToSave,
          tags,
          note: note.trim() ? note.trim() : null,
        };
        lastUsedWalletId = selectedWallet.id;
        savedMessage = t('recurring.toastRuleCreated');
      } else {
        const sendCashWalletId =
          !isPlannedConfirm && !isCaptureConfirm && (!isEdit || tradeCashWallet.picked);
        const tradePayload = {
          type: entryType === 'expense' ? ('buy' as const) : ('sell' as const),
          walletId: selectedWallet.id,
          assetId: selectedAsset.id,
          quantity: parsedQuantity!,
          amount: amountToSave,
          ...(sendCashWalletId ? { cashWalletId: tradeCashWallet.value } : {}),
          date,
          time,
          note: note.trim() ? note.trim() : null,
          tags,
        };
        let requestId: string | undefined;
        if (!isPlannedConfirm && !isCaptureConfirm && !isEdit) {
          const tradeKey = JSON.stringify(tradePayload);
          if (tradeRequestRef.current && tradeRequestRef.current.key === tradeKey) {
            requestId = tradeRequestRef.current.requestId;
          } else {
            requestId =
              typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
            tradeRequestRef.current = { key: tradeKey, requestId };
          }
        }
        input = requestId ? { ...tradePayload, requestId } : tradePayload;
        lastUsedWalletId = selectedWallet.id;
        savedMessage = t(
          entryType === 'expense' ? 'personalEntry.savedBuy' : 'personalEntry.savedSell',
          {
            qty: formatQuantity(parsedQuantity!, selectedAsset.decimals),
            asset: selectedAsset.name,
          },
        );
      }
    } else {
      if (!selectedWallet) return;
      if (!effectiveCategoryId && !isActiveLoan) {
        triggerCategoryError();
        return;
      }
      const rawPrimaryMinor =
        confirmedOverride?.target === 'primary' ? confirmedOverride.minor : doneMinor;
      let amountToSave = rawPrimaryMinor;
      let fxInput: ReturnType<typeof fx.toInput> = null;
      if (isForeignEntry) {
        if (fx.rate === null) {
          setValidationError(ownError(t('fx.needRate', { code: fx.currency ?? walletCurrency })));
          fx.openSheet('rate');
          return;
        }
        const converted = fx.convert(rawPrimaryMinor, selectedWallet.currency);
        if (converted === null) {
          setValidationError(
            ownError(
              selectedWallet.currency === 'VND'
                ? t('fx.form.overLimit')
                : t('fx.overLimitPair', { code: selectedWallet.currency }),
            ),
          );
          return;
        }
        amountToSave = converted;
        fxInput = fx.toInput(rawPrimaryMinor);
      }
      if (!isContractLoanActive && !loanPayment.original && !confirmedOverride && !isForeignEntry && selectedWallet.currency === 'VND' && amountToSave >= 1 && amountToSave <= 999) {
        setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
        return;
      }
      if (
        !isEdit &&
        !isPlannedConfirm &&
        !confirmedOverride &&
        !isForeignEntry &&
        selectedWallet.currency !== 'VND' &&
        !foreignConfirmedRef.current
      ) {
        setForeignConfirm({
          minor: amountToSave,
          currency: selectedWallet.currency,
          walletName: selectedWallet.name,
        });
        return;
      }

      const savedCat = categoriesQuery.data?.categories.find((c) => c.id === effectiveCategoryId);
      const categoryName = savedCat ? categoryLabel(savedCat, t) : '';
      savedMessage = t(
        entryType === 'expense' ? 'personalEntry.savedExpense' : 'personalEntry.savedIncome',
        {
          amount: formatMoney(amountToSave, selectedWallet.currency),
          category: categoryName,
        },
      );

      if (activeGroup) {
        if (!pickedGroupView || !myGroupParticipantId) return;
        const chosenOtherIds = groupOtherMembers
          .filter((m) => groupChosenIds.has(m.id))
          .map((m) => m.id);
        if (chosenOtherIds.length === 0) return;
        const trimmedNote = note.trim();
        if (!trimmedNote) return;

        let linkCategoryId: string | null = effectiveCategoryId;
        if (isLoanMode) {
          let resolvedLoanCategory = lendCategory;
          if (!resolvedLoanCategory) {
            await groupSettingsQuery.refetch();
            const fresh = await categoriesQuery.refetch();
            resolvedLoanCategory =
              fresh.data?.categories.find(
                (c) =>
                  c.type === 'expense' &&
                  !c.hidden &&
                  (c.systemKey === 'lend' || c.id.endsWith(':lend')),
              ) ?? null;
          }
          linkCategoryId = resolvedLoanCategory?.id ?? null;
        }

        const entries = entriesForSave(groupQuickSplit);
        const description = trimmedNote.slice(0, 80);
        const includeMe = iAmPartOfThis && Boolean(myGroupParticipantId);
        const totalOthers = groupOtherMembers.length;
        const groupN = chosenOtherIds.length + (includeMe ? 1 : 0);
        const groupTotal = totalOthers + (includeMe ? 1 : 0);
        const groupAllTicked = totalOthers > 0 && chosenOtherIds.length === totalOthers;
        const groupPrimary = groupAllTicked
          ? t('entry.groupSummaryEveryone', { group: activeGroup.name, n: groupN })
          : t('entry.groupSummaryCount', { group: activeGroup.name, n: groupN, total: groupTotal });
        const defaultSavedMessage = t('personalEntry.savedWithOutcome', { outcome: groupPrimary });
        lastQuickShareMetaRef.current = {
          walletId: selectedWallet.id,
          savedMessage: defaultSavedMessage,
        };
        savingRef.current = true;
        try {
          const saved = await quickShare.save({
            tripId: activeGroup.id,
            expense: {
              description,
              amount: amountToSave,
              spentOn: date,
              payerId: groupQuickSplit.payerId || myGroupParticipantId,
              mode: groupQuickSplit.mode,
              entries,
            },
            link: {
              intent: isLoanMode ? 'loan' : 'shared',
              categoryId: linkCategoryId,
              walletId: selectedWallet.id,
              tagIds: resolvedShareTagIds,
              excludeFromReports,
            },
          });
          const isPendingApproval =
            saved.status === 'pending' ||
            (saved.status === undefined && pickedGroupView.me.kind !== 'member');
          const finalSavedMessage = withSavedDay(
            isPendingApproval
              ? t('entry.groupSavedPending', { group: activeGroup.name })
              : defaultSavedMessage,
          );
          lastQuickShareMetaRef.current = {
            walletId: selectedWallet.id,
            savedMessage: finalSavedMessage,
          };
          rememberLastWallet(selectedWallet.id);
          clearDraftTimer();
          if (isNewEntryForm) clearEntryDraft(currentDraftTab);
          if (isPendingApproval) {
            showUndo({
              message: finalSavedMessage,
              actionLabel: t('common.close'),
              onAction: () => {},
            });
          } else {
            showBudgetSaved({
              impact: savedBudgetImpact,
              currency: selectedWallet.currency,
              fallbackMessage: finalSavedMessage,
              t,
              navigate,
            });
          }
          finishSave();
        } catch (err) {
          setValidationError(err);
        } finally {
          savingRef.current = false;
        }
        return;
      }

      if (canShare && quickSplit.chosen.size > 0 && ledger) {
        if (quickSplit.result && !quickSplit.result.ok) return;
        const trimmedNote = note.trim();
        if (!trimmedNote) return;

        let linkCategoryId: string | null = effectiveCategoryId;
        let shareCategoryKey: string | null = null;
        if (isLoanMode) {
          let resolvedLoanCategory = entryType === 'income' ? borrowCategory : lendCategory;
          if (!resolvedLoanCategory) {
            // Saved before the starters reached this page: make sure they exist, then read the list again.
            await groupSettingsQuery.refetch();
            const fresh = await categoriesQuery.refetch();
            const key = entryType === 'income' ? 'borrow' : 'lend';
            const suffix = `:${key}`;
            const catType = entryType === 'income' ? 'income' : 'expense';
            resolvedLoanCategory =
              fresh.data?.categories.find(
                (c) =>
                  c.type === catType &&
                  !c.hidden &&
                  (c.systemKey === key || c.id.endsWith(suffix)),
              ) ?? null;
          }
          linkCategoryId = resolvedLoanCategory?.id ?? null;
          shareCategoryKey = null;
        } else {
          // A fixed expense danh mục becomes the group's too (#140); a custom one stays personal.
          const pickedSystemKey =
            categoriesQuery.data?.categories.find((c) => c.id === effectiveCategoryId)?.systemKey ?? null;
          shareCategoryKey =
            pickedSystemKey && isFixedExpenseKey(pickedSystemKey) ? pickedSystemKey : null;
        }

        const description = trimmedNote.slice(0, 80);
        const saveEntries = entriesForSave(quickSplit);
        const savedOutcomeSplit =
          amountToSave !== primaryMinor && ledger.ownerPid
            ? (() => {
                const recomputed = computeShares(amountToSave, quickSplit.mode, saveEntries);
                return recomputed.ok
                  ? {
                      ...quickSplit,
                      outcome: owedLines(recomputed.shares, quickSplit.payerId, ledger.ownerPid),
                    }
                  : quickSplit;
              })()
            : quickSplit;
        const outcomeSentence = formatOutcomeSentence(
          savedOutcomeSplit,
          quickSplitKind,
          quickSplitNames,
          t,
        );
        const finalSavedMessage = outcomeSentence
          ? t('personalEntry.savedWithOutcome', { outcome: outcomeSentence })
          : isLoanMode || isEdit
            ? t('personalEntry.saved')
            : savedMessage;
        lastQuickShareMetaRef.current = { walletId: selectedWallet.id, savedMessage: finalSavedMessage };
        savingRef.current = true;
        try {
          await quickShare.save({
            tripId: ledger.tripId,
            ...(isDirectEdit && directExpense
              ? {
                  expenseId: directExpense.id,
                  rootId: directExpense.rootId ?? directExpense.id,
                }
              : {}),
            expense: {
              description,
              categoryKey: shareCategoryKey,
              amount: amountToSave,
              spentOn: date,
              payerId: quickSplit.payerId,
              mode: quickSplit.mode,
              entries: entriesForSave(quickSplit),
            },
            link: {
              intent: isLoanMode ? 'loan' : 'shared',
              categoryId: linkCategoryId,
              walletId: selectedWallet.id,
              tagIds: resolvedShareTagIds,
              excludeFromReports,
            },
          });
          if (isEdit && !isDirectEdit && id) {
            await deleteEntry.mutateAsync(id);
          }
          rememberLastWallet(selectedWallet.id);
          clearDraftTimer();
          if (isNewEntryForm) clearEntryDraft(currentDraftTab);
          showBudgetSaved({
            impact: savedBudgetImpact,
            currency: selectedWallet.currency,
            fallbackMessage: finalSavedMessage,
            t,
            navigate,
          });
          finishSave();
        } catch (err) {
          setValidationError(err);
        } finally {
          savingRef.current = false;
        }
        return;
      }

      if (!effectiveCategoryId) {
        triggerCategoryError();
        return;
      }

      const tagNameById = new Map((tagsQuery.data?.tags ?? []).map((tg) => [tg.id, tg.name]));
      const baseEntryTags = isDirectEdit
        ? tags.map((tid) => tagNameById.get(tid)).filter((n): n is string => Boolean(n))
        : tags;
      const resolvedEntryTags = supportsEventTags
        ? applyEventTagNames({
            baseTagNames: baseEntryTags,
            matches: eventMatches,
            resolveTagName: resolveEventTagName,
            isOn: isEventOn,
            shouldRemove: shouldRemoveEventTag,
          })
        : baseEntryTags;

      if (isRecurringSave) {
        ruleDraft = {
          type: entryType,
          walletId: selectedWallet.id,
          amount: amountToSave,
          categoryId: effectiveCategoryId,
          tags: resolvedEntryTags,
          note: note.trim() ? note.trim() : null,
          excludeFromReports,
        };
      } else {
        input = {
          type: entryType,
          walletId: selectedWallet.id,
          amount: amountToSave,
          ...(fxInput ? { fx: fxInput } : {}),
          categoryId: effectiveCategoryId,
          date,
          time,
          note: note.trim() ? note.trim() : null,
          tags: resolvedEntryTags,
          excludeFromReports,
        };
      }
      lastUsedWalletId = selectedWallet.id;
    }

    const hasLoanCommand = input?.type === 'expense' && (isContractLoanActive || Boolean(loanPayment.original));
    let reservationAttemptKey: string | undefined;
    if (input && !hasLoanCommand && (input.type === 'expense' || input.type === 'transfer')) {
      const transfer = input.type === 'transfer';
      const debitWallet = input.type === 'transfer' ? fromWallet : selectedWallet;
      const debitAmount = input.type === 'transfer' ? input.amountSent : input.amount;
      const existingDebit = entry?.type === 'transfer_in' ? counterpartEntry : entry;
      const original = existingDebit as (EntryView & EntryReservationInput) | null;
      const originalFunding = input.type === 'transfer' ? original?.reservationTransfers : original?.reservationReleases;
      const walletTotals = reservationQuery.data?.wallets.find(({ walletId }) => walletId === debitWallet?.id);
      const restoringDebit = original?.walletId === debitWallet?.id && (original?.type === 'expense' || original?.type === 'transfer_out')
        ? original.amount : 0;
      const entryKey = JSON.stringify([id, plannedId, input]);
      reservationAttemptKey = entryKey;
      const needsFundingReview = reservationConflictKey.current === entryKey;
      const pending = pendingReservationSave.current?.entryKey === entryKey ? pendingReservationSave.current : null;
      const funding = confirmedFunding ?? pending?.funding;
      if (funding !== undefined) {
        const requestId = pending?.requestId ?? (crypto.randomUUID?.() ??
          Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''));
        pendingReservationSave.current = { entryKey, funding, requestId };
        input.requestId = requestId;
        if (input.type === 'transfer') input.reservationTransfers = funding;
        else input.reservationReleases = funding;
      } else if (
        debitWallet?.currency === 'VND' && walletTotals &&
        (needsFundingReview || (walletTotals.reservedMinor > 0 && !originalFunding?.length)) &&
        !isDirectEdit && !isActiveLoan
      ) {
        const required = Math.max(0, debitAmount - walletTotals.availableMinor - restoringDebit);
        const lots = cashLots(reservationQuery.data?.lots, debitWallet.id, date)
          .filter(({ location }) => purposeRows.some(({ id, archivedAt }) => id === location.purposeId && !archivedAt));
        const eligible = lots.reduce((sum, lot) => sum + lot.amount, 0);
        const transferSupported = !transfer || toWallet?.currency === 'VND';
        if (required > Math.min(eligible, debitAmount) || (!transferSupported && required > 0)) {
          setValidationError(ownError(t(transferSupported ? 'reservation.fundingUnavailable' : 'reservation.transferUnsupported')));
          return;
        }
        if (transferSupported && (needsFundingReview || required > 0 || (transfer && carryReservation && eligible > 0))) {
          setReservationReview({
            kind: transfer ? 'transfer' : 'release',
            amount: debitAmount,
            required,
            lots,
            purposes: purposeRows,
            ...(transfer && { preferredPurpose: searchParams.get('reservation') }),
            onConfirm: (funding) => {
              setReservationReview(null);
              void handleSave(doneMinor, confirmedOverride, funding);
            },
          });
          return;
        }
      }
    }

    savingRef.current = true;
    try {
      if (isRecurringSave && ruleDraft && repeatValue) {
        const schedule: RecurringSchedule = isRuleEdit
          ? repeatValue.schedule
          : { ...repeatValue.schedule, startDate: date };
        const askMe = isBuyMode ? true : repeatValue.askMe;
        if (isRuleEdit && editingRule) {
          await updateRule.mutateAsync({
            id: editingRule.id,
            input: { draft: ruleDraft, schedule, askMe },
          });
          showUndo({
            message: t('recurring.toastRuleUpdated'),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
          navigate(`/recurring/${encodeURIComponent(editingRule.id)}`, { replace: true });
        } else {
          const created = await createRule.mutateAsync({
            draft: ruleDraft,
            schedule,
            askMe,
          });
          rememberLastWallet(lastUsedWalletId);
          clearDraftTimer();
          if (isNewEntryForm) clearEntryDraft(currentDraftTab);
          showUndo({
            message: t('recurring.toastRuleCreated'),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
          navigate(`/recurring/${encodeURIComponent(created.rule.id)}`, { replace: true });
        }
        return;
      }
      if (!input) return;
      if (hasLoanCommand && input.type === 'expense') {
        const saved = await saveLoanExpense.mutateAsync({
          id: isEdit ? id : undefined,
          input: {
            ...input,
            type: 'expense',
            loanAllocation: loanPayment.allocation,
            ...(!loanPayment.loanId && loanPayment.unlinkReleases ? { reservationReleases: loanPayment.unlinkReleases } : {}),
            ...(loanPayment.previousLoanRevision !== undefined ? { previousLoanRevision: loanPayment.previousLoanRevision } : {}),
            ...(loanPayment.previousBaselinePrincipal != null ? { previousBaselinePrincipal: loanPayment.previousBaselinePrincipal } : {}),
          },
        });
        rememberLastWallet(lastUsedWalletId);
        clearDraftTimer();
        if (isNewEntryForm) clearEntryDraft(currentDraftTab);
        const recorded = saved.entries[0];
        const savedAllocation = recorded?.loanAllocation;
        const originalExpense = isEdit && loanEntry?.type === 'expense' ? loanEntry : null;
        const originalCategoryId = originalExpense?.categoryId;
        const undo = originalExpense && originalCategoryId ? async () => {
          const original = originalExpense.loanAllocation;
          const sameLoan = original && original.loanId === savedAllocation?.loanId;
          const revision = sameLoan ? savedAllocation.revision
            : loanPayment.previousLoanRevision === undefined ? undefined : loanPayment.previousLoanRevision + 1;
          const baselinePrincipal = sameLoan ? loanPayment.undoBaselinePrincipal : loanPayment.undoPreviousBaselinePrincipal;
          const undoAllocation = original && revision !== undefined ? {
            loanId: original.loanId, dueId: original.dueId, principal: original.principal, extraPrincipal: original.extraPrincipal,
            interest: original.interest, fee: original.fee, revision, baselinePrincipal,
            reservedAmount: originalExpense.reservationPayments?.[0]?.amount ?? 0,
          } : null;
          await saveLoanExpense.mutateAsync({
            id: originalExpense.id,
            input: {
              type: 'expense', walletId: originalExpense.walletId, amount: originalExpense.amount, categoryId: originalCategoryId,
              date: originalExpense.date, time: originalExpense.time, note: originalExpense.note, tags: originalExpense.tags,
              excludeFromReports: originalExpense.excludeFromReports, fx: originalExpense.fx,
              reservationReleases: originalExpense.reservationReleases ?? [], loanAllocation: undoAllocation,
              ...(!sameLoan && savedAllocation ? {
                previousLoanRevision: savedAllocation.revision,
                previousBaselinePrincipal: loanPayment.undoBaselinePrincipal,
              } : {}),
            },
          }).catch(() => showUndo({ message: t('loanExpense.undoFailed') }));
        } : !isEdit && savedAllocation ? () => deleteLoanExpense.mutate({
          id: recorded.id,
          previousLoanRevision: savedAllocation.revision,
          ...(loanPayment.undoBaselinePrincipal !== undefined ? { previousBaselinePrincipal: loanPayment.undoBaselinePrincipal } : {}),
        }) : undefined;
        showBudgetSaved({
          impact: null,
          currency: savedBudgetCurrency,
          fallbackMessage: withSavedDay(t('loans.entrySavedSnack')),
          t,
          navigate,
          undo,
        });
        finishSave();
        return;
      }
      if (isPlannedConfirm && (plannedItem || captureItem)) {
        const targetId = plannedItem?.id ?? captureItem!.id;
        await confirmPlanned.mutateAsync({
          id: targetId,
          input: { entry: input },
        });
        rememberLastWallet(lastUsedWalletId);
        if (captureItem) {
          await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
          showUndo({
            message: t('inbox.toastConfirmed'),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
          navigate('/inbox', { replace: true });
        } else if (plannedItem) {
          const categoriesById = new Map((categoriesQuery.data?.categories ?? []).map((c) => [c.id, c]));
          const assetsById = new Map(allAssets.map((a) => [a.id, a]));
          const confirmName = draftTitle(plannedItem.draft, categoriesById, assetsById, t);
          showUndo({
            message: t('recurring.toastRecorded', { name: confirmName }),
            actionLabel: t('common.close'),
            onAction: () => {},
          });
          navigate('/recurring', { replace: true });
        }
        return;
      }
      if (isDirectEdit && ledger && directExpense) {
        await createEntry.mutateAsync(input);
        await quickShare.deleteExpense({
          tripId: ledger.tripId,
          expenseId: directExpense.id,
        });
        rememberLastWallet(lastUsedWalletId);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: t('personalEntry.saved'),
          t,
          navigate,
        });
      } else if (isEdit && id) {
        await updateEntry.mutateAsync({ id, input });
        rememberLastWallet(lastUsedWalletId);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: t('personalEntry.saved'),
          t,
          navigate,
        });
      } else {
        const created = await createEntry.mutateAsync(input);
        tradeRequestRef.current = null;
        const createdId = created?.entries?.[0]?.id;
        rememberLastWallet(lastUsedWalletId);
        clearDraftTimer();
        if (isNewEntryForm) clearEntryDraft(currentDraftTab);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: withSavedDay(savedMessage),
          t,
          navigate,
          undo: () => {
            if (createdId) {
              deleteEntry.mutate(createdId);
            }
          },
        });
      }
      finishSave();
    } catch (err) {
      const code =
        err instanceof ApiClientError
          ? err.code
          : err && typeof err === 'object' && 'code' in err
            ? String((err as { code: unknown }).code)
            : undefined;
      const status =
        err instanceof ApiClientError
          ? err.status
          : err && typeof err === 'object' && 'status' in err
            ? Number((err as { status: unknown }).status)
            : undefined;
      if (status === 409 && reservationAttemptKey && (
        pendingReservationSave.current?.entryKey === reservationAttemptKey ||
        (err instanceof ApiClientError && typeof err.details.shortfall === 'number')
      )) {
        reservationConflictKey.current = reservationAttemptKey;
      }
      if (status && status < 500) pendingReservationSave.current = null;
      // Same as a deposit: an unknown outcome keeps the payer, so a retry stays the same request.
      if (isTradeMode && !isEdit && (!status || status >= 500)) {
        tradeCashWallet.pick(tradeCashWallet.value);
      }
      if (isPlannedConfirm && (code === 'ALREADY_RESOLVED' || status === 409)) {
        setPlannedAlreadyResolved(true);
      } else if (isTradeMode && status === 409) {
        const blockedWalletName = tradePayerWallet?.name ?? selectedWallet?.name ?? '';
        setValidationError(
          ownError(t('personalEntry.cashWalletReservedBlocked', { wallet: blockedWalletName })),
        );
      } else if (code === 'OVERSELL') {
        setServerOversellError(err);
      } else {
        setValidationError(err);
      }
    } finally {
      savingRef.current = false;
    }
  };

  const isNewEntryForm = !isEdit && !isPlannedConfirm && !isRuleEdit;
  const currentDraftTab: DraftEntryTab = isTransferMode ? 'transfer' : activeTab;
  const [pendingDraft, setPendingDraft] = useState<EntryDraft | null>(() =>
    isNewEntryForm ? readEntryDraft(initial.tab) : null,
  );
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearDraftTimer = useCallback(() => {
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearDraftTimer();
  }, [clearDraftTimer]);

  useEffect(() => {
    if (!isNewEntryForm || pendingDraft) return;
    clearDraftTimer();
    if (primaryExpr.trim().length === 0) return;
    draftTimerRef.current = setTimeout(() => {
      writeEntryDraft(currentDraftTab, {
        primaryExpr,
        categoryId,
        note,
        dateTime,
        walletId,
        chosenPeopleIds: Array.from(quickSplit.chosen),
        iAmPartOfThis,
        pickedGroupId,
      });
    }, ENTRY_DRAFT_DEBOUNCE_MS);
    return () => clearDraftTimer();
  }, [
    isNewEntryForm,
    currentDraftTab,
    primaryExpr,
    categoryId,
    note,
    dateTime,
    walletId,
    quickSplit.chosen,
    iAmPartOfThis,
    pickedGroupId,
    pendingDraft,
    clearDraftTimer,
  ]);

  const handleContinueDraft = () => {
    if (!pendingDraft) return;
    setPrimaryExpr(pendingDraft.primaryExpr);
    setNote(pendingDraft.note);
    if (pendingDraft.dateTime) setDateTime(pendingDraft.dateTime);
    const draftWalletId = pendingDraft.walletId;
    const draftWallet = draftWalletId
      ? allWallets.find((w) => w.id === draftWalletId)
      : selectedWallet;
    if (draftWalletId) setWalletId(draftWalletId);
    if (walletDecides) {
      const tab = isTransferMode ? 'transfer' : activeTab;
      enterWalletForm(draftWallet, tab);
      if (draftWallet?.kind !== 'investment') {
        setAssetId(null);
        setPickedAsset(null);
        setQuantityText('');
      }
      if (draftWallet?.kind === 'investment' && tab !== 'transfer' && pendingDraft.categoryId) {
        setIsTradeMode(false);
      }
    }
    setCategoryId(pendingDraft.categoryId);
    setCategoryPicked(Boolean(pendingDraft.categoryId));
    setCategoryFromNote(false);
    quickSplit.setChosen(new Set(pendingDraft.chosenPeopleIds));
    setIAmPartOfThis(pendingDraft.iAmPartOfThis);
    setPickedGroupId(pendingDraft.pickedGroupId);
    if (pendingDraft.chosenPeopleIds.length > 0 || pendingDraft.pickedGroupId !== null) {
      setSplitActivated(true);
    }
    setPendingDraft(null);
  };

  const handleDiscardDraft = () => {
    clearDraftTimer();
    clearEntryDraft(currentDraftTab);
    setPendingDraft(null);
  };

  const hasUnsavedAmount =
    !isEdit &&
    !isPlannedConfirm &&
    (primaryExpr.trim().length > 0 ||
      (isDiffCurrencyTransfer && secondaryExpr.trim().length > 0) ||
      (isTradeMode && quantityText.trim().length > 0) ||
      quickSplit.isDirty ||
      activeGroup !== null);

  const handleBack = () => {
    if (hasUnsavedAmount) {
      wasKeypadOpenBeforeGuardRef.current = keypadOpen;
      setLeaveGuardOpen(true);
      return;
    }
    goBack();
  };

  const handleLeaveGuardKeep = () => {
    setLeaveGuardOpen(false);
    if (wasKeypadOpenBeforeGuardRef.current) {
      setKeypadOpen(true);
      window.setTimeout(() => setKeypadFocusToken((n) => n + 1), 0);
    } else {
      const target = backButtonRef.current?.isConnected
        ? backButtonRef.current
        : primaryButtonRef.current;
      window.setTimeout(() => target?.focus(), 0);
    }
  };

  const editLockedTransfer = isEdit && isTransferMode;
  const editLockedTrade = isEdit && isTradeMode;

  const impliedRate =
    isDiffCurrencyTransfer && fromWallet && toWallet && sentMinor !== null && receivedMinor !== null
      ? formatImpliedRate(fromWallet.currency, toWallet.currency, sentMinor, receivedMinor)
      : '';

  const renderAmountValue = (expr: string, cur: CurrencyCode, evaluated: number | null, tone: 'neutral' | 'success' | 'danger') => {
    if (evaluated !== null) {
      return <Amount value={evaluated} currency={cur} size="xl" tone={tone} />;
    }
    return (
      <span className={cn('text-2xl tabular-nums text-muted-foreground', expr ? 'font-bold' : 'font-medium')}>
        {expr || formatMoney(0, cur)}
      </span>
    );
  };

  const displayTone =
    isTransferMode || isTradeMode
      ? 'neutral'
      : entryType === 'expense'
        ? 'danger'
        : 'success';

  const excludeRow = (
    <div className="w-full min-h-11 flex items-center justify-between gap-3">
      <Label
        htmlFor="entry-exclude-switch"
        className="flex-1 min-h-11 pl-4 py-3 flex flex-col items-start justify-center gap-0.5 cursor-pointer"
      >
        <span className="text-sm font-medium text-foreground">
          {t('personalEntry.excludeFromReports')}
        </span>
        <span className="text-xs font-normal text-muted-foreground">
          {t('personalEntry.excludeFromReportsHint')}
        </span>
      </Label>
      <div className="pr-4 flex items-center">
        <Switch
          id="entry-exclude-switch"
          checked={excludeFromReports}
          onCheckedChange={(checked) => {
            setExcludeFromReports(checked);
            setExcludeTouched(true);
          }}
          aria-label={t('personalEntry.excludeFromReports')}
          data-testid="entry-exclude-switch"
        />
      </div>
    </div>
  );

  const handleWalletPick = (
    pickedId: string,
    target: 'single' | 'other' | null = walletSheetTarget,
  ) => {
    let nextSelected = selectedWallet;
    let nextOther = otherWallet;
    if (target === 'single') {
      if (isTransferMode && pickedId === otherWallet?.id) {
        nextOther = selectedWallet;
        setOtherWalletId(selectedWallet?.id ?? '');
      }
      const pickedWallet = allWallets.find((w) => w.id === pickedId);
      if (isLoanDisburseTransfer && pickedWallet && pickedWallet.currency !== 'VND') {
        setTransferFromLoanId(null);
      }
      if (borrowLoanId && pickedWallet && pickedWallet.currency !== 'VND') {
        setBorrowLoanId(null);
      }
      if (pickedWallet && pickedWallet.id !== selectedWallet?.id) {
        if (walletDecides) {
          const tab = isTransferMode ? 'transfer' : activeTab;
          const nextKind = startingFormKind(pickedWallet.kind, tab);
          enterWalletForm(pickedWallet, tab);
          if (pickedWallet.kind !== 'investment') {
            setAssetId(null);
            setPickedAsset(null);
            setQuantityText('');
          }
          if (nextKind === 'standard' && categoryId) {
            const allCats = categoriesQuery.data?.categories ?? [];
            const currentCat = allCats.find((c) => c.id === categoryId);
            if (!currentCat || !isCategoryVisibleIn(currentCat, allCats, pickedWallet)) {
              setCategoryId(null);
              setCategoryPicked(false);
              setCategoryFromNote(false);
              clearCategoryError();
            }
          }
        } else if (pickedWallet.kind !== 'investment') {
          setIsTradeMode(false);
        }
      }
      if (canUseFx && fx.currency !== null && pickedWallet && pickedWallet.currency !== walletCurrency) {
        fx.onWalletCurrencyChange(pickedWallet.currency);
      }
      setServerOversellError(null);
      nextSelected = pickedWallet;
      setWalletId(pickedId);
    } else if (target === 'other') {
      if (isLoanDisburseTransfer) {
        setTransferFromLoanId(null);
      }
      if (pickedId === selectedWallet?.id) {
        nextSelected = otherWallet;
        setWalletId(otherWallet?.id ?? '');
      }
      nextOther = allWallets.find((w) => w.id === pickedId);
      setOtherWalletId(pickedId);
    }
    setWalletSheetTarget(null);
    if (
      !isMousePointer &&
      isTransferMode &&
      fold.isOpen('amount') &&
      nextSelected &&
      nextOther &&
      nextSelected.currency === nextOther.currency &&
      primaryMinor !== null &&
      primaryMinor > 0
    ) {
      setActiveTransferField('primary');
      fold.finish('amount');
      setKeypadOpen(false);
    }
  };

  const isTransferNew = isTransferMode && !isEdit && !isPlannedConfirm;
  const isTransferToPicker =
    isTransferNew &&
    ((entryType === 'expense' && walletSheetTarget === 'other') ||
      (entryType === 'income' && walletSheetTarget === 'single'));
  const isTransferFromPicker =
    isTransferNew &&
    ((entryType === 'expense' && walletSheetTarget === 'single') ||
      (entryType === 'income' && walletSheetTarget === 'other'));

  const handlePickLoanFromTransfer = (loanId: string) => {
    setWalletSheetTarget(null);
    setTransferFromLoanId(null);
    const payingWalletId = fromWallet?.id ?? selectedWallet?.id ?? null;
    if (payingWalletId) {
      setWalletId(payingWalletId);
    }
    setEntryType('expense');
    setIsTransferMode(false);
    setActiveTab('expense');
    setActiveTransferField('primary');
    setCategoryId(null);
    setCategoryPicked(false);
    setCategoryFromNote(false);
    setServerOversellError(null);
    setValidationError(null);
    clearCategoryError();
    loanPayment.selectLoan(loanId);
  };

  const handlePickFromLoanTransfer = (loanId: string) => {
    setWalletSheetTarget(null);
    loanPayment.selectLoan(null);
    const receivingWalletId = toWallet?.id ?? selectedWallet?.id ?? null;
    if (receivingWalletId) {
      if (
        receivingWalletId === otherWallet?.id &&
        fromWallet?.id &&
        fromWallet.id !== receivingWalletId
      ) {
        setOtherWalletId(fromWallet.id);
      }
      setWalletId(receivingWalletId);
    }
    setEntryType('income');
    setTransferFromLoanId(loanId);
    setActiveTransferField('primary');
    setServerOversellError(null);
    setValidationError(null);
    clearCategoryError();
  };

  const handleNewLoanFromTransfer = () => {
    setWalletSheetTarget(null);
    const params = new URLSearchParams();
    params.set('disburse', '1');
    if (activeCurrency === 'VND' && activeMinor !== null && activeMinor > 0) {
      params.set('amount', String(activeMinor));
    }
    if (entryDate) {
      params.set('date', entryDate);
    }
    const receiveWallet = toWallet ?? selectedWallet;
    if (receiveWallet?.id) {
      params.set('wallet', receiveWallet.id);
    }
    navigate(`/loans/new?${params.toString()}`);
  };

  const isDirectEditLoading =
    isDirectEdit &&
    (ledgerLoading ||
      (Boolean(ledger) && directViewLoading && !directView) ||
      (!cachedGroupRow && listQuery.isPending));
  const isLoading =
    walletsQuery.isPending ||
    (isEntryEdit && !isDirectEdit && !entry && listQuery.isPending) ||
    (isRuleEdit && !editingRule && rulesQuery.isPending) ||
    (isPlannedConfirm && !plannedItem && !captureItem && (plannedQuery.isPending || inboxQuery.isPending)) ||
    isDirectEditLoading;
  const isDirectLedgerError = isDirectEdit && !ledgerLoading && !ledger;
  const isDirectViewError =
    isDirectEdit && Boolean(ledger) && !directViewLoading && !directView;
  const isEditMissing = isEntryEdit && (isDirectEdit ? !directExpense : !entry);
  const isRuleMissing = isRuleEdit && !editingRule;
  const isPlannedMissing = isPlannedConfirm && !plannedItem && !captureItem;
  const noActiveWallet = !isEdit && !isPlannedConfirm && !isLoading && !walletsQuery.isError && activeWallets.length === 0;

  useEffect(() => {
    if (
      !isMousePointer ||
      isEdit ||
      isPlannedConfirm ||
      isLoading ||
      walletsQuery.isError ||
      isDirectLedgerError ||
      isDirectViewError ||
      noActiveWallet ||
      splitSheetOpen ||
      didAutoFocusRef.current
    ) {
      return;
    }
    didAutoFocusRef.current = true;
    primaryInputRef.current?.focus();
  }, [
    isMousePointer,
    isEdit,
    isPlannedConfirm,
    isLoading,
    walletsQuery.isError,
    isDirectLedgerError,
    isDirectViewError,
    noActiveWallet,
    splitSheetOpen,
  ]);

  const transferDisabledReason =
    !isTransferMode || isLoanDisburseTransfer
      ? null
      : !fromWallet || !toWallet || fromWallet.id === toWallet.id
      ? t('personalEntry.chooseDifferentWallets')
      : primaryMinor === null
        ? t('loanDebt.enterAmount')
        : isDiffCurrencyTransfer && secondaryMinor === null
          ? t(
              entryType === 'expense'
                ? 'personalEntry.enterAmountReceived'
                : 'personalEntry.enterAmountSent',
            )
          : null;
  const tradeDisabledReason = !isTradeMode
    ? null
    : !selectedAsset
      ? t('personalEntry.chooseAsset')
      : !(isBuyMode && isRecurringSave) && parsedQuantity === null
        ? t('personalEntry.enterQuantity')
        : !(isBuyMode && isRecurringSave) && isClientOversell
          ? t('personalEntry.fixQuantity')
          : primaryMinor === null
            ? t('loanDebt.enterAmount')
            : tradeCashBlocked && !showTradeCashWalletRow
              ? tradeCashBlockedText
              : null;
  const groupDisabledReason = !activeGroup
    ? null
    : pickedGroupViewLoading || (!pickedGroupView && !pickedGroupViewError)
      ? t('entry.groupLoadingReason')
      : !pickedGroupView || !myGroupParticipantId
        ? t('entry.groupUnavailableReason')
        : groupChosenIds.size === 0
          ? t('entry.groupPickSomeoneReason')
          : null;
  const splitInvalid =
    isActiveSplit &&
    (activeGroup ? groupQuickSplit.result?.ok === false : quickSplit.result?.ok === false);
  const splitNoteMissing =
    isActiveSplit && note.trim().length === 0;
  const splitDisabledReason = !isActiveSplit
    ? null
    : groupDisabledReason
      ? groupDisabledReason
      : splitInvalid
        ? t('loanDebt.splitMismatch')
        : splitNoteMissing
          ? t(isActiveLoan ? 'entry.loanNoteRequiredReason' : 'entry.noteRequiredReason', {
              name: splitNoteTargetName,
            })
          : null;
  const loanSaveBlocked = loanPayment.blocked || loanFundingShortfall > 0 ||
    (mustReviewLoan && (isContractLoanActive || Boolean(loanPayment.original))) ||
    (isContractLoanActive && (!supportsContractLoan || loanEditQuery.isLoading));
  const saveDisabled = loanSaveBlocked || (isDepositMode
    ? depositInvalid || isSaving || hasArchivedWallet
    : isTransferMode && !isLoanDisburseTransfer
      ? transferDisabledReason !== null || isSaving || hasArchivedWallet
    : isTradeMode
      ? tradeDisabledReason !== null || tradeCashBlocked || isSaving || hasArchivedWallet
      : (!isContractLoanOtherPayer && activeMinor === null) ||
        isSaving ||
        hasArchivedWallet ||
        splitDisabledReason !== null);

  const saveSection = (() => {
    const needsCategoryPrompt =
      !isMousePointer &&
      showFormLists &&
      activeMinor !== null &&
      !isTransferMode &&
      !isTradeMode &&
      !isContractLoanOtherPayer &&
      !activeGroup &&
      !(isActiveLoan && Boolean(autoLoanCategory)) &&
      !effectiveCategoryId;
    const saveWhat = isMousePointer
      ? null
      : isTransferMode
        ? isLoanDisburseTransfer
          ? (transferFromLoan?.name ?? null)
          : t(
                entryType === 'expense'
                  ? 'personalEntry.transferToWallet'
                  : 'personalEntry.transferFromWallet',
              )
        : isTradeMode
          ? selectedAsset
            ? t(
                entryType === 'expense'
                  ? 'transactions.buyAssetTitle'
                  : 'transactions.sellAssetTitle',
                { asset: selectedAsset.name },
              )
            : null
          : (() => {
              const saveCat = (categoriesQuery.data?.categories ?? []).find(
                (c) => c.id === effectiveCategoryId,
              );
              return saveCat ? categoryLabel(saveCat, t) : null;
            })();
    const groupSaveLabel =
      activeGroup && activeMinor !== null && activeMinor > 0
        ? t('entry.saveGroup', {
            amount: formatMoney(activeMinor, activeCurrency),
            group: activeGroup.name,
          })
        : null;
    const loanSaveLabel =
      isActiveLoan &&
      activeMinor !== null &&
      activeMinor > 0 &&
      otherChosenNames.length > 0
        ? t(entryType === 'income' ? 'entry.saveBorrowed' : 'entry.saveLent', {
            amount: formatMoney(activeMinor, activeCurrency),
            name: otherChosenNames.join(', '),
          })
        : null;
    const oweSaveLabel =
      someoneElsePaid && !activeGroup && activeMinor !== null && activeMinor > 0
        ? (() => {
            const myShare = quickSplit.outcome?.myShare ?? null;
            return myShare !== null && myShare > 0
              ? t('entry.saveOwe', {
                  name: payerDisplayName ?? '',
                  amount: formatMoney(myShare, activeCurrency),
                })
              : null;
          })()
        : null;
    const tradeSaveLabel =
      isTradeMode &&
      !isRecurringSave &&
      !isCaptureConfirm &&
      !isPlannedConfirm &&
      activeMinor !== null &&
      activeMinor > 0
        ? t(
            entryType === 'expense'
              ? 'personalEntry.saveBuyAmount'
              : 'personalEntry.saveSellAmount',
            { amount: formatMoney(activeMinor, activeCurrency) },
          )
        : null;
    const tradeSummary =
      isTradeMode &&
      !isRecurringSave &&
      !isPlannedConfirm &&
      !isCaptureConfirm &&
      selectedWallet &&
      selectedAsset &&
      activeMinor !== null &&
      activeMinor > 0 &&
      parsedQuantity !== null &&
      parsedQuantity > 0
        ? (() => {
            const amountStr = formatMoney(activeMinor, activeCurrency);
            const qtyStr = assetQuantityLabel(parsedQuantity, selectedAsset).replace(/ /g, '\u00a0');
            const ownCashTrade = tradePayerWallet?.id === selectedWallet.id;
            const otherName = tradePayerWallet?.name ?? selectedWallet.name;
            const line =
              entryType === 'expense'
                ? t(ownCashTrade ? 'personalEntry.tradeBuyOwnSummary' : 'personalEntry.tradeBuySummary', {
                    payer: otherName,
                    amount: amountStr,
                    wallet: selectedWallet.name,
                    qty: qtyStr,
                  })
                : t(ownCashTrade ? 'personalEntry.tradeSellOwnSummary' : 'personalEntry.tradeSellSummary', {
                    wallet: selectedWallet.name,
                    qty: qtyStr,
                    receiver: otherName,
                    amount: amountStr,
                  });
            const unitPriceMinor = Math.round(
              (activeMinor * 10 ** selectedAsset.decimals) / parsedQuantity,
            );
            const unitPrice = t('personalEntry.tradeUnitPrice', {
              price: formatMoney(unitPriceMinor, activeCurrency),
              unit: selectedAsset.unit || selectedAsset.name,
            });
            return { line, unitPrice };
          })()
        : null;
    // Recording several in a row: save and land on a fresh form, without a trip back through the list.
    const canSaveAndAdd =
      isNewEntryForm && !isTransferMode && !isTradeMode && !isDepositMode && !isSavingLoanPayment && !isCaptureConfirm;
    const depositSaveLabel =
      isDepositMode && activeMinor !== null && activeMinor > 0
        ? t('deposit.saveAmount', { amount: formatMoney(activeMinor, 'VND') })
        : t('deposit.save');
    const depositSummary =
      isDepositMode &&
      !depositNeedsVnd &&
      selectedWallet &&
      depositAmount > 0 &&
      depositRateBps !== null &&
      depositEndDate !== null &&
      depositEndDate > depositStartDate
        ? {
            line: t('deposit.entrySummary', {
              payer: depositPayerWallet?.name ?? selectedWallet.name,
              amount: formatMoney(depositAmount, 'VND'),
              wallet: selectedWallet.name,
            }),
            subline: t('deposit.entrySummaryTerm', {
              term: depositTermLabel({ startDate: depositStartDate, endDate: depositEndDate }, t),
              interest: formatMoney(
                depositInterest(depositAmount, depositRateBps, depositStartDate, depositEndDate),
                'VND',
              ),
            }),
          }
        : null;
    const saveLabel = isDepositMode
      ? depositSaveLabel
      : isCaptureConfirm
      ? t('inbox.confirmOne')
      : tradeSaveLabel
        ? tradeSaveLabel
      : groupSaveLabel
        ? groupSaveLabel
        : oweSaveLabel
          ? oweSaveLabel
        : loanSaveLabel
          ? loanSaveLabel
          : needsCategoryPrompt
            ? t('personalEntry.chooseCategory')
            : !isMousePointer && activeMinor !== null && saveWhat
              ? t('personalEntry.saveSummary', {
                  amount: formatMoney(activeMinor, activeCurrency),
                  what: saveWhat,
                })
              : t('personalEntry.save');
    const showDepositReason = Boolean(depositDisabledReason && !isSaving && !hasArchivedWallet);
    const showTransferReason = Boolean(transferDisabledReason && !isSaving && !hasArchivedWallet);
    const showSplitReason = Boolean(
      splitDisabledReason &&
        !(splitNoteMissing && !groupDisabledReason && !splitInvalid) &&
        !isSaving &&
        !hasArchivedWallet,
    );
    const showTradeReason = Boolean(tradeDisabledReason && !isSaving && !hasArchivedWallet);
    const showSaveAmountReason = Boolean(
      (!isTransferMode || isLoanDisburseTransfer) &&
        !isTradeMode &&
        !splitDisabledReason &&
        activeMinor === null &&
        !isSaving &&
        !hasArchivedWallet,
    );
    const showNoteRequiredHint = Boolean(
      showFormLists && isActiveSplit && note.trim().length === 0 && !isSaving && !hasArchivedWallet,
    );
    // Shown next to Save: on a phone the payer row has scrolled away by the time Save is reached.
    const cashWalletBlockedText =
      showTradeCashWalletRow && tradeCashBlocked
        ? tradeCashBlockedText
        : showDepositCashWalletRow
          ? depositCashBlockedText
          : null;
    const saveDescribedByIds = [
      showDepositReason ? depositReasonId : null,
      depositCashBlockedText && showDepositCashWalletRow ? cashWalletBlockedId : null,
      showTransferReason ? transferReasonId : null,
      showSplitReason ? splitReasonId : null,
      showTradeReason ? tradeReasonId : null,
      tradeCashBlocked && showTradeCashWalletRow ? cashWalletBlockedId : null,
      showSaveAmountReason ? saveAmountReasonId : null,
      showNoteRequiredHint ? 'entry-note-required-hint' : null,
    ].filter((id): id is string => id !== null);
    const saveDescribedBy = saveDescribedByIds.length > 0 ? saveDescribedByIds.join(' ') : undefined;

    return (
      <>
        {cashWalletBlockedText && (
          <p
            id={cashWalletBlockedId}
            data-testid="entry-cash-wallet-blocked"
            role="alert"
            className="m-0 text-sm text-danger text-center tabular-nums"
          >
            {cashWalletBlockedText}
          </p>
        )}
        {!cashWalletBlockedText && tradeSummary && (
          <div
            data-testid="entry-trade-summary"
            className="flex flex-col items-center gap-0.5 text-center tabular-nums"
          >
            <p className="m-0 text-sm text-foreground text-balance">{tradeSummary.line}</p>
            <p className="m-0 text-xs text-muted-foreground">{tradeSummary.unitPrice}</p>
          </div>
        )}
        {!cashWalletBlockedText && depositSummary && (
          <div
            data-testid="entry-deposit-summary"
            className="flex flex-col items-center gap-0.5 text-center tabular-nums"
          >
            <p className="m-0 text-sm text-foreground text-balance">{depositSummary.line}</p>
            <p className="m-0 text-xs text-muted-foreground">{depositSummary.subline}</p>
          </div>
        )}
        {showDepositReason && (
          <p
            id={depositReasonId}
            data-testid="deposit-disabled-reason"
            className="m-0 text-center text-sm text-muted-foreground tabular-nums"
          >
            {depositDisabledReason}
          </p>
        )}
        {showTransferReason && (
          <p
            id={transferReasonId}
            data-testid="transfer-disabled-reason"
            className="m-0 text-center text-sm text-muted-foreground"
          >
            {transferDisabledReason}
          </p>
        )}
        {/* The missing-note reason already sits under the "Cho việc gì" field; don't repeat it above Save. */}
        {showSplitReason && (
          <p
            id={splitReasonId}
            data-testid="split-disabled-reason"
            className="m-0 text-center text-sm text-muted-foreground"
          >
            {splitDisabledReason}
          </p>
        )}
        {showTradeReason && (
          <p
            id={tradeReasonId}
            data-testid="trade-disabled-reason"
            className="m-0 text-center text-sm text-muted-foreground"
          >
            {tradeDisabledReason}
          </p>
        )}
        {showSaveAmountReason && (
          <p
            id={saveAmountReasonId}
            data-testid="entry-save-disabled-reason"
            className="m-0 text-center text-sm text-muted-foreground"
          >
            {t('loanDebt.enterAmount')}
          </p>
        )}
        <div className="flex items-stretch gap-2">
          <Button
            type="button"
            variant="primary"
            block
            className={cn('min-w-0 flex-1', groupSaveLabel && 'whitespace-nowrap')}
            loading={isSaving && !addAnotherRef.current}
            disabled={saveDisabled}
            data-testid="entry-save-btn"
            aria-describedby={saveDescribedBy}
            onClick={() => {
              addAnotherRef.current = false;
              if (activeMinor !== null || isContractLoanOtherPayer) void handleSave(activeMinor ?? 0);
            }}
          >
            {groupSaveLabel ? (
              <span className="truncate max-w-full">{saveLabel}</span>
            ) : (
              saveLabel
            )}
          </Button>
          {canSaveAndAdd && (
            <Button
              type="button"
              variant="secondary"
              className="fsl-entry-save-add h-auto min-h-11 shrink-0"
              loading={isSaving && addAnotherRef.current}
              disabled={saveDisabled}
              data-testid="entry-save-add-btn"
              title={t('personalEntry.saveAndAddHint')}
              onClick={() => {
                addAnotherRef.current = true;
                if (activeMinor !== null || isContractLoanOtherPayer) void handleSave(activeMinor ?? 0);
              }}
            >
              <Icon name="plus" size={18} />
              {t('personalEntry.saveAndAdd')}
            </Button>
          )}
        </div>
      </>
    );
  })();

  return (
    <div
      className={cn(
        'fsl-entry-page min-h-screen min-h-dvh bg-background flex flex-col',
        platform.kind === 'zmp' && 'fsl-screen--zmp',
      )}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !saveDisabled && (activeMinor !== null || isContractLoanOtherPayer)) {
          e.preventDefault();
          void handleSave(activeMinor ?? 0);
        }
      }}
    >
      <header className="fsl-screen__header sticky top-0 h-14 bg-background border-b border-border z-20">
        <div className="fsl-screen__header-inner h-full flex items-center gap-2 px-4 mx-auto w-full max-w-[480px] lg:max-w-[880px]">
          <button
            type="button"
            ref={backButtonRef}
            onClick={handleBack}
            aria-label={t('common.back')}
            title={t('common.back')}
            data-testid="entry-back"
            className="inline-flex items-center justify-center size-11 text-foreground rounded-full bg-transparent hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer border-0"
          >
            <Icon name="back" size={24} />
          </button>

          {isRuleEdit ? (
            <h1
              data-testid="rule-edit-title"
              className="m-0 flex-1 text-lg font-semibold text-foreground truncate"
            >
              {t('recurring.editRuleTitle')}
            </h1>
          ) : isPlannedConfirm ? (
            <h1
              data-testid="planned-confirm-title"
              className="m-0 flex-1 text-lg font-semibold text-foreground truncate"
            >
              {isCaptureConfirm ? t('inbox.confirmTitle') : t('recurring.confirmTitle')}
            </h1>
          ) : (
            <>
              {!isEdit && (
                <h1 className="sr-only">
                  {t(
                    isTransferMode
                      ? 'personalEntry.newTransferTitle'
                      : isInvestmentWalletNew
                        ? activeTab === 'income'
                          ? 'personalEntry.sellTab'
                          : 'personalEntry.buyTab'
                        : activeTab === 'income'
                          ? 'personalEntry.newIncomeTitle'
                          : 'personalEntry.newExpenseTitle',
                  )}
                </h1>
              )}
              <Tabs
              value={isTransferMode ? 'transfer' : isEdit && !isDirectEdit ? entryType : activeTab}
              onValueChange={(v) => handleTabChange(v as TabValue)}
              className="flex-1 min-w-0 gap-0"
            >
              <TabsList
                aria-label={t('personalEntry.tabs')}
                className="flex bg-muted rounded-full p-1 gap-1 h-auto w-full"
              >
                <TabsTrigger
                  value="expense"
                  disabled={editLockedTransfer || (editLockedTrade && entryType !== 'expense')}
                  data-testid="entry-tab-expense"
                  className={cn(isSavingWalletNew && !isSavingLoanPayment ? 'flex-[1.4]' : 'flex-1', 'min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold')}
                >
                  {t(tabLabelKey(isSavingLoanPayment ? 'everyday' : walletDecides ? selectedWallet?.kind : isSavingWalletNew ? 'saving' : 'everyday', 'expense'))}
                </TabsTrigger>
                <TabsTrigger
                  value="income"
                  disabled={editLockedTransfer || (editLockedTrade && entryType !== 'income')}
                  data-testid="entry-tab-income"
                  className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
                >
                  {t(tabLabelKey(walletDecides ? selectedWallet?.kind : 'everyday', 'income'))}
                </TabsTrigger>
                <TabsTrigger
                  value="transfer"
                  disabled={editLockedTrade}
                  data-testid="entry-tab-transfer"
                  className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
                >
                  {t('personalEntry.transferTab')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            </>
          )}
        </div>
      </header>

      {liveRegion}
      <main
        className={cn(
          'flex-1 mx-auto w-full max-w-[480px] lg:max-w-[880px] px-4 py-4 flex flex-col gap-4',
          !effectiveKeypadOpen && 'pb-24 lg:pb-6',
        )}
      >
        {isLoading ? (
          <SkeletonList rows={4} />
        ) : walletsQuery.isError ? (
          <InlineError error={walletsQuery.error} onRetry={() => walletsQuery.refetch()} />
        ) : isDirectLedgerError ? (
          <InlineError
            error={{ code: 'UNKNOWN' }}
            onRetry={() => void queryClient.refetchQueries({ queryKey: ['me', 'ledger'] })}
          />
        ) : isDirectViewError ? (
          <InlineError
            error={directViewError ?? { code: 'UNKNOWN' }}
            onRetry={() => refetchDirectView()}
          />
        ) : isRuleMissing && rulesQuery.isError ? (
          <InlineError error={rulesQuery.error} onRetry={() => rulesQuery.refetch()} />
        ) : isRuleMissing ? (
          <div data-testid="rule-edit-not-found">
            <EmptyState
              icon="repeat"
              title={t('recurring.notFoundTitle')}
              body={t('recurring.notFoundBody')}
              action={
                <Button href="/recurring" variant="primary" block data-testid="rule-edit-back-recurring">
                  {t('recurring.title')}
                </Button>
              }
            />
          </div>
        ) : isPlannedMissing && plannedQuery.isError && inboxQuery.isError ? (
          <InlineError error={plannedQuery.error} onRetry={() => { void plannedQuery.refetch(); void inboxQuery.refetch(); }} />
        ) : isPlannedMissing ? (
          <div data-testid="planned-confirm-not-found">
            <EmptyState
              icon="repeat"
              title={t('recurring.plannedNotFoundTitle')}
              body={t('recurring.plannedNotFoundBody')}
              action={
                <Button href="/recurring" variant="primary" block data-testid="planned-confirm-back-recurring">
                  {t('recurring.title')}
                </Button>
              }
            />
          </div>
        ) : isEditMissing && listQuery.isError ? (
          <InlineError error={listQuery.error} onRetry={() => listQuery.refetch()} />
        ) : isEditMissing ? (
          <EmptyState icon="receipt" title={t('personalEntry.notFound')} />
        ) : noActiveWallet ? (
          <EmptyState
            icon="wallet"
            title={t('personalEntry.noWalletTitle')}
            action={
              <Button href="/wallets" variant="primary" block data-testid="entry-go-to-wallets">
                {t('personalEntry.goToWallets')}
              </Button>
            }
          />
        ) : (
          <>
            {pendingDraft && isNewEntryForm && (() => {
              const draftWallet = allWallets.find((w) => w.id === pendingDraft.walletId) ?? selectedWallet;
              const draftCurrency: CurrencyCode = draftWallet?.currency ?? 'VND';
              const draftMinor = evaluateAmountExpression(pendingDraft.primaryExpr, draftCurrency);
              const draftAmountText = draftMinor !== null ? formatMoney(draftMinor, draftCurrency) : null;
              const draftCat = pendingDraft.categoryId
                ? (categoriesQuery.data?.categories ?? []).find((c) => c.id === pendingDraft.categoryId)
                : null;
              const draftCatText = draftCat ? categoryLabel(draftCat, t) : null;
              const draftPreview = [draftAmountText, draftCatText].filter(Boolean).join(' · ');

              return (
                <div
                  data-testid="entry-draft-banner"
                  className="rounded-xl bg-card border border-border px-4 py-3 flex flex-col gap-2.5"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <p className="m-0 text-sm font-medium text-foreground">
                      {t('personalEntry.draftBannerTitle')}
                    </p>
                    {draftPreview && (
                      <p
                        data-testid="entry-draft-preview"
                        className="m-0 text-sm text-muted-foreground tabular-nums truncate"
                      >
                        {draftPreview}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      data-testid="entry-draft-continue"
                      className="min-h-11"
                      onClick={handleContinueDraft}
                    >
                      {t('personalEntry.draftContinue')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      data-testid="entry-draft-discard"
                      className="min-h-11"
                      onClick={handleDiscardDraft}
                    >
                      {t('personalEntry.draftStartOver')}
                    </Button>
                  </div>
                </div>
              );
            })()}
            {hasArchivedWallet && (
              <div data-testid="archived-wallet-notice">
                <InlineError error={ownError(t('personalEntry.archivedWalletNotice'))} />
              </div>
            )}
            {plannedAlreadyResolved && (
              <div data-testid="planned-already-resolved" className="flex flex-col gap-2">
                <InlineError error={ownError(t('recurring.alreadyResolvedError'))} />
                <Button
                  href={isCaptureConfirm ? '/inbox' : '/recurring'}
                  variant="secondary"
                  block
                  data-testid="planned-already-resolved-back"
                >
                  {isCaptureConfirm ? t('inbox.backToInbox') : t('recurring.backToRecurring')}
                </Button>
              </div>
            )}
            {validationError !== null && (
              <InlineError
                error={validationError}
                onRetry={
                  validationError instanceof QuickShareLinkError
                    ? () => void handleRetryQuickShareLink()
                    : undefined
                }
              />
            )}

            {isDepositMode && (
              <p data-testid="deposit-only-hint" className="m-0 px-1 text-sm text-muted-foreground">
                {t('personalEntry.depositOnlyHint')}
              </p>
            )}

            {/* Two-column form layout from lg (1024px); single column below */}
            <div
              data-testid="entry-form-columns"
              className="fsl-entry-columns flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6 lg:items-start"
            >
              <div
                data-testid="entry-form-left"
                className="fsl-entry-left flex flex-col gap-4 min-w-0"
              >
            {/* Display amount */}
            {(() => {
              const walletChip = !isTransferMode && !isContractLoanOtherPayer ? (
                <button
                  type="button"
                  data-testid="entry-wallet-row"
                  data-keypad-keep-open="true"
                  aria-haspopup="dialog"
                  aria-expanded={walletSheetTarget === 'single'}
                  aria-label={
                    selectedWallet
                      ? t('personalEntry.walletChip', {
                          name: selectedWallet.name,
                          currency: selectedWallet.currency,
                        })
                      : t('personalEntry.pickWallet')
                  }
                  disabled={hasArchivedWallet}
                  onClick={() => setWalletSheetTarget('single')}
                  className={cn(
                    'inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full bg-muted text-foreground text-sm font-semibold min-w-0 shrink max-w-36 sm:max-w-44 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border-0',
                    hasArchivedWallet
                      ? 'opacity-60 cursor-default'
                      : 'cursor-pointer hover:bg-muted/80',
                  )}
                >
                  <WalletIcon icon={selectedWallet?.icon} size="xs" />
                  <span
                    className={cn(
                      'min-w-0 truncate',
                      (!selectedWallet || someoneElsePaid) && 'text-muted-foreground',
                    )}
                  >
                    {someoneElsePaid
                      ? t('entry.notFromWallet')
                      : selectedWallet
                        ? selectedWallet.name
                        : t('personalEntry.pickWallet')}
                  </span>
                  {selectedWallet && selectedWallet.currency !== 'VND' && (
                    <span
                      data-testid="entry-wallet-currency"
                      className="text-xs text-muted-foreground shrink-0"
                    >
                      {selectedWallet.currency}
                    </span>
                  )}
                  {!hasArchivedWallet && (
                    <Icon name="chevronDown" size={14} className="text-muted-foreground shrink-0" />
                  )}
                </button>
              ) : undefined;

              return (
              <div ref={amountAreaRef} className="flex flex-col gap-2">
              {isMousePointer ? (
                <AmountField
                  label={t('personalEntry.amountBoxLabel')}
                  value={primaryExpr}
                  currency={primaryCurrency}
                  tone={displayTone}
                  inputRef={primaryInputRef}
                  testId="amount-display"
                  describedBy={isDepositMode && depositError ? depositBalanceErrorId : undefined}
                  inputTestId="amount-input"
                  disabled={hasArchivedWallet}
                  topSlot={walletChip}
                  onCurrencyClick={showCurrencyButton ? () => fx.openSheet('currency') : undefined}
                  isForeign={isForeignEntry}
                  currencyDisabled={hasArchivedWallet || isSaving}
                  currencyLabel={t('fx.form.currencyButton', {
                    currency: `${primaryCurrency} ${CURRENCIES[primaryCurrency].symbol}`,
                  })}
                  onFocus={() => setActiveTransferField('primary')}
                  onChange={(next) => {
                    setActiveTransferField('primary');
                    announceSoon(() => spokenAmountRef.current);
                    setValidationError(null);
                    fx.onAmountEdited();
                    setPrimaryExpr(next);
                  }}
                  onDone={() => handleFieldDone('primary')}
                />
              ) : (
                <AmountField
                  label={t('personalEntry.amountBoxLabel')}
                  value={primaryExpr}
                  currency={primaryCurrency}
                  tone={displayTone}
                  testId="amount-display"
                  describedBy={isDepositMode && depositError ? depositBalanceErrorId : undefined}
                  disabled={hasArchivedWallet}
                  topSlot={walletChip}
                  onCurrencyClick={showCurrencyButton ? () => fx.openSheet('currency') : undefined}
                  isForeign={isForeignEntry}
                  currencyDisabled={hasArchivedWallet || isSaving}
                  currencyLabel={t('fx.form.currencyButton', {
                    currency: `${primaryCurrency} ${CURRENCIES[primaryCurrency].symbol}`,
                  })}
                  tap={{
                    onOpen: () => {
                      setActiveTransferField('primary');
                      setKeypadOpen(true);
                      setKeypadFocusToken((n) => n + 1);
                    },
                    expanded: keypadOpen && (!isDiffCurrencyTransfer || activeTransferField === 'primary'),
                    ariaLabel: t('personalEntry.amountLabel', { amount: primaryAmountText }),
                    buttonRef: primaryButtonRef,
                  }}
                />
              )}

              {!isMousePointer &&
                !keypadOpen &&
                primaryCurrency === 'VND' &&
                primaryMinor !== null &&
                primaryMinor >= 1 &&
                primaryMinor <= 999 && (
                  <AmountSuggestionChips
                    value={primaryExpr}
                    currency={primaryCurrency}
                    onSelect={(next) => {
                      setValidationError(null);
                      setPrimaryExpr(next);
                    }}
                    chipClassName="border border-border"
                  />
                )}

              {isDiffCurrencyTransfer && (
                isMousePointer ? (
                  <AmountField
                    label={secondaryLabel}
                    value={secondaryExpr}
                    currency={secondaryCurrency}
                    tone="neutral"
                    inputRef={secondaryInputRef}
                    testId={entryType === 'expense' ? 'amount-received-box' : 'amount-sent-box'}
                    inputTestId={entryType === 'expense' ? 'amount-received-input' : 'amount-sent-input'}
                    disabled={hasArchivedWallet}
                    onFocus={() => setActiveTransferField('secondary')}
                    onChange={(next) => {
                      setActiveTransferField('secondary');
                      announceSoon(() => spokenAmountRef.current);
                      setValidationError(null);
                      setSecondaryExpr(next);
                    }}
                    onDone={() => handleFieldDone('secondary')}
                  />
                ) : (
                  <button
                    type="button"
                    ref={secondaryButtonRef}
                    data-testid={entryType === 'expense' ? 'amount-received-box' : 'amount-sent-box'}
                    aria-label={`${secondaryLabel}: ${secondaryAmountText}`}
                    aria-expanded={keypadOpen && activeTransferField === 'secondary'}
                    onClick={() => {
                      setActiveTransferField('secondary');
                      setKeypadOpen(true);
                      setKeypadFocusToken((n) => n + 1);
                    }}
                    className={cn(
                      'w-full rounded-xl bg-card border-0 px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer',
                      keypadOpen && activeTransferField === 'secondary' && 'ring-2 ring-primary',
                    )}
                  >
                    <span className="text-sm font-medium text-muted-foreground">{secondaryLabel}</span>
                    <div className="flex flex-col items-end">
                      {renderAmountValue(secondaryExpr, secondaryCurrency, secondaryMinor, 'neutral')}
                    </div>
                  </button>
                )
              )}

              {!isMousePointer &&
                !keypadOpen &&
                isDiffCurrencyTransfer &&
                secondaryCurrency === 'VND' &&
                secondaryMinor !== null &&
                secondaryMinor >= 1 &&
                secondaryMinor <= 999 && (
                  <AmountSuggestionChips
                    value={secondaryExpr}
                    currency={secondaryCurrency}
                    onSelect={(next) => {
                      setValidationError(null);
                      setSecondaryExpr(next);
                    }}
                    chipClassName="border border-border"
                  />
                )}

              {impliedRate && (
                <p
                  data-testid="transfer-implied-rate"
                  className="m-0 px-1 text-sm text-muted-foreground tabular-nums"
                >
                  {impliedRate}
                </p>
              )}

              </div>
            );
            })()}

            {showFormLists &&
              !isActiveLoan &&
              !isContractLoanOtherPayer &&
              entryType === 'expense' &&
              !isTransferMode &&
              !isTradeMode &&
              !isDepositMode &&
              budgetImpacts.length > 0 && (
                <BudgetWarning
                  impacts={budgetImpacts}
                  currency={selectedWallet?.currency ?? 'VND'}
                />
              )}

            {isDepositMode && depositError && (
              <div id={depositBalanceErrorId} data-testid="deposit-balance-error">
                <InlineError error={ownError(depositError)} />
              </div>
            )}

            {showFormLists && isTransferMode && !isRecurringSave && !transferFromLoanId &&
              fromWallet?.currency === 'VND' && toWallet?.currency === 'VND' &&
              (reservationQuery.data?.wallets.find(({ walletId }) => walletId === fromWallet.id)?.reservedMinor ?? 0) > 0 && (
                <Label htmlFor={`${transferReasonId}-carry`} className="flex min-h-11 items-center gap-3 rounded-xl bg-card px-4 py-2 text-sm font-medium">
                  <Checkbox
                    id={`${transferReasonId}-carry`}
                    checked={carryReservation}
                    onCheckedChange={(checked) => setCarryReservation(checked === true)}
                  />
                  {t('reservation.carryFunding')}
                </Label>
              )}

            {dateHeld && effectiveKeypadOpen && (
              <button
                type="button"
                data-testid="entry-held-date-pill"
                data-keypad-keep-open="true"
                onClick={() => {
                  releaseHeldDateTime();
                  setDateTime(nowDatetimeLocal());
                  setKeypadFocusToken((n) => n + 1);
                }}
                className="self-start inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full bg-warning-soft text-warning-foreground text-sm font-semibold border-0 cursor-pointer"
              >
                <span>
                  {t('entry.heldDatePill', {
                    date: formatHeldDayLabel(dateTime.split('T')[0] ?? '', t),
                  })}
                </span>
                <span className="sr-only">, {t('entry.heldDateClear')}</span>
                <Icon name="x" size={16} />
              </button>
            )}

            {isMousePointer &&
              primaryMinor !== null &&
              primaryMinor > 0 &&
              !isTransferMode &&
              !isTradeMode &&
              !isDepositMode &&
              !isActiveLoan &&
              !isContractLoanActive &&
              recentStripChips.length > 0 && (
                <RecentCategoryStrip
                  categories={recentStripChips}
                  selectedId={categoryPicked ? effectiveCategoryId : null}
                  onPick={handleSelectCategory}
                  onAll={() => setCategorySheetOpen(true)}
                />
              )}

            {isForeignEntry && fx.currency && (
              <div className="flex flex-col gap-1.5">
                <FxRateStrip
                  currency={fx.currency}
                  rate={fx.rate}
                  vndTotal={fxWalletMinor}
                  targetCurrency={walletCurrency}
                  bankTotal={fx.rateMode === 'total' && fx.lockedTotal !== null}
                  disabled={hasArchivedWallet || isSaving}
                  onClick={() => fx.openSheet('rate')}
                />
                <p
                  data-testid="fx-lock-released"
                  role="status"
                  className={cn(fx.lockReleased ? 'm-0 px-1 text-sm text-muted-foreground' : 'sr-only')}
                >
                  {fx.lockReleased ? t('fx.form.lockReleased') : null}
                </p>
                {primaryMinor !== null && fx.rate !== null && fxWalletMinor === null && (
                  <div
                    data-testid="fx-over-limit"
                    role="alert"
                    className="fsl-field-error px-1 text-sm text-danger"
                  >
                    {walletCurrency === 'VND'
                      ? t('fx.form.overLimit')
                      : t('fx.overLimitPair', { code: walletCurrency })}
                  </div>
                )}
              </div>
            )}

            {isCaptureConfirm && captureItem?.capture && (
              <CaptureClue
                clue={captureItem.capture.meta.clue}
                merchantKey={captureItem.capture.meta.merchantKey}
                occurredAt={captureItem.capture.draft.occurredAt}
                categories={categoriesQuery.data?.categories ?? []}
              />
            )}

            {isPlainNewEntry && dismissedMatchItem && (
              <div
                data-testid="entry-dismissed-match"
                className="fsl-entry-dismissed-match rounded-xl bg-secondary text-secondary-foreground px-3.5 py-2 text-sm flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  {t('inbox.dismissedMatchHint', {
                    date: formatDayMonth(dismissedMatchItem.dueOn),
                  })}
                </span>
                <button
                  type="button"
                  data-testid="entry-dismissed-match-restore"
                  disabled={restoreInboxItem.isPending}
                  onClick={async () => {
                    try {
                      await restoreInboxItem.mutateAsync(dismissedMatchItem.id);
                      setRestoredDismissedId(dismissedMatchItem.id);
                      showUndo({
                        message: t('inbox.toastRestored'),
                        actionLabel: t('common.close'),
                        onAction: () => {},
                      });
                    } catch (err) {
                      setValidationError(err);
                    }
                  }}
                  className="min-h-11 px-2 -my-1.5 font-semibold text-primary underline bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  {t('inbox.dismissedMatchRestore')}
                </button>
              </div>
            )}

            {isCaptureConfirm && captureItem?.capture?.hasRaw && (
              <div className="flex justify-start">
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="capture-raw-link"
                  onClick={() => setCaptureRawOpen(true)}
                  className="min-h-11 px-2 text-primary"
                >
                  {t('inbox.viewRaw')}
                </Button>
              </div>
            )}

            {depositNeedsVnd && (
              <p
                data-testid="deposit-needs-vnd"
                className="m-0 rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground"
              >
                {t('validation.depositNeedsVnd')}
              </p>
            )}

            {isDepositMode && !depositNeedsVnd && selectedWallet && (
              <>
                {showDepositCashWalletRow && (
                  <div className="rounded-xl bg-card overflow-hidden">
                    <CashWalletRow
                      direction="from"
                      ownWallet={selectedWallet}
                      ownCash={depositOwnCash}
                      wallets={everydayCashWalletOptions}
                      value={depositCashWallet.value}
                      onPick={(next) => {
                        depositCashWallet.pick(next);
                        setValidationError(null);
                      }}
                      reason={depositCashReasonText}
                      blocked={depositCashBlockedText !== null}
                    />
                  </div>
                )}
                <DepositReservation
                  value={depositPurpose}
                  onChange={(value) => {
                    setDepositPurpose(value);
                    setDepositFunding(null);
                  }}
                  startDate={depositStartDate}
                  endDate={depositEndDate}
                  proposedDeposit={depositHasEverydayPayer || depositSelectionInvalid ? undefined : { walletId: selectedWallet.id, amount: depositAmount, fundingLots: depositSelection }}
                />
                {!depositHasEverydayPayer && depositPurpose && depositAmount > 0 && (reservedDepositLots.length > 0 || depositReleasedUsed > 0) && (
                  <div className="flex flex-col gap-2 rounded-xl bg-card px-4 py-3">
                    <h2 className="m-0 text-sm font-semibold">{t('reservation.renewalFunding')}</h2>
                    <dl className="m-0 flex flex-col gap-2">
                      <FundingLine label={t('reservation.reservedFunds')} amount={depositReservedUsed} />
                      {depositEarningsUsed > 0 && <FundingLine label={t('reservation.earnings')} amount={depositEarningsUsed} />}
                      {depositReleasedUsed > 0 && <FundingLine label={t('reservation.previouslyReleased')} amount={depositReleasedUsed} />}
                      <FundingLine label={t('reservation.newContribution')} amount={depositUnreservedUsed - depositReleasedUsed} />
                      <FundingLine label={t('reservation.remainingReserved')} amount={Math.max(0, reservedDepositLots.reduce((sum, lot) => sum + lot.amount, 0) - depositReservedUsed)} />
                    </dl>
                    {reservedDepositLots.length > 0 && (
                      <ReservationLotEditor
                        lots={reservedDepositLots}
                        selection={depositSelection}
                        onChange={(lots) => setDepositFunding({ walletId: selectedWallet.id, purposeId: depositPurpose, lots })}
                      />
                    )}
                  </div>
                )}
                {!depositHasEverydayPayer && reviewDepositFunding && (
                  <Button type="button" variant="secondary" onClick={() => {
                    setReviewDepositFunding(false);
                    setValidationError(null);
                  }}>
                    {t('reservation.reviewUpdatedFunding')}
                  </Button>
                )}
                <DepositFields
                  amount={depositAmount}
                  startDate={depositStartDate}
                  onStartDate={(value) => { setDepositStartDate(value); setDepositFunding(null); }}
                  endDate={depositEndDate}
                  onEndDate={setDepositEndDate}
                  rateText={depositRateText}
                  onRateText={setDepositRateText}
                  error={null}
                />
              </>
            )}

            {showFormLists && isInvestmentWalletNew && !isTransferMode && (
              <InvestmentKindPills
                tab={entryType}
                value={isTradeMode ? 'trade' : 'other'}
                onChange={handleInvestmentKindChange}
              />
            )}

            {/* Transfer wallet rows & trade rows in left column */}
            {(() => {
              const walletRow = (
                <button
                  type="button"
                  data-testid="entry-wallet-row"
                  onClick={() => setWalletSheetTarget('single')}
                  className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-x-0 border-t-0 text-left cursor-pointer hover:bg-muted/50"
                >
                  <span className="text-sm font-medium text-muted-foreground">
                    {isTransferMode
                      ? entryType === 'expense'
                        ? t('personalEntry.fromWallet')
                        : t('personalEntry.toWallet')
                      : t('personalEntry.wallet')}
                  </span>
                  <span className="flex items-center gap-2 text-base font-medium text-foreground">
                    {selectedWallet && <WalletIcon icon={selectedWallet.icon} size="xs" />}
                    <span>
                      {selectedWallet ? `${selectedWallet.name} (${selectedWallet.currency})` : '—'}
                    </span>
                    <Icon name="chevronRight" size={18} className="text-muted-foreground" />
                  </span>
                </button>
              );

              const otherWalletRow =
                isTransferMode &&
                (isLoanDisburseTransfer && transferFromLoan ? (
                  <div
                    data-testid="entry-transfer-loan-from"
                    className="w-full min-h-11 flex items-center"
                  >
                    <button
                      type="button"
                      onClick={() => setWalletSheetTarget('other')}
                      className="flex-1 min-w-0 min-h-11 pl-4 pr-2 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    >
                      <span className="text-sm font-medium text-muted-foreground shrink-0">
                        {t('personalEntry.fromWallet')}
                      </span>
                      <span className="flex items-center gap-2 min-w-0 text-base font-medium text-foreground">
                        <Icon name="house" size={18} className="text-primary shrink-0" />
                        <span className="truncate">{transferFromLoan.name}</span>
                        <Icon
                          name="chevronRight"
                          size={18}
                          className="text-muted-foreground shrink-0"
                        />
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={t('loans.entryClearLoan')}
                      data-testid="entry-transfer-loan-from-clear"
                      onClick={() => {
                        focusOtherWalletRowRef.current = true;
                        setTransferFromLoanId(null);
                      }}
                      className="size-11 mr-1.5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer border-0 bg-transparent"
                    >
                      <span
                        aria-hidden="true"
                        className="size-8 rounded-full bg-muted grid place-items-center"
                      >
                        <Icon name="x" size={16} />
                      </span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    ref={otherWalletRowRef}
                    data-testid={
                      entryType === 'expense' ? 'entry-to-wallet-row' : 'entry-from-wallet-row'
                    }
                    onClick={() => setWalletSheetTarget('other')}
                    className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-x-0 border-t-0 text-left cursor-pointer hover:bg-muted/50"
                  >
                    <span className="text-sm font-medium text-muted-foreground">
                      {entryType === 'expense'
                        ? t('personalEntry.toWallet')
                        : t('personalEntry.fromWallet')}
                    </span>
                    <span className="flex items-center gap-2 text-base font-medium text-foreground">
                      {otherWallet && <WalletIcon icon={otherWallet.icon} size="xs" />}
                      <span>
                        {otherWallet ? `${otherWallet.name} (${otherWallet.currency})` : '—'}
                      </span>
                      <Icon name="chevronRight" size={18} className="text-muted-foreground" />
                    </span>
                  </button>
                ));

              const tradeRows = isTradeMode && (
                <>
                  <button
                    type="button"
                    ref={assetRowRef}
                    data-testid="entry-asset-row"
                    onClick={() => setAssetPickerOpen(true)}
                    className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-x-0 border-t-0 text-left cursor-pointer hover:bg-muted/50"
                  >
                    <span className="text-sm font-medium text-muted-foreground">
                      {t('personalEntry.asset')}
                    </span>
                    <span className="flex items-center gap-1 text-base font-medium text-foreground">
                      <span className={!selectedAsset ? 'text-muted-foreground' : undefined}>
                        {selectedAsset ? selectedAsset.name : t('personalEntry.pickAsset')}
                      </span>
                      <Icon name="chevronRight" size={18} className="text-muted-foreground" />
                    </span>
                  </button>

                  {!(isBuyMode && isRecurringSave) && (
                    <div className="w-full px-4 py-2 flex flex-col gap-1">
                      <div className="min-h-11 flex items-center justify-between gap-3">
                        <Label
                          htmlFor="entry-quantity-input"
                          className="text-sm font-medium text-muted-foreground shrink-0"
                        >
                          {t('personalEntry.quantity')}
                        </Label>
                        <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                          <Input
                            id="entry-quantity-input"
                            ref={quantityInputRef}
                            type="text"
                            inputMode={
                              selectedAsset && isLotAsset(selectedAsset) ? 'numeric' : 'decimal'
                            }
                            value={quantityText}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const next =
                                selectedAsset && quantityInputDecimals(selectedAsset) > 0
                                  ? raw.replace(/\./g, ',')
                                  : raw;
                              setQuantityText(next);
                              setServerOversellError(null);
                              setValidationError(null);
                            }}
                            placeholder="0"
                            data-testid="entry-quantity"
                            className="text-base border-0 shadow-none text-right px-0 focus-visible:ring-0 min-h-11 tabular-nums"
                          />
                          {selectedAsset && (
                            <span
                              data-testid="entry-quantity-unit"
                              className="text-sm font-medium text-muted-foreground shrink-0"
                            >
                              {isLotAsset(selectedAsset)
                                ? `× ${assetUnitText(selectedAsset)} ${selectedAsset.name}`
                                : selectedAsset.unit}
                            </span>
                          )}
                        </div>
                      </div>
                      {selectedAsset &&
                        isLotAsset(selectedAsset) &&
                        selectedAsset.decimals > 0 &&
                        parsedQuantity !== null && (
                          <p
                            data-testid="entry-quantity-total"
                            className="m-0 text-xs text-muted-foreground text-right tabular-nums"
                          >
                            = {assetQuantityLabel(parsedQuantity, selectedAsset)}
                          </p>
                        )}
                      {entryType === 'income' && selectedAsset && heldQuantity !== null && (
                        <p
                          data-testid="entry-held"
                          className="m-0 text-xs text-muted-foreground text-right tabular-nums"
                        >
                          {t('personalEntry.heldQuantity', {
                            qty: formatQuantity(heldQuantity, selectedAsset.decimals),
                            unit: selectedAsset.unit || selectedAsset.name,
                          })}
                        </p>
                      )}
                      {showOversellError && (
                        <div data-testid="entry-quantity-error">
                          <InlineError
                            error={
                              isClientOversell && selectedAsset && heldQuantity !== null
                                ? ownError(
                                    t('personalEntry.oversellError', {
                                      qty: formatQuantity(heldQuantity, selectedAsset.decimals),
                                      unit: selectedAsset.unit || selectedAsset.name,
                                    }),
                                  )
                                : serverOversellError
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {showTradeCashWalletRow && selectedWallet && (
                    <CashWalletRow
                      direction={tradeCashDirection}
                      ownWallet={selectedWallet}
                      ownCash={ownWalletCashInfo.available}
                      wallets={everydayCashWalletOptions}
                      value={tradeCashWallet.value}
                      onPick={(next) => {
                        tradeCashWallet.pick(next);
                        setValidationError(null);
                      }}
                      reason={tradeCashReasonText}
                      savedWallet={savedCashWallet}
                      shortfall={tradeCashShortfallText}
                      blocked={tradeCashBlocked}
                    />
                  )}
                </>
              );

              const showTransferCard = isTransferMode;
              const showTradeCard = isTradeMode && showFormLists;
              if (!showTransferCard && !showTradeCard) return null;

              return (
                <GroupedList>
                  {showTransferCard &&
                    (isLoanDisburseTransfer ? (
                      <>
                        {otherWalletRow}
                        {walletRow}
                      </>
                    ) : (
                      <>
                        {walletRow}
                        {otherWalletRow}
                      </>
                    ))}
                  {showTradeCard && tradeRows}
                </GroupedList>
              );
            })()}

            {/* Essentials list: note, category, date */}
            {showFormLists && (
              <div className="flex flex-col gap-1">
                <div
                  data-testid="entry-essentials"
                  className="rounded-xl bg-card divide-y divide-border overflow-visible"
                >
                  <div className="w-full min-h-11 px-4 flex items-center gap-2">
                    <Label
                      htmlFor="entry-note-input"
                      className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer flex items-center gap-1.5"
                    >
                      <span>{isActiveSplit ? t('entry.whatFor') : t('personalEntry.note')}</span>
                    </Label>
                    {/* aria-required already says it to screen readers; keep the label's name short. */}
                    {isActiveSplit && note.trim() === '' && (
                      <span aria-hidden="true" className="shrink-0">
                        <Pill tone="warning">{t('entry.required')}</Pill>
                      </span>
                    )}
                    <NoteCombobox
                      id="entry-note-input"
                      value={note}
                      onChange={setNote}
                      placeholder={
                        isActiveSplit
                          ? t('entry.noteRequiredPlaceholder')
                          : t('personalEntry.notePlaceholder')
                      }
                      suggestions={noteSuggestions}
                      heading={noteSuggestionsHeading}
                      categoryInfo={noteCategoryInfo}
                      onPick={handlePickNoteSuggestion}
                      required={isActiveSplit}
                      describedBy={
                        isActiveSplit && note.trim().length === 0
                          ? 'entry-note-required-hint'
                          : undefined
                      }
                      maxLength={200}
                    />
                  </div>

                  {!isTransferMode &&
                    !isContractLoanOtherPayer &&
                    !isDepositMode &&
                    !(walletDecides && isTradeMode) && (
                    isActiveLoan ? (
                      <div
                        data-testid="entry-loan-category-row"
                        className="px-4 py-3 min-h-11 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-muted-foreground shrink-0">
                            {t('personalEntry.categoryLine')}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-base font-medium text-foreground min-w-0">
                            <Icon
                              name={categoryIconName(autoLoanCategory?.icon, entryType)}
                              size={18}
                              className="text-muted-foreground shrink-0"
                            />
                            <span className="truncate">
                              {autoLoanCategory
                                ? categoryLabel(autoLoanCategory, t)
                                : t(entryType === 'income' ? 'category.borrow' : 'category.lend')}
                            </span>
                          </span>
                        </div>
                        <p className="m-0 text-xs text-muted-foreground">
                          {t('entry.loanCategoryNote')}
                        </p>
                      </div>
                    ) : (
                      (() => {
                        const selectedCategory = effectiveCategoryId
                          ? (categoriesQuery.data?.categories ?? []).find(
                              (c) => c.id === effectiveCategoryId,
                            )
                          : undefined;
                        return (
                          <button
                            type="button"
                            ref={categoryRowRef}
                            data-testid="entry-category-row"
                            aria-haspopup="dialog"
                            aria-expanded={categorySheetOpen}
                            onClick={() => setCategorySheetOpen(true)}
                            className="min-h-11 px-4 py-2 w-full flex items-center gap-3 text-left bg-transparent border-x-0 border-t-0 cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="text-sm font-medium text-muted-foreground flex-1">
                              {t('personalEntry.categoryLine')}
                            </span>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {isTradeMode ? (
                                <>
                                  <Icon
                                    name="trending-up"
                                    size={18}
                                    className="text-muted-foreground shrink-0"
                                  />
                                  <span className="text-base font-medium text-foreground truncate">
                                    {entryType === 'expense'
                                      ? t('personalEntry.buyAsset')
                                      : t('personalEntry.sellAsset')}
                                  </span>
                                </>
                              ) : selectedCategory ? (
                                <>
                                  <Icon
                                    name={categoryIconName(selectedCategory.icon, entryType)}
                                    size={18}
                                    className="text-muted-foreground shrink-0"
                                  />
                                  {categoryFromNote && (
                                    <span
                                      data-testid="entry-category-from-note"
                                      className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
                                    >
                                      {t('entry.categoryFromNote')}
                                    </span>
                                  )}
                                  {!categoryFromNote && isCategoryGuessed && (
                                    <span
                                      data-testid="entry-category-guess"
                                      className="text-xs rounded-full px-2 py-0.5 bg-muted text-muted-foreground shrink-0"
                                    >
                                      {t('entry.categoryGuessTag')}
                                    </span>
                                  )}
                                  <span className="text-base font-medium text-foreground truncate">
                                    {categoryLabel(selectedCategory, t)}
                                  </span>
                                </>
                              ) : (
                                <span className="text-base font-medium text-warning truncate">
                                  {t('personalEntry.chooseCategory')}
                                </span>
                              )}
                              <Icon
                                name="chevronRight"
                                size={18}
                                className="text-muted-foreground shrink-0"
                              />
                            </span>
                          </button>
                        );
                      })()
                    )
                  )}

                  {showBorrowLoanRow && (
                    <div>
                      <button
                        type="button"
                        data-testid="entry-borrow-loan-row"
                        aria-haspopup="dialog"
                        aria-expanded={borrowLoanSheetOpen}
                        onClick={() => setBorrowLoanSheetOpen(true)}
                        className="min-h-11 px-4 py-2 w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-0 text-left bg-transparent border-0 cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="text-sm font-medium text-muted-foreground">
                          {t('loanManual.draw')}
                        </span>
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="text-base font-medium text-foreground truncate">
                            {selectedBorrowLoan ? selectedBorrowLoan.name : t('loans.linkLoanNone')}
                          </span>
                          <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                        </span>
                      </button>
                      <p className="m-0 px-4 pb-2 text-sm text-muted-foreground">
                        {t('loanManual.borrowLinkHelp')}
                      </p>
                    </div>
                  )}

                  {!isDepositMode && (
                    isRuleEdit ? (
                      <div
                        className="w-full px-4 py-3 min-h-11 flex items-center justify-between gap-3"
                        data-testid="entry-date-row"
                      >
                        <span className="text-sm font-medium text-muted-foreground shrink-0">
                          {t('personalEntry.date')}
                        </span>
                        <span
                          data-testid="entry-date-value"
                          className="text-base font-medium text-muted-foreground"
                        >
                          {formatEntryDayLabel(dateTime.split('T')[0] ?? '', t)}
                        </span>
                      </div>
                    ) : (
                      <EntryDateRow
                        date={dateTime.split('T')[0] ?? ''}
                        time={dateTime.split('T')[1]?.slice(0, 5) || null}
                        showTime
                        onChange={(next) => {
                          const nextValue = `${next.date}T${next.time ?? '00:00'}`;
                          setDateTime(nextValue);
                          if (isHoldableNewEntry) {
                            if (!isTodayLocal(next.date, todayLocal())) {
                              holdDateTime(nextValue);
                            } else {
                              releaseHeldDateTime();
                            }
                          }
                        }}
                      />
                    )
                  )}
                </div>

                {isActiveSplit && note.trim().length === 0 && (
                  <p
                    id="entry-note-required-hint"
                    data-testid="entry-note-required-hint"
                    className="m-0 px-1 text-sm text-muted-foreground"
                  >
                    {t(isActiveLoan ? 'entry.loanNoteRequiredReason' : 'entry.noteRequiredReason', {
                      name: splitNoteTargetName,
                    })}
                  </p>
                )}
              </div>
            )}
              </div>

              <div
                data-testid="entry-form-right"
                className="fsl-entry-right flex flex-col gap-4 min-w-0 empty:hidden"
              >
            {!isContractLoanActive &&
              !isLoanDisbursementLinked &&
              canShare &&
              (showFormLists ||
                splitSheetOpen ||
                choAiOpen ||
                quickSplit.chosen.size > 0 ||
                activeGroup !== null) && (
                <section data-testid="entry-cho-ai" className="flex flex-col gap-2">
                  <GroupedList
                    data-testid="entry-cho-ai-list"
                  >
                    <button
                      type="button"
                      ref={choAiRowRef}
                      data-testid="entry-cho-ai-row"
                      aria-haspopup="dialog"
                      aria-expanded={choAiOpen}
                      onClick={handleOpenChoAi}
                      className="min-h-11 px-4 w-full flex items-center gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="text-sm font-medium text-muted-foreground flex-1">
                        {choAiRowLabel}
                      </span>
                      <span className="text-base font-semibold text-foreground truncate max-w-[60%]">
                        {choAiRowValue}
                      </span>
                      <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                    </button>

                    {(activeGroup !== null || quickSplit.chosen.size > 0 || splitSheetOpen) && (
                      <div className="px-4 py-3 flex flex-col gap-2">
                        <div className="[&_.fsl-split-between__button]:border-0 [&_.fsl-split-between__button]:bg-transparent [&_.fsl-split-between__button]:rounded-none [&_.fsl-split-between__button]:px-0">
                          <SplitWithPeople
                          split={quickSplit}
                          label={
                            entryType === 'income' ? t('entry.fromWho') : t('entry.choAi')
                          }
                          me={ledger?.ownerPid ?? null}
                          kind={quickSplitKind}
                          names={quickSplitNames}
                          hideGroupPills
                          partOfThis={
                            entryType === 'expense'
                              ? {
                                  checked: iAmPartOfThis || someoneElsePaid,
                                  disabled: someoneElsePaid,
                                  hint: someoneElsePaid
                                    ? t('entry.partOfThisHintPaidBy', { name: payerDisplayName ?? '' })
                                    : undefined,
                                  onChange: (next) => {
                                    setIAmPartOfThis(next);
                                    if (next) {
                                      // The category row now reads "Chọn danh mục"; don't stack its sheet on the people sheet.
                                      setCategoryId(null);
                                      setCategoryPicked(false);
                                    }
                                  },
                                }
                              : undefined
                          }
                          groupSplit={
                            canPickGroup && groupOptions.length > 0
                              ? {
                                  groups: groupOptions,
                                  selectedGroup: activeGroup
                                    ? (groupOptions.find((g) => g.id === activeGroup.id) ?? {
                                        id: activeGroup.id,
                                        name: activeGroup.name,
                                      })
                                    : null,
                                  onSelectGroup: handleSelectGroup,
                                  members: groupOtherMembers,
                                  allPeople: groupActivePeople,
                                  myParticipantId: myGroupParticipantId,
                                  chosenMemberIds: groupChosenIds,
                                  onToggleMember: handleToggleGroupMember,
                                  onSelectAll: handleSelectAllGroupMembers,
                                  onClearAll: handleClearAllGroupMembers,
                                  isLoading:
                                    Boolean(activeGroup) &&
                                    (pickedGroupViewLoading ||
                                      (!pickedGroupView && !pickedGroupViewError)),
                                  error: pickedGroupViewError,
                                  onRetry: refetchPickedGroupView,
                                  amount: primaryMinor,
                                  myShare: groupMyShare,
                                  payerName: someoneElsePaid ? payerDisplayName : null,
                                }
                              : undefined
                          }
                          open={splitSheetOpen}
                          onOpenChange={handleSplitSheetOpenChange}
                          singlePerson={entryType === 'income'}
                        />
                        </div>
                        {(activeGroup !== null || quickSplit.chosen.size > 0) && (
                          <SplitFold
                            split={activeGroup ? groupQuickSplit : quickSplit}
                            amount={primaryMinor}
                            names={activeGroup ? groupQuickSplitNames : quickSplitNames}
                            leading={
                              payerOptions.length > 1 ? (
                                <PayerChip
                                  options={payerOptions}
                                  payerId={someoneElsePaid ? activeSplitState.payerId : (splitMeId ?? '')}
                                  onChange={handlePickPayer}
                                />
                              ) : undefined
                            }
                          />
                        )}
                      </div>
                    )}
                  </GroupedList>

                  {choAiMounted && <ChoAiPicker
                    open={choAiOpen}
                    onOpenChange={setChoAiOpen}
                    value={choAiValue}
                    onPick={handlePickChoAi}
                    allowMe
                    incomeOnly={entryType === 'income'}
                    groups={choAiGroups as ChoAiGroupOption[]}
                    people={choAiPeople}
                    onAddPerson={() => {
                      setChoAiOpen(false);
                      handleSplitSheetOpenChange(true);
                    }}
                  />}
                </section>
              )}

            {/* Extras list: repeat, tags, events, leave out of reports. With Cho ai set (a group or a person),
                only the event rows stay, so an event tag is never saved without being shown. */}
            {showFormLists &&
              !isDepositMode &&
              (() => {
                if (isLoanDisbursementLinked) {
                  return (
                    <p
                      data-testid="entry-loan-link-hint"
                      className="m-0 px-1 text-xs text-muted-foreground"
                    >
                      {t('loans.linkLoanHint')}
                    </p>
                  );
                }
                const showRepeat = canRepeat && !isActiveSplit;
                const showTags = !isDirectEdit && !isActiveSplit;
                const showEvents = supportsEventTags && eventMatches.length > 0;
                const showLoan = (supportsContractLoan || isContractLoanActive || Boolean(loanPayment.original)) &&
                  (loanChoices.length > 0 || Boolean(loanPayment.original) || Boolean(loanPayment.loanId));
                const showExclude = !isTradeMode && !isActiveSplit;
                if (!showRepeat && !showTags && !showEvents && !showLoan && !showExclude) return null;
                return (
                  <>
                    <GroupedList
                      data-testid="entry-extras"
                    >
                      {showRepeat && (
                        <RepeatField
                          date={dateTime.split('T')[0] || todayLocal()}
                          value={repeatValue}
                          onChange={(next) => {
                            setRepeatValue(next);
                            if (next !== null && isForeignEntry) {
                              if (fxWalletMinor !== null) {
                                setPrimaryExpr(formatKeypadValue(fxWalletMinor, walletCurrency));
                              }
                              fx.reset();
                            }
                          }}
                          isBuy={isBuyMode}
                          allowNone={!isRuleEdit}
                        />
                      )}

                      {showTags && (
                        <div>
                          <button
                            type="button"
                            data-testid="entry-row-field-tags"
                            aria-expanded={tagsExpanded}
                            onClick={() => setTagsExpanded((curr) => !curr)}
                            className="flex w-full min-h-11 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer bg-transparent border-0"
                          >
                            <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
                              <Icon name="tag" size={18} className="text-muted-foreground shrink-0" />
                              <span>{t('personalEntry.tags')}</span>
                            </span>
                            <span className="flex min-w-0 items-center gap-1 text-base font-medium">
                              <span
                                className={cn(
                                  'truncate',
                                  tags.length > 0 ? 'text-foreground' : 'text-muted-foreground',
                                )}
                              >
                                {tags.length > 0
                                  ? tags.map((n) => `#${n}`).join(' ')
                                  : t('personalEntry.tagsEmpty')}
                              </span>
                              <Icon
                                name="chevronDown"
                                size={18}
                                className={cn(
                                  'shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                                  tagsExpanded && 'rotate-180',
                                )}
                              />
                            </span>
                          </button>

                          {tagsExpanded && (
                            <div className="border-t border-border px-4 py-3">
                              <TagInput value={tags} onChange={setTags} />
                            </div>
                          )}
                        </div>
                      )}

                      {showEvents && (
                        <div className="contents" data-testid="entry-event-group">
                          {eventMatches.map((match) => (
                            <EntryEventRow
                              key={match.event.id}
                              match={match}
                              on={isEventOn(match)}
                              onToggle={(next) =>
                                setEventOnById((prev) => ({ ...prev, [match.event.id]: next }))
                              }
                              testId={
                                eventMatches.length === 1
                                  ? 'entry-event-row'
                                  : `entry-event-row-${match.event.id}`
                              }
                            />
                          ))}
                        </div>
                      )}

                      {showLoan && (
                        <EntryLoanRow
                          loans={loanChoices}
                          payment={loanPayment}
                          editing={isEdit}
                          eligible={supportsContractLoan}
                          reservationNames={new Map(purposeRows.map(({ id, name }) => [id, name]))}
                          fundingShortfall={loanFundingShortfall}
                          reconfirm={mustReviewLoan && loanConflict ? () => setAcceptedLoanConflict(loanConflict) : undefined}
                          onUseTotal={(amount) => {
                            if (Number.isSafeInteger(amount) && amount > 0) {
                              setPrimaryExpr(formatKeypadValue(amount, 'VND'));
                              setKeypadOpen(false);
                            }
                          }}
                        />
                      )}

                      {showExclude && excludeRow}
                    </GroupedList>

                    {isRuleEdit && (
                      <p
                        data-testid="rule-edit-hint"
                        className="m-0 px-1 text-xs text-muted-foreground"
                      >
                        {t('recurring.editRuleHint')}
                      </p>
                    )}
                  </>
                );
              })()}

            {isWide && !effectiveKeypadOpen && (
              <div
                ref={saveBarRef}
                data-testid="entry-save-flow"
                className="flex flex-col gap-2 pt-1"
              >
                {saveSection}
              </div>
            )}
              </div>
            </div>
          </>
        )}
      </main>

      {/* Docked keypad when amount is focused, or BottomBar Save when keypad is closed */}
      {!isLoading &&
        !walletsQuery.isError &&
        !isDirectLedgerError &&
        !isDirectViewError &&
        !isEditMissing &&
        !isRuleMissing &&
        !isPlannedMissing &&
        !noActiveWallet && (
        effectiveKeypadOpen ? (
          <div className="sticky bottom-0 z-10 flex flex-col">
            {primaryMinor !== null &&
              primaryMinor > 0 &&
              !isTransferMode &&
              !isTradeMode &&
              !isDepositMode &&
              !isActiveLoan &&
              !isContractLoanActive &&
              recentStripChips.length > 0 && (
                <div
                  data-keypad-keep-open="true"
                  className="bg-background border-t border-border px-4 py-2"
                >
                  <RecentCategoryStrip
                    categories={recentStripChips}
                    selectedId={categoryPicked ? effectiveCategoryId : null}
                    onPick={handleSelectCategory}
                    onAll={() => {
                      handleKeypadEscape();
                      setCategorySheetOpen(true);
                    }}
                    className="mx-auto w-full max-w-[480px]"
                  />
                </div>
              )}
            <DockedAmountKeypad
              open={keypadOpen}
              onClose={() => finishAmountOrClose(activeMinor, false)}
              onEscape={handleKeypadEscape}
              onHide={handleKeypadEscape}
              focusToken={keypadFocusToken}
              tabOutRef={categoryGridRef}
              amountAreaRef={amountAreaRef}
              value={activeExpr}
              currency={activeCurrency}
              onChange={setActiveExpr}
              onDone={handleKeypadDone}
              doneVariant="hide"
              doneLabel={t('personalEntry.hideKeypad')}
              deleteLabel={t('personalEntry.deleteDigit')}
              disabled={isSaving || hasArchivedWallet}
            />
          </div>
        ) : !isWide ? (
          <div ref={saveBarRef} className="contents">
            <BottomBar>
              {saveSection}
            </BottomBar>
          </div>
        ) : null
      )}

      {/* Category picker Sheet */}
      {!isTransferMode && !isContractLoanOtherPayer && !isDepositMode && !isActiveLoan && (
        <Sheet
          open={categorySheetOpen}
          onClose={() => setCategorySheetOpen(false)}
          title={t('personalEntry.categoryLine')}
        >
          <CategoryPicker
            type={entryType}
            categories={pickerCategories}
            recentIds={categoriesQuery.data?.recentIds ?? []}
            wallet={
              selectedWallet
                ? { id: selectedWallet.id, kind: selectedWallet.kind }
                : undefined
            }
            value={effectiveCategoryId}
            guessedId={activeGuessedId}
            onChange={handleSelectCategory}
            tradeSelected={isTradeMode}
            onTradeSelect={handleSelectTrade}
            showTrade={!walletDecides && isInvestmentWallet && !(isEdit && !isTradeMode)}
            disableNonTrade={editLockedTrade}
            error={categoryError ? t('personalEntry.pickCategoryError') : null}
            highlightError={categoryRingActive}
            gridRef={categoryGridRef}
            transitionEnabled={false}
          />
        </Sheet>
      )}

      {/* Borrow-loan picker Sheet (Thu + Đi vay) */}
      {showBorrowLoanRow && (
        <Sheet
          open={borrowLoanSheetOpen}
          onClose={() => setBorrowLoanSheetOpen(false)}
          title={t('loanManual.draw')}
        >
          <GroupedList>
            <button
              type="button"
              data-testid="borrow-loan-option-none"
              aria-current={!borrowLoanId ? 'true' : undefined}
              onClick={() => {
                setBorrowLoanId(null);
                setBorrowLoanSheetOpen(false);
              }}
              className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="text-base font-medium text-foreground">
                {t('loans.linkLoanNone')}
              </span>
              {!borrowLoanId && <Icon name="check" size={18} className="text-primary shrink-0" />}
            </button>
            {activeLoans.map((loan) => {
              const isSelected = borrowLoanId === loan.id;
              const leftToPayText = t('loans.leftToPayShort', {
                amount: formatMoney(loan.state.principalLeft, 'VND'),
              });
              return (
                <button
                  key={loan.id}
                  type="button"
                  data-testid={`borrow-loan-option-${loan.id}`}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => {
                    setBorrowLoanId(loan.id);
                    setBorrowLoanSheetOpen(false);
                  }}
                  className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="min-w-0 flex-1 flex flex-col">
                    <span className="text-base font-semibold text-foreground truncate">
                      {loan.name}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums truncate">
                      {loan.lender ? `${loan.lender} · ${leftToPayText}` : leftToPayText}
                    </span>
                  </span>
                  {isSelected && <Icon name="check" size={18} className="text-primary shrink-0" />}
                </button>
              );
            })}
          </GroupedList>
        </Sheet>
      )}

      {/* Wallet picker Sheet */}
      {(() => {
        const transferReceiveWallet = toWallet ?? selectedWallet;
        const canOfferFromLoans =
          isTransferFromPicker && transferReceiveWallet?.currency === 'VND';
        const canOfferToLoans = isTransferToPicker && fromWallet?.currency === 'VND';
        return (
          <WalletPickerSheet
            open={walletSheetTarget !== null}
            onClose={() => setWalletSheetTarget(null)}
            wallets={activeWallets}
            selectedId={
              walletSheetTarget === 'other'
                ? isLoanDisburseTransfer
                  ? null
                  : (otherWallet?.id ?? null)
                : (selectedWallet?.id ?? null)
            }
            onPick={handleWalletPick}
            loans={
              canOfferToLoans
                ? transferPickerLoans
                : canOfferFromLoans
                  ? transferPickerLoans
                  : undefined
            }
            onPickLoan={
              canOfferToLoans
                ? handlePickLoanFromTransfer
                : canOfferFromLoans
                  ? handlePickFromLoanTransfer
                  : undefined
            }
            onNewLoan={canOfferFromLoans ? handleNewLoanFromTransfer : undefined}
          />
        );
      })()}
      {canUseFx && selectedWallet && (
        <CurrencyRateSheet
          open={fx.sheet !== null}
          initialStep={fx.sheet ?? 'currency'}
          onClose={fx.closeSheet}
          targetCurrency={walletCurrency}
          rateProvider={fxRateProvider}
          currency={primaryCurrency}
          foreignMinor={isForeignEntry ? primaryMinor : null}
          amountText={primaryExpr}
          rate={fx.rate}
          rateMode={fx.rateMode}
          rateSource={fx.rateSource}
          lockedTargetTotal={fx.lockedTotal}
          onApply={handleApplyCurrencyRate}
        />
      )}
      {/* Asset picker Sheet */}
      <AssetPicker
        open={assetPickerOpen}
        onClose={() => setAssetPickerOpen(false)}
        finalFocusRef={quantityInputRef}
        assets={allAssets}
        value={assetId}
        walletId={selectedWallet?.id}
        onSelect={(asset) => {
          setAssetId(asset.id);
          setPickedAsset(asset);
          setServerOversellError(null);
          setValidationError(null);
          pendingAssetPickFocusRef.current = true;
          setKeypadOpen(false);
        }}
      />

      {reservationReview && <EntryReservationReview review={reservationReview} onClose={() => setReservationReview(null)} />}

      {/* Small-amount guard Modal */}
      <SmallAmountModal
        minor={smallAmountConfirm?.minor ?? null}
        onClose={() => setSmallAmountConfirm(null)}
        disabled={isSaving}
        onKeep={(minor) => {
          if (!smallAmountConfirm) return;
          const { target } = smallAmountConfirm;
          setSmallAmountConfirm(null);
          void handleSave(minor, { target, minor });
        }}
        onMultiply={(multiplied) => {
          if (!smallAmountConfirm) return;
          const { target } = smallAmountConfirm;
          if (target === 'secondary') {
            setSecondaryExpr(formatKeypadValue(multiplied, 'VND'));
          } else {
            setPrimaryExpr(formatKeypadValue(multiplied, 'VND'));
          }
          setSmallAmountConfirm(null);
          void handleSave(multiplied, { target, minor: multiplied });
        }}
      />

      <ForeignWalletModal
        confirm={foreignConfirm}
        onClose={() => setForeignConfirm(null)}
        disabled={isSaving}
        onSave={(minor) => {
          foreignConfirmedRef.current = true;
          setForeignConfirm(null);
          void handleSave(minor, { target: 'primary', minor });
        }}
        onChangeWallet={() => {
          setForeignConfirm(null);
          setWalletSheetTarget('single');
        }}
      />

      {/* Leave guard Modal */}
      <Modal
        open={leaveGuardOpen}
        onClose={handleLeaveGuardKeep}
        title={t('personalEntry.discardTitle')}
      >
        <div className="flex flex-col gap-4">
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              data-testid="leave-guard-discard"
              className="text-danger border border-danger/40 hover:bg-danger-soft hover:text-danger"
              onClick={() => {
                clearDraftTimer();
                if (isNewEntryForm) clearEntryDraft(currentDraftTab);
                setLeaveGuardOpen(false);
                goBack();
              }}
            >
              {t('personalEntry.discardConfirm')}
            </Button>
            <Button
              type="button"
              variant="primary"
              data-testid="leave-guard-keep"
              onClick={handleLeaveGuardKeep}
            >
              {t('personalEntry.discardKeepEditing')}
            </Button>
          </div>
        </div>
      </Modal>

      {isCaptureConfirm && captureItem && (
        <CaptureRawSheet
          itemId={captureItem.id}
          open={captureRawOpen}
          onClose={() => setCaptureRawOpen(false)}
        />
      )}
    </div>
  );
}
