import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  CURRENCIES,
  GENERAL_CATEGORY_KEY,
  isFixedExpenseKey,
  assetQuantityLabel,
  assetUnitText,
  fixedCategory,
  formatMoney,
  formatQuantity,
  isCurrencyCode,
  isLotAsset,
  parseQuantity,
  quantityInputDecimals,
  quickExpenseDescription,
  eventsForDate,
  type AssetView,
  type BudgetDraft,
  type ContractLoanPaymentInput,
  type ContractLoanPaymentPart,
  type ContractLoanPaymentSource,
  type CurrencyCode,
  type EntryInput,
  type EntryView,
  type EventMatch,
  type ListResponse,
  type RecurringDraft,
  type RecurringSchedule,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { currentMonthLocal, todayLocal } from '@cc/web-util/localDate';
import { useIsMousePointer } from '@cc/web-util/media';
import { Button } from '@cc/web-ui/components/Button';
import { ApiClientError } from '@cc/web-data-access/client';
import { fetchPairRate } from '@cc/web-data-access/exchangeRate';
import { useTripView } from '@cc/web-data-access/hooks';
import { useLedger } from '@cc/web-data-access/people';
import { QuickShareLinkError, useSaveQuickShare } from '@cc/web-data-access/quickShare';
import { useBudgetImpacts } from '@cc/web-data-access/budgets';
import {
  useLoan,
  useLoanPartDefaults,
  useLoans,
  useRecordLoanPayment,
} from '@cc/web-data-access/contractLoans';
import { useEvents } from '@cc/web-data-access/events';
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
import { InlineError, errorText, ownError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { cn } from '@cc/web-ui/lib/utils';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '../components/AmountField';
import { AssetPicker } from '../components/AssetPicker';
import { CategoryPicker } from '../components/CategoryPicker';
import { categoryIconName } from '../components/categoryIcon';
import { EntryDateRow, formatEntryDayLabel } from '../components/EntryDateRow';
import { draftTitle } from '../components/PlannedItemCard';
import { RepeatField, type RepeatValue } from '../components/RepeatField';
import { defaultMonthlySchedule, formatDayMonth } from '../lib/scheduleWords';
import {
  CaptureClue,
  CaptureRawSheet,
  isoToVnDateTime,
} from '../components/inbox/CaptureClue';
import {
  CurrencyRateSheet,
  type CurrencyRateProvider,
  type CurrencyRateResult,
} from '../components/CurrencyRateSheet';
import { FxRateStrip } from '../components/FxRateStrip';
import { useEntryFx } from './entry/useEntryFx';
import { useEntryFold } from '../components/entryFold';
import { FoldLine } from '../components/FoldLine';
import { runFoldTransition } from '../components/foldTransition';
import { DockedAmountKeypad, useLiveAnnouncer } from '../components/AmountKeypadDock';
import { SmallAmountModal } from '../components/SmallAmountModal';
import { ForeignWalletModal, type ForeignWalletConfirm } from '../components/ForeignWalletModal';
import { WalletIcon } from '../components/WalletIcon';
import { WalletPickerSheet } from '../components/WalletPickerSheet';
import { showUndo } from '../components/UndoSnackbarHost';
import {
  BudgetWarning,
  showBudgetSaved,
} from '../components/budgets/BudgetWarning';
import { EntryEventRow } from '../components/events/EntryEventRow';
import { EntryLoanRow } from '../components/loans/EntryLoanRow';
import { OutcomeSentence } from '../components/quickShare/OutcomeSentence';
import { SplitWithPeople } from '../components/quickShare/SplitWithPeople';
import { SplitFold } from '../components/quickShare/SplitFold';
import { useCategoryGuess } from '../components/quickShare/useCategoryGuess';
import { entriesForSave, useQuickSplit } from '../components/quickShare/useQuickSplit';
import {
  DanhMucSheet,
  NoteField,
  PayerSheet,
  SharedDetailsCard,
  TitleWithCategory,
  type DanhMucValue,
} from '../components/sharedExpense';
import { useBack } from '../lib/navHistory';

type FormEntryType = 'expense' | 'income';
type TabValue = FormEntryType | 'loan-debt';

/** Formats the one-line summary shown on the folded details row. */
export function formatDetailsFoldSummary({
  date,
  walletName,
  note,
  includeWallet,
  translate,
}: {
  date: string;
  walletName?: string | null;
  note: string;
  includeWallet: boolean;
  translate: ReturnType<typeof useT>;
}): string {
  const dayLabel = formatEntryDayLabel(date, translate);
  const trimmedNote = note.trim();
  const noteLabel = trimmedNote
    ? trimmedNote.length > 24
      ? `${trimmedNote.slice(0, 24)}…`
      : trimmedNote
    : translate('personalEntry.noNote');
  return [dayLabel, includeWallet ? walletName : null, noteLabel].filter(Boolean).join(' · ');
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
  if (rawTile === 'buy') return { tab: 'expense', type: 'expense', transfer: false, trade: true };
  if (rawTile === 'sell') return { tab: 'income', type: 'income', transfer: false, trade: true };
  if (rawType === 'loan-debt') return { tab: 'loan-debt', type: 'expense', transfer: false, trade: false };
  if (rawType === 'income') return { tab: 'income', type: 'income', transfer: false, trade: false };
  if (rawType === 'transfer') return { tab: 'expense', type: 'expense', transfer: true, trade: false };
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
  if (lastId && activeWallets.some((w) => w.id === lastId)) {
    return lastId;
  }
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

export function EntryPage(): JSX.Element {
  const t = useT();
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
  const { ledger, isLoading: ledgerLoading } = useLedger();
  const {
    view: directView,
    error: directViewError,
    isLoading: directViewLoading,
    refetch: refetchDirectView,
  } = useTripView(ledger?.tripId ?? '', 20_000, {
    stopAfterMs: 15 * 60_000,
  });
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
  const [activeTab, setActiveTab] = useState<TabValue>(initial.tab);
  const isLoanDebt = (!isEdit || isDirectEdit) && activeTab === 'loan-debt';
  // Reading group settings is what creates the "Cho vay" / "Đi vay" starters on a new account.
  const groupSettingsQuery = useGroupSettings({ enabled: isLoanDebt || isDirectEdit });
  const [entryType, setEntryType] = useState<FormEntryType>(initial.type);
  const [isTransferMode, setIsTransferMode] = useState<boolean>(initial.transfer);
  const [isTradeMode, setIsTradeMode] = useState<boolean>(initial.trade);
  const [walletId, setWalletId] = useState('');
  const [otherWalletId, setOtherWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [categoryPicked, setCategoryPicked] = useState(false);
  const [focusFirstChipPending, setFocusFirstChipPending] = useState(false);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [pickedAsset, setPickedAsset] = useState<AssetView | null>(null);
  const [quantityText, setQuantityText] = useState('');
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [serverOversellError, setServerOversellError] = useState<unknown>(null);
  const [primaryExpr, setPrimaryExpr] = useState('');
  const [secondaryExpr, setSecondaryExpr] = useState('');
  const [activeTransferField, setActiveTransferField] = useState<'primary' | 'secondary'>('primary');
  const [dateTime, setDateTime] = useState(() => nowDatetimeLocal());
  const [repeatValue, setRepeatValue] = useState<RepeatValue | null>(() => {
    if (!isRepeatPreset) return null;
    const initDate = nowDatetimeLocal().split('T')[0] || todayLocal();
    return {
      schedule: defaultMonthlySchedule(initDate),
      askMe: initial.trade && initial.type === 'expense',
    };
  });
  const [note, setNote] = useState('');
  const [loanNote, setLoanNote] = useState('');
  const [loanCategory, setLoanCategory] = useState<DanhMucValue>(null);
  const [loanDanhMucOpen, setLoanDanhMucOpen] = useState(false);
  const [loanPayerOpen, setLoanPayerOpen] = useState(false);
  const [loanTitleError, setLoanTitleError] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const tagsQuery = useTags({ enabled: isDirectEdit || tags.length > 0 });
  const [excludeFromReports, setExcludeFromReports] = useState(initial.transfer);
  const [excludeTouched, setExcludeTouched] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(!isEdit && !isPlannedConfirm);
  const [walletSheetTarget, setWalletSheetTarget] = useState<'single' | 'other' | null>(null);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [plannedAlreadyResolved, setPlannedAlreadyResolved] = useState(false);
  const [captureRawOpen, setCaptureRawOpen] = useState(false);
  const [restoredDismissedId, setRestoredDismissedId] = useState<string | null>(null);
  const fx = useEntryFx();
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
  const foldCategoryRef = useRef<HTMLButtonElement>(null);
  const detailsCardRef = useRef<HTMLDivElement>(null);
  const loanTitleInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusTargetRef = useRef<'category' | 'secondary' | 'asset' | 'quantity' | 'people' | 'save' | null>(null);
  const pendingFoldFocusRef = useRef<'fold-category' | 'category-grid' | 'asset' | 'details' | null>(null);
  const pendingAssetPickFocusRef = useRef(false);
  const pendingTabRef = useRef<TabValue | null>(null);
  const wasKeypadOpenBeforeGuardRef = useRef(false);
  const didAutoFocusRef = useRef(false);
  const isMousePointer = useIsMousePointer();
  const fold = useEntryFold({ enabled: !isMousePointer, isEdit: isEdit || isPlannedConfirm });
  const foldAmountOpen = fold.isOpen('amount');
  const foldCategoryOpen = fold.isOpen('category');
  const foldDetailsOpen = fold.isOpen('details');
  const runTransition = (update: () => void) => runFoldTransition(update, !isMousePointer);
  const effectiveKeypadOpen = !isMousePointer && keypadOpen;
  const { announce, announceSoon, region: liveRegion } = useLiveAnnouncer();

  useEffect(() => {
    if (!categoryRingActive) return;
    if (!foldCategoryOpen) {
      fold.open('category');
      return;
    }
    categoryGridRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [categoryRingActive, foldCategoryOpen, fold.open]);

  useEffect(() => {
    const target = pendingFoldFocusRef.current;
    if (!target) return;
    pendingFoldFocusRef.current = null;
    if (target === 'fold-category') {
      foldCategoryRef.current?.focus();
    } else if (target === 'asset') {
      assetRowRef.current?.focus();
      assetRowRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'category-grid') {
      const grid = categoryGridRef.current;
      const preferred =
        grid?.querySelector<HTMLElement>('button[aria-pressed="true"]:not([disabled])') ??
        grid?.querySelector<HTMLElement>('button:not([disabled])');
      preferred?.focus();
      preferred?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'details') {
      detailsCardRef.current?.querySelector<HTMLElement>('[data-testid="entry-date-value"]')?.focus();
    }
  }, [foldCategoryOpen, foldDetailsOpen, isTransferMode, isTradeMode]);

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
      const firstTile = categoryGridRef.current?.querySelector<HTMLElement>('button:not([disabled])');
      firstTile?.focus();
      firstTile?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'secondary') {
      secondaryButtonRef.current?.focus();
    } else if (target === 'asset') {
      assetRowRef.current?.focus();
      assetRowRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'quantity') {
      quantityInputRef.current?.focus();
      quantityInputRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (target === 'people') {
      setFocusFirstChipPending(true);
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
  useEffect(() => {
    if (isEdit || isPlannedConfirm) return;
    if (typeParam === 'loan-debt') {
      setActiveTab((prev) => (prev === 'loan-debt' ? prev : 'loan-debt'));
    } else if (typeParam === 'income') {
      setActiveTab((prev) => (prev === 'income' ? prev : 'income'));
      setEntryType((prev) => (prev === 'income' ? prev : 'income'));
    } else if (typeParam === 'expense') {
      setActiveTab((prev) => (prev === 'expense' ? prev : 'expense'));
      setEntryType((prev) => (prev === 'expense' ? prev : 'expense'));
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
    if (defWallet && defWallet.kind !== 'investment') {
      setIsTradeMode(false);
    }
    setWalletDefaultsApplied(true);
  }, [isEdit, isPlannedConfirm, walletDefaultsApplied, activeWallets, searchParams]);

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
    if (entry.excludeFromReports !== isTransfer) {
      setShowMore(true);
    }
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
      setActiveTab('expense');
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
    if (Boolean(d.excludeFromReports) !== (d.type === 'transfer')) {
      setShowMore(true);
    }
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
      setActiveTab('expense');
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
    if (Boolean(d.excludeFromReports) !== (d.type === 'transfer')) {
      setShowMore(true);
    }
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
    const nextType: FormEntryType = d.type === 'income' ? 'income' : 'expense';
    const resolvedWalletId =
      d.walletId && allWallets.some((w) => w.id === d.walletId)
        ? d.walletId
        : pickDefaultWallet(activeWallets);
    const resolvedWallet = allWallets.find((w) => w.id === resolvedWalletId);
    const wCurrency: CurrencyCode = resolvedWallet?.currency ?? 'VND';
    const foreignToWallet = Boolean(
      d.currency && resolvedWallet && d.currency !== resolvedWallet.currency,
    );

    setIsTradeMode(false);
    setIsTransferMode(false);
    setEntryType(nextType);
    setActiveTab(nextType);
    setWalletId(resolvedWalletId);
    setCategoryId(d.categoryId ?? null);
    setCategoryPicked(Boolean(d.categoryId));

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
    if (isLoanDebt) {
      const current = vndWallets.find((w) => w.id === walletId);
      if (current) return current;
      return vndWallets.find((w) => w.isDefault) ?? vndWallets[0];
    }
    return activeWallets.find((w) => w.id === walletId) ?? activeWallets[0];
  }, [isEdit, isPlannedConfirm, isLoanDebt, allWallets, activeWallets, vndWallets, walletId]);
  const otherWallet = useMemo(
    () =>
      isEdit || isPlannedConfirm
        ? allWallets.find((w) => w.id === otherWalletId)
        : (activeWallets.find((w) => w.id === otherWalletId) ??
          activeWallets.find((w) => w.id !== selectedWallet?.id)),
    [isEdit, isPlannedConfirm, allWallets, activeWallets, otherWalletId, selectedWallet?.id],
  );

  const isInvestmentWallet = selectedWallet?.kind === 'investment';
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
    if (!isEdit || !entry || !isTradeMode || quantityInitializedRef.current) return;
    if (entry.quantity == null || !selectedAsset) return;
    setQuantityText(formatQuantity(entry.quantity, quantityInputDecimals(selectedAsset)));
    quantityInitializedRef.current = true;
  }, [isEdit, entry, isTradeMode, selectedAsset]);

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

  useEffect(() => {
    if (hasArchivedWallet) {
      fold.open('details');
    }
  }, [hasArchivedWallet, fold.open]);

  const isDiffCurrencyTransfer =
    isTransferMode &&
    Boolean(fromWallet && toWallet && fromWallet.currency !== toWallet.currency);

  const canUseFx =
    !isTransferMode &&
    !isTradeMode &&
    !isLoanDebt &&
    !isRuleEdit &&
    !isDirectEdit &&
    !(isPlannedConfirm && !isCaptureConfirm) &&
    repeatValue === null;

  const walletCurrency: CurrencyCode = isLoanDebt ? 'VND' : (selectedWallet?.currency ?? 'VND');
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
    !isEdit && !isPlannedConfirm && !isLoanDebt && !isTransferMode && !isTradeMode;
  const dismissedMatchDate = dateTime.split('T')[0] || todayLocal();
  const dismissedMatchQuery = useDismissedMatch(
    isPlainNewEntry && primaryMinor !== null && primaryMinor > 0
      ? { amount: primaryMinor, currency: primaryCurrency, at: dismissedMatchDate }
      : null,
    { enabled: isPlainNewEntry && primaryMinor !== null && primaryMinor > 0 },
  );
  const dismissedMatchItem =
    dismissedMatchQuery.data?.item &&
    dismissedMatchQuery.data.item.id !== restoredDismissedId
      ? dismissedMatchQuery.data.item
      : null;

  const isBuyMode = isTradeMode && entryType === 'expense';
  const isSellMode = isTradeMode && entryType === 'income';
  const canRepeat = !isLoanDebt && !isSellMode && !isPlannedConfirm && (!isEdit || isRuleEdit);
  const isRecurringSave = canRepeat && (isRuleEdit || repeatValue !== null);

  const canShareChi =
    !isRuleEdit &&
    !repeatValue &&
    !isForeignEntry &&
    activeTab === 'expense' &&
    !isTransferMode &&
    !isTradeMode &&
    selectedWallet?.currency === 'VND' &&
    Boolean(ledger && directView);

  const quickSplit = useQuickSplit({
    view: directView ?? null,
    me: ledger?.ownerPid ?? null,
    kind: isLoanDebt ? 'loan' : 'shared',
    amount: primaryMinor,
  });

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

    setActiveTab(isLoan ? 'loan-debt' : 'expense');
    setEntryType('expense');
    setIsTransferMode(false);
    setIsTradeMode(false);

    const defVndId = (vndWallets.find((w) => w.isDefault) ?? vndWallets[0])?.id ?? '';
    setWalletId(link?.walletId ?? defVndId);

    const fallbackGroupCatId =
      (categoriesQuery.data?.categories ?? []).find((c) => c.type === 'expense' && c.name === 'Nhóm')?.id ??
      (categoriesQuery.data?.categories ?? []).find((c) => c.type === 'expense' && c.systemKey === 'general')?.id ??
      (categoriesQuery.data?.categories ?? []).find((c) => c.type === 'expense' && !c.hidden)?.id ??
      null;
    const resolvedCatId =
      link?.categoryId ??
      groupSettingsQuery.data?.settings.defaultGroupCategoryId ??
      fallbackGroupCatId;
    setCategoryId(isLoan ? null : resolvedCatId);
    setCategoryPicked(!isLoan && Boolean(resolvedCatId));

    setPrimaryExpr(formatKeypadValue(directExpense.amount, 'VND'));
    setDateTime(`${directExpense.spentOn}T00:00`);
    setNote(directExpense.description);
    setLoanNote(isLoan ? (directExpense.note ?? '') : '');
    setLoanTitleError(null);
    if (isLoan) {
      if (directExpense.categoryKey) {
        setLoanCategory({ kind: 'fixed', key: directExpense.categoryKey });
      } else if (link?.categoryId) {
        const cats = categoriesQuery.data?.categories ?? [];
        const linkCat = cats.find((c) => c.id === link.categoryId);
        const isAutomaticLoanCat =
          linkCat?.systemKey === 'lend' ||
          linkCat?.systemKey === 'borrow' ||
          link.categoryId.endsWith(':lend') ||
          link.categoryId.endsWith(':borrow');
        if (isAutomaticLoanCat) {
          setLoanCategory(null);
        } else if (linkCat?.systemKey) {
          setLoanCategory({ kind: 'fixed', key: linkCat.systemKey });
        } else {
          setLoanCategory({ kind: 'personal', id: link.categoryId });
        }
      } else {
        setLoanCategory(null);
      }
    } else {
      setLoanCategory(null);
    }
    setTags(link?.tagIds ?? []);
    setExcludeFromReports(link?.excludeFromReports ?? false);
    setExcludeTouched(true);
    if (link?.excludeFromReports) {
      setShowMore(true);
    }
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

  // A category list loaded before group settings created the loan starters lacks them: load it again once.
  const loanStartersRefetchedRef = useRef(false);
  useEffect(() => {
    if (!isLoanDebt || !groupSettingsQuery.isSuccess || !categoriesQuery.data) return;
    if (lendCategory && borrowCategory) return;
    if (loanStartersRefetchedRef.current) return;
    loanStartersRefetchedRef.current = true;
    void categoriesQuery.refetch();
  }, [isLoanDebt, groupSettingsQuery.isSuccess, categoriesQuery, lendCategory, borrowCategory]);

  // ✓ on Vay/Nợ with nobody chosen: focus the first "Với ai?" chip as soon as the chips are on screen.
  useEffect(() => {
    if (!focusFirstChipPending) return;
    const firstChip = document.querySelector<HTMLButtonElement>('[data-testid="entry-people"] button');
    if (!firstChip) return;
    firstChip.focus();
    setFocusFirstChipPending(false);
  });

  const quickSplitNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of quickSplit.people) {
      map.set(p.id, p.id === ledger?.ownerPid ? t('entry.me') : p.name);
    }
    return map;
  }, [quickSplit.people, ledger?.ownerPid, t]);

  const chosenPersonNames = useMemo(() => {
    if (!canShareChi || quickSplit.chosen.size === 0) return [];
    const byId = new Map(quickSplit.people.map((p) => [p.id, p.name]));
    const names: string[] = [];
    for (const pid of quickSplit.chosen) {
      if (pid === ledger?.ownerPid) continue;
      const name = byId.get(pid);
      if (name) names.push(name);
    }
    return names;
  }, [canShareChi, quickSplit.chosen, quickSplit.people, ledger?.ownerPid]);

  const guessEnabled =
    !isEdit &&
    !isPlannedConfirm &&
    activeTab === 'expense' &&
    !isTransferMode &&
    !isTradeMode &&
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

  const effectiveCategoryId = categoryId ?? guessedCategoryId;
  const activeGuessedId = !categoryPicked && !categoryId ? guessedCategoryId : null;

  const supportsEventTags = !isTransferMode && !isTradeMode;
  const entryDate = dateTime.split('T')[0] || todayLocal();

  // Contract loan payment row (expense tab only, never on Vay/nợ, transfer, trade, edit, or planned confirm)
  const urlLoanId = !isEdit && !isPlannedConfirm ? searchParams.get('loan') : null;
  const rawUrlLoanPart = !isEdit && !isPlannedConfirm ? searchParams.get('part') : null;
  const initialLoanPart: ContractLoanPaymentPart =
    rawUrlLoanPart === 'interest' ? 'interest' : rawUrlLoanPart === 'fee' ? 'fee' : 'principal';
  const [contractLoanId, setContractLoanId] = useState<string | null>(urlLoanId || null);
  const [contractLoanPart, setContractLoanPart] = useState<ContractLoanPaymentPart>(initialLoanPart);
  const [contractLoanSource, setContractLoanSource] =
    useState<ContractLoanPaymentSource>('wallet');
  const appliedLoanPartKeyRef = useRef<string | null>(null);
  const appliedLoanWalletRef = useRef<string | null>(null);
  const appliedLoanSourceRef = useRef<string | null>(null);

  const supportsContractLoan =
    !isEdit &&
    !isPlannedConfirm &&
    !isLoanDebt &&
    !isTransferMode &&
    !isTradeMode &&
    activeTab === 'expense' &&
    entryType === 'expense';
  const loansQuery = useLoans({ enabled: supportsContractLoan });
  const activeLoans = useMemo(
    () => (loansQuery.data?.loans ?? []).filter((l) => !l.archivedAt),
    [loansQuery.data?.loans],
  );
  const selectedContractLoan = useMemo(
    () =>
      supportsContractLoan && contractLoanId
        ? (activeLoans.find((l) => l.id === contractLoanId) ?? null)
        : null,
    [supportsContractLoan, contractLoanId, activeLoans],
  );
  const isContractLoanActive = supportsContractLoan && Boolean(selectedContractLoan);
  const isContractLoanOtherPayer = isContractLoanActive && contractLoanSource === 'other';
  const loanDetailQuery = useLoan(selectedContractLoan?.id ?? null, {
    enabled: isContractLoanActive,
  });
  const loanPartDefaultsQuery = useLoanPartDefaults(selectedContractLoan?.id ?? null, {
    enabled: isContractLoanActive,
  });
  const recordLoanPayment = useRecordLoanPayment(selectedContractLoan?.id ?? '');
  const contractLoanInterestEstimate = useMemo(() => {
    if (!isContractLoanActive) return null;
    const st = loanDetailQuery.data?.loan.state ?? selectedContractLoan?.state ?? null;
    if (!st) return null;
    if (st.nextInterestEstimate > 0) return st.nextInterestEstimate;
    if (st.interestAccrued > 0) return st.interestAccrued;
    return null;
  }, [isContractLoanActive, loanDetailQuery.data?.loan.state, selectedContractLoan?.state]);

  useEffect(() => {
    if (!isContractLoanActive || !selectedContractLoan || !walletDefaultsApplied) return;
    if (appliedLoanWalletRef.current === selectedContractLoan.id) return;
    appliedLoanWalletRef.current = selectedContractLoan.id;
    if (
      selectedContractLoan.fundWalletId &&
      activeWallets.some((w) => w.id === selectedContractLoan.fundWalletId)
    ) {
      setWalletId(selectedContractLoan.fundWalletId);
    }
  }, [isContractLoanActive, selectedContractLoan, walletDefaultsApplied, activeWallets]);

  useEffect(() => {
    if (!isContractLoanActive || !selectedContractLoan) return;
    if (appliedLoanSourceRef.current === selectedContractLoan.id) return;
    appliedLoanSourceRef.current = selectedContractLoan.id;
    setContractLoanSource(selectedContractLoan.paidBy === 'other' ? 'other' : 'wallet');
  }, [isContractLoanActive, selectedContractLoan]);

  useEffect(() => {
    if (!isContractLoanActive || !selectedContractLoan || !loanPartDefaultsQuery.data) return;
    const key = `${selectedContractLoan.id}:${contractLoanPart}`;
    if (appliedLoanPartKeyRef.current === key) return;
    appliedLoanPartKeyRef.current = key;
    const partDef = loanPartDefaultsQuery.data[contractLoanPart];
    if (!partDef) return;
    setCategoryId(partDef.categoryId);
    setCategoryPicked(Boolean(partDef.categoryId));
    setExcludeFromReports(partDef.excludeFromReports);
    setExcludeTouched(true);
    setTags(partDef.tags);
  }, [isContractLoanActive, selectedContractLoan, contractLoanPart, loanPartDefaultsQuery.data]);

  const handleSelectContractLoan = (nextLoanId: string | null) => {
    setContractLoanId(nextLoanId);
    if (!nextLoanId) {
      setContractLoanSource('wallet');
      appliedLoanPartKeyRef.current = null;
      appliedLoanWalletRef.current = null;
      appliedLoanSourceRef.current = null;
    }
  };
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
    if (canShareChi && quickSplit.chosen.size > 0 && ledger?.ownerPid) {
      if (!quickSplit.result?.ok) return 0;
      return (
        quickSplit.result.shares.find((s) => s.participantId === ledger.ownerPid)?.amount ?? 0
      );
    }
    return walletMinor;
  }, [isForeignEntry, fxWalletMinor, primaryMinor, canShareChi, quickSplit.chosen.size, quickSplit.result, ledger?.ownerPid]);

  const budgetDraft = useMemo<BudgetDraft | null>(() => {
    if (
      isRuleEdit ||
      isLoanDebt ||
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
    isLoanDebt,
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
      canShareChi &&
      quickSplit.chosen.size > 0 &&
      ledger?.ownerPid &&
      primaryMinor !== null &&
      primaryMinor > 0
        ? Math.round((budgetDraft.amount * multiplied) / primaryMinor)
        : multiplied;
    return { ...budgetDraft, amount };
  }, [
    budgetDraft,
    smallAmountConfirm,
    canShareChi,
    quickSplit.chosen.size,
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
    if (categoryRingTimerRef.current) clearTimeout(categoryRingTimerRef.current);
    categoryRingTimerRef.current = setTimeout(() => {
      setCategoryRingActive(false);
      categoryRingTimerRef.current = null;
    }, 1500);
  };

  const handleTabChange = (next: TabValue) => {
    const currentTab = isEdit && !isDirectEdit ? entryType : activeTab;
    // Radix Tabs fires onValueChange on mousedown and again on focus if value has not updated yet
    // (because document.startViewTransition runs its callback asynchronously on the next frame).
    if (next === currentTab || next === pendingTabRef.current) return;
    if (next === 'loan-debt') {
      if (isEdit && !isDirectEdit) return;
      pendingTabRef.current = next;
      runTransition(() => {
        pendingTabRef.current = null;
        setActiveTab('loan-debt');
        setIsTransferMode(false);
        setIsTradeMode(false);
        fx.reset();
        setActiveTransferField('primary');
        setValidationError(null);
        setLoanTitleError(null);
        clearCategoryError();
        const params = new URLSearchParams(searchParams);
        params.set('type', 'loan-debt');
        setSearchParams(params, { replace: true });
      });
      return;
    }
    if (isEdit && (isTransferMode || isTradeMode)) return;
    pendingTabRef.current = next;
    runTransition(() => {
      pendingTabRef.current = null;
      setActiveTab(next);
      setEntryType(next);
      setIsTransferMode(false);
      setIsTradeMode(false);
      setActiveTransferField('primary');
      setCategoryId(null);
      setCategoryPicked(false);
      setServerOversellError(null);
      setValidationError(null);
      setLoanTitleError(null);
      clearCategoryError();
      if (!excludeTouched) {
        setExcludeFromReports(false);
      }
      if (!fold.isOpen('amount')) {
        fold.open('category');
      }
      if (!isEdit && activeTab === 'loan-debt') {
        // Coming back from Vay/Nợ on a new entry: reopen keypad only if amount is still open (R4).
        if (isMousePointer) {
          didAutoFocusRef.current = false;
        } else if (fold.isOpen('amount')) {
          setKeypadOpen(true);
        }
      }
      if (!isEdit) {
        const params = new URLSearchParams(searchParams);
        params.set('type', next);
        setSearchParams(params, { replace: true });
      }
    });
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

  const handleSelectTransfer = () => {
    if (isEdit && isTradeMode) return;
    if (!isMousePointer) pendingFoldFocusRef.current = 'fold-category';
    runTransition(() => {
      setIsTransferMode(true);
      setIsTradeMode(false);
      fx.reset();
      setCategoryId(null);
      setCategoryPicked(false);
      setServerOversellError(null);
      setValidationError(null);
      setLoanTitleError(null);
      clearCategoryError();
      if (!excludeTouched) {
        setExcludeFromReports(true);
      }
      foldOpenAmountIfValid();
      fold.finish('category');
    });
  };

  const handleSelectCategory = (cid: string) => {
    if (isEdit && isTradeMode) return;
    if (!isMousePointer) pendingFoldFocusRef.current = 'fold-category';
    runTransition(() => {
      setIsTransferMode(false);
      setIsTradeMode(false);
      setActiveTransferField('primary');
      setCategoryId(cid);
      setCategoryPicked(true);
      setServerOversellError(null);
      setValidationError(null);
      setLoanTitleError(null);
      clearCategoryError();
      if (!excludeTouched) {
        setExcludeFromReports(false);
      }
      foldOpenAmountIfValid();
      fold.finish('category');
    });
  };

  const handleSelectTrade = () => {
    if (!isMousePointer) pendingFoldFocusRef.current = 'asset';
    runTransition(() => {
      setIsTradeMode(true);
      setIsTransferMode(false);
      fx.reset();
      setActiveTransferField('primary');
      setCategoryId(null);
      setCategoryPicked(false);
      setServerOversellError(null);
      setValidationError(null);
      setLoanTitleError(null);
      clearCategoryError();
      foldOpenAmountIfValid();
      fold.finish('category');
    });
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
    if (isLoanDebt) {
      // Nobody picked yet: the next step is choosing a person, so focus the first chip once the chips appear
      // (they render after the keypad has folded away).
      if (quickSplit.chosen.size === 0) {
        setFocusFirstChipPending(true);
      } else {
        saveBarRef.current?.querySelector<HTMLButtonElement>('[data-testid="entry-save-btn"]')?.focus();
      }
      return;
    }
    if (!isTransferMode && !categoryId) {
      const firstTile = categoryGridRef.current?.querySelector<HTMLElement>('button:not([disabled])');
      firstTile?.focus();
      firstTile?.scrollIntoView?.({ block: 'nearest' });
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
    if (isTradeMode) {
      if (!assetId) {
        pendingFocusTargetRef.current = 'asset';
      } else if (!quantityText.trim()) {
        pendingFocusTargetRef.current = 'quantity';
      } else {
        pendingFocusTargetRef.current = 'save';
      }
    } else if (!isLoanDebt && !isTransferMode && !isContractLoanOtherPayer && !categoryId) {
      pendingFocusTargetRef.current = 'category';
    } else if (isLoanDebt && quickSplit.chosen.size === 0) {
      pendingFocusTargetRef.current = 'people';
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
    const hasCategoryChoice = Boolean(
      categoryId || isTransferMode || isTradeMode || isLoanDebt || isContractLoanOtherPayer,
    );
    runTransition(() => {
      if (willFold) {
        fold.finish('amount');
        if (hasCategoryChoice) {
          fold.finish('category');
        }
      }
      setKeypadOpen(false);
    });
  };

  const handleKeypadDone = (minor: number) => {
    const formatted = formatKeypadValue(minor, activeCurrency);
    if (formatted !== activeExpr) {
      setActiveExpr(formatted);
    }
    finishAmountOrClose(minor, true);
  };

  const handleKeypadEscape = () => {
    const hasValidAmount = activeMinor !== null && activeMinor > 0 && !isWaitingForSecondary();
    runTransition(() => {
      if (hasValidAmount && !isLoanDebt) {
        fold.open('category');
      }
      setKeypadOpen(false);
    });
    (activeIsSecondary ? secondaryButtonRef : primaryButtonRef).current?.focus();
  };

  const isSaving =
    createEntry.isPending ||
    updateEntry.isPending ||
    quickShare.isSaving ||
    createRule.isPending ||
    updateRule.isPending ||
    confirmPlanned.isPending ||
    recordLoanPayment.isPending;

  const handleRetryQuickShareLink = async () => {
    if (isSaving || savingRef.current) return;
    savingRef.current = true;
    setValidationError(null);
    try {
      await quickShare.retryLink();
      const lastSaved = lastQuickShareMetaRef.current;
      if (lastSaved) {
        if (lastSaved.walletId) writeLastWallet(lastSaved.walletId);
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

  const handleSave = async (
    doneMinor: number,
    confirmedOverride?: { target: 'primary' | 'secondary'; minor: number },
  ) => {
    if (isSaving || savingRef.current || hasArchivedWallet) return;
    setValidationError(null);

    const [rawDate, rawTime] = dateTime.split('T');
    const date = rawDate || todayLocal();
    const time = rawTime ? rawTime.slice(0, 5) : null;

    let input: EntryInput | null = null;
    let ruleDraft: RecurringDraft | null = null;
    let lastUsedWalletId: string | null;
    let savedMessage: string;

    const isMultipliedPrimary =
      confirmedOverride?.target === 'primary' &&
      smallAmountConfirm?.target === 'primary' &&
      confirmedOverride.minor === smallAmountConfirm.minor * 1000;
    const savedBudgetImpact =
      !isLoanDebt && !isTransferMode && !isTradeMode && entryType === 'expense' && !excludeFromReports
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

    if (isLoanDebt) {
      if (!ledger || quickSplit.chosen.size === 0) return;
      if (quickSplit.result && !quickSplit.result.ok) return;
      setLoanTitleError(null);
      const amountToSave =
        confirmedOverride?.target === 'primary' ? confirmedOverride.minor : doneMinor;
      if (!confirmedOverride && amountToSave >= 1 && amountToSave <= 999) {
        setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
        return;
      }

      let linkCategoryId: string | null = null;
      let expenseCategoryKey: string | null = null;
      if (loanCategory !== null) {
        if (loanCategory.kind === 'fixed') {
          expenseCategoryKey = loanCategory.key;
          const cats = categoriesQuery.data?.categories ?? [];
          const matched =
            cats.find((c) => c.systemKey === loanCategory.key) ??
            cats.find((c) => c.id.endsWith(`:${loanCategory.key}`)) ??
            null;
          linkCategoryId = matched?.id ?? null;
        } else {
          expenseCategoryKey = null;
          linkCategoryId = loanCategory.id;
        }
      } else {
        let autoLoanCategory = quickSplit.flipped ? borrowCategory : lendCategory;
        if (!autoLoanCategory) {
          // Saved before the starters reached this page: make sure they exist, then read the list again.
          await groupSettingsQuery.refetch();
          const fresh = await categoriesQuery.refetch();
          const key = quickSplit.flipped ? 'borrow' : 'lend';
          const suffix = `:${key}`;
          const type = quickSplit.flipped ? 'income' : 'expense';
          autoLoanCategory =
            fresh.data?.categories.find(
              (c) => c.type === type && !c.hidden && (c.systemKey === key || c.id.endsWith(suffix)),
            ) ?? null;
        }
        linkCategoryId = autoLoanCategory?.id ?? null;
      }

      // An empty title falls back to the danh mục, else Cho vay / Đi vay, as before #140: a quick loan stays 3 taps.
      const fallbackTitle =
        loanCategoryMeta.name ||
        (quickSplit.flipped ? borrowCategory?.name || 'Đi vay' : lendCategory?.name || 'Cho vay');
      const description = (note.trim() || fallbackTitle).slice(0, 80);
      const trimmedLoanNote = loanNote.trim();
      const loanWalletId = selectedWallet?.id ?? null;
      const loanSavedMessage = t('personalEntry.saved');
      lastQuickShareMetaRef.current = { walletId: loanWalletId, savedMessage: loanSavedMessage };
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
            amount: amountToSave,
            spentOn: date,
            payerId: quickSplit.payerId,
            mode: quickSplit.mode,
            entries: entriesForSave(quickSplit),
            categoryKey: expenseCategoryKey,
            note: trimmedLoanNote ? trimmedLoanNote : null,
          },
          link: {
            intent: 'loan',
            categoryId: linkCategoryId,
            walletId: loanWalletId,
            tagIds: resolvedShareTagIds,
            excludeFromReports,
          },
        });
        if (loanWalletId) writeLastWallet(loanWalletId);
        showUndo({
          message: loanSavedMessage,
          actionLabel: t('common.close'),
          onAction: () => {},
        });
        goBack();
      } catch (err) {
        setValidationError(err);
      } finally {
        savingRef.current = false;
      }
      return;
    }

    if (isContractLoanActive && selectedContractLoan) {
      const amountToSave =
        confirmedOverride?.target === 'primary' ? confirmedOverride.minor : doneMinor;
      if (amountToSave <= 0) return;

      if (contractLoanSource === 'wallet') {
        if (!selectedWallet) return;
        if (!effectiveCategoryId) {
          triggerCategoryError();
          return;
        }
        if (
          !confirmedOverride &&
          selectedWallet.currency === 'VND' &&
          amountToSave >= 1 &&
          amountToSave <= 999
        ) {
          setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
          return;
        }
      } else if (!confirmedOverride && amountToSave >= 1 && amountToSave <= 999) {
        setSmallAmountConfirm({ minor: amountToSave, target: 'primary' });
        return;
      }

      const paymentInput: ContractLoanPaymentInput = {
        part: contractLoanPart,
        amount: amountToSave,
        date,
        source: contractLoanSource,
        ...(contractLoanSource === 'wallet'
          ? {
              walletId: selectedWallet!.id,
              categoryId: effectiveCategoryId!,
              excludeFromReports,
              tags,
            }
          : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      };

      savingRef.current = true;
      try {
        await recordLoanPayment.mutateAsync(paymentInput);
        if (contractLoanSource === 'wallet' && selectedWallet) {
          writeLastWallet(selectedWallet.id);
        }
        showUndo({
          message: t('loans.entrySavedSnack'),
          actionLabel: t('common.close'),
          onAction: () => {},
        });
        goBack();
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
          tags: isRuleEdit ? tags : [],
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
          ...(isEdit || isPlannedConfirm ? { tags } : {}),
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
          tags: isRuleEdit ? tags : [],
          note: note.trim() ? note.trim() : null,
        };
        lastUsedWalletId = selectedWallet.id;
        savedMessage = t('recurring.toastRuleCreated');
      } else {
        input = {
          type: entryType === 'expense' ? 'buy' : 'sell',
          walletId: selectedWallet.id,
          assetId: selectedAsset.id,
          quantity: parsedQuantity!,
          amount: amountToSave,
          date,
          time,
          note: note.trim() ? note.trim() : null,
          ...(isEdit || isPlannedConfirm ? { tags } : {}),
        };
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
      if (!effectiveCategoryId) {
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
      if (!confirmedOverride && !isForeignEntry && selectedWallet.currency === 'VND' && amountToSave >= 1 && amountToSave <= 999) {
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

      const categoryName =
        categoriesQuery.data?.categories.find((c) => c.id === effectiveCategoryId)?.name ?? '';
      savedMessage = t(
        entryType === 'expense' ? 'personalEntry.savedExpense' : 'personalEntry.savedIncome',
        {
          amount: formatMoney(amountToSave, selectedWallet.currency),
          category: categoryName,
        },
      );

      if (canShareChi && quickSplit.chosen.size > 0 && ledger) {
        if (quickSplit.result && !quickSplit.result.ok) return;
        const description = quickExpenseDescription({ note, fallback: categoryName });
        // A fixed expense danh mục becomes the group's too (#140); a custom one stays personal.
        const pickedSystemKey =
          categoriesQuery.data?.categories.find((c) => c.id === effectiveCategoryId)?.systemKey ?? null;
        const shareCategoryKey =
          pickedSystemKey && isFixedExpenseKey(pickedSystemKey) ? pickedSystemKey : null;
        lastQuickShareMetaRef.current = { walletId: selectedWallet.id, savedMessage };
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
              intent: isDirectEdit ? (directGroupRow?.link?.intent ?? 'shared') : 'shared',
              categoryId: effectiveCategoryId,
              walletId: selectedWallet.id,
              tagIds: resolvedShareTagIds,
              excludeFromReports,
            },
          });
          if (isEdit && !isDirectEdit && id) {
            await deleteEntry.mutateAsync(id);
          }
          writeLastWallet(selectedWallet.id);
          showBudgetSaved({
            impact: savedBudgetImpact,
            currency: selectedWallet.currency,
            fallbackMessage: isEdit ? t('personalEntry.saved') : savedMessage,
            t,
            navigate,
          });
          goBack();
        } catch (err) {
          setValidationError(err);
        } finally {
          savingRef.current = false;
        }
        return;
      }

      const tagNameById = new Map((tagsQuery.data?.tags ?? []).map((tg) => [tg.id, tg.name]));
      const baseEntryTags = isDirectEdit
        ? tags.map((tid) => tagNameById.get(tid)).filter((n): n is string => Boolean(n))
        : isEdit || isPlannedConfirm
          ? tags
          : [];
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
          if (lastUsedWalletId) writeLastWallet(lastUsedWalletId);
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
      if (isPlannedConfirm && (plannedItem || captureItem)) {
        const targetId = plannedItem?.id ?? captureItem!.id;
        await confirmPlanned.mutateAsync({
          id: targetId,
          input: { entry: input },
        });
        if (lastUsedWalletId) writeLastWallet(lastUsedWalletId);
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
        if (lastUsedWalletId) writeLastWallet(lastUsedWalletId);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: t('personalEntry.saved'),
          t,
          navigate,
        });
      } else if (isEdit && id) {
        await updateEntry.mutateAsync({ id, input });
        if (lastUsedWalletId) writeLastWallet(lastUsedWalletId);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: t('personalEntry.saved'),
          t,
          navigate,
        });
      } else {
        const created = await createEntry.mutateAsync(input);
        const createdId = created?.entries?.[0]?.id;
        if (lastUsedWalletId) writeLastWallet(lastUsedWalletId);
        showBudgetSaved({
          impact: savedBudgetImpact,
          currency: savedBudgetCurrency,
          fallbackMessage: savedMessage,
          t,
          navigate,
          undo: () => {
            if (createdId) {
              deleteEntry.mutate(createdId);
            }
          },
        });
      }
      goBack();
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
      if (isPlannedConfirm && (code === 'ALREADY_RESOLVED' || status === 409)) {
        setPlannedAlreadyResolved(true);
      } else if (code === 'OVERSELL') {
        setServerOversellError(err);
      } else {
        setValidationError(err);
      }
    } finally {
      savingRef.current = false;
    }
  };

  const hasUnsavedAmount =
    !isEdit &&
    !isPlannedConfirm &&
    (primaryExpr.trim().length > 0 ||
      (isDiffCurrencyTransfer && secondaryExpr.trim().length > 0) ||
      (isTradeMode && quantityText.trim().length > 0) ||
      quickSplit.isDirty ||
      (isLoanDebt && (note.trim().length > 0 || loanNote.trim().length > 0)));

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

  const loanCategoryMeta = useMemo(() => {
    const defaultIcon = fixedCategory(GENERAL_CATEGORY_KEY)?.icon ?? 'tag';
    if (!loanCategory) {
      return { icon: defaultIcon, label: t('sharedExpense.pickCategory'), name: null as string | null };
    }
    if (loanCategory.kind === 'fixed') {
      const fc = fixedCategory(loanCategory.key);
      return {
        icon: fc?.icon ?? defaultIcon,
        label: fc?.name ?? t('sharedExpense.pickCategory'),
        name: fc?.name ?? null,
      };
    }
    const pc = (categoriesQuery.data?.categories ?? []).find((c) => c.id === loanCategory.id);
    return {
      icon: pc?.icon ?? defaultIcon,
      label: pc?.name ?? t('sharedExpense.pickCategory'),
      name: pc?.name ?? null,
    };
  }, [loanCategory, categoriesQuery.data?.categories, t]);

  const loanPayerPeople = useMemo(() => {
    const meId = ledger?.ownerPid ?? null;
    return quickSplit.people.filter(
      (p) => p.id === meId || (quickSplit.chosen.size === 1 && quickSplit.chosen.has(p.id)),
    );
  }, [quickSplit.people, quickSplit.chosen, ledger?.ownerPid]);

  const loanPayerName = useMemo(() => {
    const person = quickSplit.people.find((p) => p.id === quickSplit.payerId);
    if (!person) return t('entry.me');
    return person.id === ledger?.ownerPid
      ? t('expenseForm.me', { name: person.name })
      : person.name;
  }, [quickSplit.people, quickSplit.payerId, ledger?.ownerPid, t]);

  const displayTone =
    isTransferMode || isTradeMode
      ? 'neutral'
      : isLoanDebt
        ? quickSplit.flipped
          ? 'success'
          : 'danger'
        : entryType === 'expense'
          ? 'danger'
          : 'success';

  const excludeRow = (
    <div className="w-full min-h-11 flex items-center justify-between gap-3">
      <Label
        htmlFor="entry-exclude-switch"
        className="flex-1 min-h-11 pl-4 py-3 flex items-center text-sm font-medium text-foreground cursor-pointer"
      >
        {t('personalEntry.excludeFromReports')}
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
      if (pickedWallet && pickedWallet.kind !== 'investment') {
        setIsTradeMode(false);
      }
      if (canUseFx && fx.currency !== null && pickedWallet && pickedWallet.currency !== walletCurrency) {
        fx.onWalletCurrencyChange(pickedWallet.currency);
      }
      setServerOversellError(null);
      nextSelected = pickedWallet;
      setWalletId(pickedId);
    } else if (target === 'other') {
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
      runTransition(() => {
        fold.finish('amount');
        fold.finish('category');
        setKeypadOpen(false);
      });
    }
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
  const isLoanLoading =
    isLoanDebt && (ledgerLoading || (Boolean(ledger) && directViewLoading && !directView));
  const isLoanLedgerError = (isLoanDebt || isDirectEdit) && !ledgerLoading && !ledger;
  const isLoanViewError =
    (isLoanDebt || isDirectEdit) && Boolean(ledger) && !directViewLoading && !directView;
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
      isLoanLoading ||
      walletsQuery.isError ||
      isLoanLedgerError ||
      isLoanViewError ||
      noActiveWallet ||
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
    isLoanLoading,
    walletsQuery.isError,
    isLoanLedgerError,
    isLoanViewError,
    noActiveWallet,
  ]);

  return (
    <div className="fsl-entry-page min-h-screen min-h-dvh bg-background flex flex-col">
      <header className="sticky top-0 h-14 bg-background border-b border-border z-20">
        <div className="h-full flex items-center gap-2 px-4 mx-auto w-full max-w-[480px]">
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
            <Tabs
              value={isEdit && !isDirectEdit ? entryType : activeTab}
              onValueChange={(v) => handleTabChange(v as TabValue)}
              className="flex-1 min-w-0 gap-0"
            >
              <TabsList
                aria-label={t('personalEntry.tabs')}
                className="flex bg-muted rounded-full p-1 gap-1 h-auto w-full"
              >
                <TabsTrigger
                  value="expense"
                  disabled={editLockedTrade && entryType !== 'expense'}
                  data-testid="entry-tab-expense"
                  style={!isMousePointer && (isEdit && !isDirectEdit ? entryType : activeTab) === 'expense' ? { viewTransitionName: 'entry-tab' } : undefined}
                  className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
                >
                  {t('personalEntry.expense')}
                </TabsTrigger>
                <TabsTrigger
                  value="income"
                  disabled={isDirectEdit || editLockedTransfer || (editLockedTrade && entryType !== 'income')}
                  data-testid="entry-tab-income"
                  style={!isMousePointer && (isEdit && !isDirectEdit ? entryType : activeTab) === 'income' ? { viewTransitionName: 'entry-tab' } : undefined}
                  className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
                >
                  {t('personalEntry.income')}
                </TabsTrigger>
                <TabsTrigger
                  value="loan-debt"
                  disabled={isEdit && !isDirectEdit}
                  data-testid="entry-tab-loan-debt"
                  style={!isMousePointer && (isEdit && !isDirectEdit ? entryType : activeTab) === 'loan-debt' ? { viewTransitionName: 'entry-tab' } : undefined}
                  className="flex-1 min-w-0 min-h-11 rounded-full px-2 text-sm font-medium text-muted-foreground data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:font-semibold"
                >
                  {t('personalEntry.loanDebt')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
        </div>
      </header>

      {liveRegion}
      <main
        className={cn('flex-1 mx-auto w-full max-w-[480px] px-4 py-4 flex flex-col gap-4', !effectiveKeypadOpen && 'pb-24')}
      >
        {isLoading || isLoanLoading ? (
          <SkeletonList rows={4} />
        ) : walletsQuery.isError ? (
          <InlineError error={walletsQuery.error} onRetry={() => walletsQuery.refetch()} />
        ) : isLoanLedgerError ? (
          <InlineError
            error={{ code: 'UNKNOWN' }}
            onRetry={() => void queryClient.refetchQueries({ queryKey: ['me', 'ledger'] })}
          />
        ) : isLoanViewError ? (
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

            {!isTransferMode && !isLoanDebt && !isContractLoanOtherPayer && (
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
                  'w-full min-h-12 px-4 py-2.5 rounded-xl bg-card flex items-center justify-between gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  hasArchivedWallet
                    ? 'opacity-60 cursor-default'
                    : 'cursor-pointer hover:bg-accent active:bg-muted',
                )}
              >
                <span className="flex items-center gap-3 min-w-0 flex-1">
                  <WalletIcon icon={selectedWallet?.icon} size="xs" />
                  <span
                    className={cn(
                      'text-base font-semibold truncate',
                      selectedWallet ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {selectedWallet ? selectedWallet.name : t('personalEntry.pickWallet')}
                  </span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  {selectedWallet && selectedWallet.currency !== 'VND' && (
                    <span
                      data-testid="entry-wallet-currency"
                      className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground"
                    >
                      {selectedWallet.currency}
                    </span>
                  )}
                  {!hasArchivedWallet && (
                    <Icon name="chevronDown" size={18} className="text-muted-foreground shrink-0" />
                  )}
                </span>
              </button>
            )}

            {isLoanDebt && (
              <TitleWithCategory
                title={note}
                onTitleChange={(v) => {
                  setNote(v);
                  if (loanTitleError) setLoanTitleError(null);
                }}
                titleError={loanTitleError}
                categoryIcon={loanCategoryMeta.icon}
                categoryLabel={loanCategoryMeta.label}
                onOpenCategory={() => setLoanDanhMucOpen(true)}
                inputRef={loanTitleInputRef}
                inputTestId="entry-note-input"
              />
            )}

            {/* Display amount */}
            {!fold.isOpen('amount') ? (
              <FoldLine
                testId="entry-fold-amount"
                label={t('personalEntry.amountBoxLabel')}
                onOpen={() => {
                  runTransition(() => {
                    fold.open('amount');
                    setKeypadOpen(true);
                  });
                  setKeypadFocusToken((n) => n + 1);
                }}
              >
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span style={!isMousePointer ? { viewTransitionName: 'entry-amt' } : undefined}>
                    {isDiffCurrencyTransfer
                      ? `${primaryAmountText} → ${secondaryAmountText}`
                      : primaryAmountText}
                  </span>
                </span>
              </FoldLine>
            ) : (
              <div ref={amountAreaRef} className="flex flex-col gap-2">
              {isMousePointer ? (
                <AmountField
                  label={t('personalEntry.amountBoxLabel')}
                  value={primaryExpr}
                  currency={primaryCurrency}
                  tone={displayTone}
                  inputRef={primaryInputRef}
                  testId="amount-display"
                  inputTestId="amount-input"
                  disabled={hasArchivedWallet}
                  onCurrencyClick={canUseFx ? () => fx.openSheet('currency') : undefined}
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
                  disabled={hasArchivedWallet}
                  onCurrencyClick={canUseFx ? () => fx.openSheet('currency') : undefined}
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
                    valueStyle: { viewTransitionName: 'entry-amt' },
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

            {supportsContractLoan && activeLoans.length > 0 && (
              <EntryLoanRow
                loans={activeLoans}
                selectedLoan={selectedContractLoan}
                part={contractLoanPart}
                source={contractLoanSource}
                interestEstimate={contractLoanInterestEstimate}
                onSelectLoan={handleSelectContractLoan}
                onPartChange={setContractLoanPart}
                onSourceChange={setContractLoanSource}
              />
            )}

            {/* Category tiles (with fixed transfer and trade tiles) */}
            {!isLoanDebt && !isContractLoanOtherPayer && (fold.isOpen('category') ? (
              <div className="flex flex-col gap-2">
                {!isMousePointer && (
                  <p className="m-0 text-sm text-muted-foreground">
                    {entryType === 'expense'
                      ? t('personalEntry.categoryPromptExpense')
                      : t('personalEntry.categoryPromptIncome')}
                  </p>
                )}
                <CategoryPicker
                  type={entryType}
                  categories={categoriesQuery.data?.categories ?? []}
                  recentIds={categoriesQuery.data?.recentIds ?? []}
                  wallet={
                    selectedWallet
                      ? { id: selectedWallet.id, kind: selectedWallet.kind }
                      : undefined
                  }
                  value={effectiveCategoryId}
                  guessedId={activeGuessedId}
                  onChange={handleSelectCategory}
                  transferSelected={isTransferMode}
                  onSelectTransfer={handleSelectTransfer}
                  tradeSelected={isTradeMode}
                  onTradeSelect={handleSelectTrade}
                  showTrade={isInvestmentWallet && !(isEdit && !isTradeMode)}
                  disableNonTrade={editLockedTrade}
                  error={categoryError ? t('personalEntry.pickCategoryError') : null}
                  highlightError={categoryRingActive}
                  gridRef={categoryGridRef}
                  transitionEnabled={!isMousePointer}
                />
              </div>
            ) : !fold.isOpen('amount') ? (
              <FoldLine
                buttonRef={foldCategoryRef}
                testId="entry-fold-category"
                label={t('personalEntry.categoryLine')}
                onOpen={() => {
                  if (!isMousePointer) pendingFoldFocusRef.current = 'category-grid';
                  runTransition(() => fold.open('category'));
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  {isTransferMode ? (
                    <>
                      <span
                        className="inline-flex shrink-0"
                        style={!isMousePointer ? { viewTransitionName: 'entry-cat-ic' } : undefined}
                      >
                        <Icon name="swap" size={18} className="text-muted-foreground shrink-0" />
                      </span>
                      <span
                        className="truncate"
                        style={!isMousePointer ? { viewTransitionName: 'entry-cat-name' } : undefined}
                      >
                        {entryType === 'expense'
                          ? t('personalEntry.transferToWallet')
                          : t('personalEntry.transferFromWallet')}
                      </span>
                    </>
                  ) : isTradeMode ? (
                    <>
                      <span
                        className="inline-flex shrink-0"
                        style={!isMousePointer ? { viewTransitionName: 'entry-cat-ic' } : undefined}
                      >
                        <Icon name="trending-up" size={18} className="text-muted-foreground shrink-0" />
                      </span>
                      <span
                        className="truncate"
                        style={!isMousePointer ? { viewTransitionName: 'entry-cat-name' } : undefined}
                      >
                        {entryType === 'expense'
                          ? t('personalEntry.buyAsset')
                          : t('personalEntry.sellAsset')}
                      </span>
                    </>
                  ) : (
                    (() => {
                      const selectedCategory = (categoriesQuery.data?.categories ?? []).find(
                        (c) => c.id === effectiveCategoryId,
                      );
                      return (
                        <>
                          <span
                            className="inline-flex shrink-0"
                            style={!isMousePointer ? { viewTransitionName: 'entry-cat-ic' } : undefined}
                          >
                            <Icon
                              name={categoryIconName(selectedCategory?.icon, entryType)}
                              size={18}
                              className="text-muted-foreground shrink-0"
                            />
                          </span>
                          <span
                            className="truncate"
                            style={!isMousePointer ? { viewTransitionName: 'entry-cat-name' } : undefined}
                          >
                            {selectedCategory?.name ?? ''}
                          </span>
                        </>
                      );
                    })()
                  )}
                </span>
              </FoldLine>
            ) : null)}

            {!isLoanDebt &&
              !isContractLoanOtherPayer &&
              entryType === 'expense' &&
              !isTransferMode &&
              !isTradeMode &&
              budgetImpacts.length > 0 && (
                <BudgetWarning
                  impacts={budgetImpacts}
                  currency={selectedWallet?.currency ?? 'VND'}
                />
              )}

            {!isLoanDebt && (isMousePointer || !fold.isOpen('amount')) && (
              <div className="w-full min-h-11 px-4 py-2 rounded-xl bg-card flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-muted-foreground shrink-0">
                  {t('personalEntry.note')}
                </span>
                <Input
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('personalEntry.notePlaceholder')}
                  data-testid="entry-note-input"
                  className="text-base border-0 shadow-none text-right px-0 focus-visible:ring-0 min-h-11"
                />
              </div>
            )}

            {isLoanDebt && (
              <>
                <SharedDetailsCard
                  payerName={loanPayerName}
                  onOpenPayer={() => setLoanPayerOpen(true)}
                  date={dateTime.split('T')[0] ?? ''}
                  onDateChange={(nextDate) => setDateTime(`${nextDate}T00:00`)}
                  walletRow={
                    <button
                      type="button"
                      data-testid="entry-wallet-row"
                      onClick={() => setWalletSheetTarget('single')}
                      className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-x-0 border-t-0 text-left cursor-pointer hover:bg-muted/50"
                    >
                      <span className="text-sm font-medium text-muted-foreground">
                        {t('personalEntry.wallet')}
                      </span>
                      <span className="flex items-center gap-2 text-base font-medium text-foreground">
                        {selectedWallet && <WalletIcon icon={selectedWallet.icon} size="xs" />}
                        <span>
                          {selectedWallet ? `${selectedWallet.name} (${selectedWallet.currency})` : '—'}
                        </span>
                        <Icon name="chevronRight" size={18} className="text-muted-foreground" />
                      </span>
                    </button>
                  }
                />

                {Boolean(ledger && directView) && (
                  <div className="flex flex-col gap-1">
                    <SplitWithPeople
                      split={quickSplit}
                      label={t('loanDebt.withWhoQ')}
                      me={ledger?.ownerPid ?? null}
                      kind="loan"
                    />
                    <SplitFold
                      split={quickSplit}
                      amount={primaryMinor}
                      names={quickSplitNames}
                    />
                    <OutcomeSentence
                      split={quickSplit}
                      kind="loan"
                      names={quickSplitNames}
                      onFlip={() => quickSplit.setFlipped(!quickSplit.flipped)}
                    />
                  </div>
                )}

                <NoteField value={loanNote} onChange={setLoanNote} />

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    data-testid="entry-more-details-toggle"
                    onClick={() => setShowMore((prev) => !prev)}
                    className="min-h-11 px-1 flex items-center justify-between text-sm font-medium text-primary bg-transparent border-0 cursor-pointer"
                  >
                    <span>{t('personalEntry.moreDetails')}</span>
                    <Icon name={showMore ? 'chevronUp' : 'chevronDown'} size={18} />
                  </button>

                  {showMore && (
                    <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                      {excludeRow}
                    </div>
                  )}
                </div>
              </>
            )}

            {!isLoanDebt && !isContractLoanActive && canShareChi && (isMousePointer || !fold.isOpen('amount')) && (
              <div className="flex flex-col gap-1">
                <SplitWithPeople
                  split={quickSplit}
                  label={t('entry.shareWith')}
                  me={ledger?.ownerPid ?? null}
                  kind="shared"
                />
                <SplitFold
                  split={quickSplit}
                  amount={primaryMinor}
                  names={quickSplitNames}
                />
              </div>
            )}

            {supportsEventTags && eventMatches.length > 0 && (
              <div
                data-testid="entry-event-group"
                className="rounded-xl bg-card divide-y divide-border overflow-hidden"
              >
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

            {/* Compact rows and details fold */}
            {!isLoanDebt && (isMousePointer || !fold.isOpen('category')) &&
              (() => {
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

                const otherWalletRow = isTransferMode && (
                  <button
                    type="button"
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
                );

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
                  </>
                );

                if (!isMousePointer && fold.isOpen('amount')) {
                  if (!isTransferMode) return null;
                  return (
                    <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                      {walletRow}
                      {otherWalletRow}
                    </div>
                  );
                }

                if (!fold.isOpen('details')) {
                  return (
                    <>
                      {(isTransferMode || isTradeMode) && (
                        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                          {isTransferMode && (
                            <>
                              {walletRow}
                              {otherWalletRow}
                            </>
                          )}
                          {tradeRows}
                        </div>
                      )}
                      <FoldLine
                        testId="entry-fold-details"
                        variant="action"
                        label={t('personalEntry.addDetails')}
                        style={!isMousePointer ? { viewTransitionName: 'entry-details' } : undefined}
                        onOpen={() => {
                          if (!isMousePointer) pendingFoldFocusRef.current = 'details';
                          runTransition(() => fold.open('details'));
                        }}
                      >
                        {formatDetailsFoldSummary({
                          date: dateTime.split('T')[0] ?? '',
                          walletName: selectedWallet?.name,
                          note,
                          includeWallet: false,
                          translate: t,
                        })}
                      </FoldLine>
                    </>
                  );
                }

                return (
                  <>
                    <div
                      ref={detailsCardRef}
                      className="rounded-xl bg-card divide-y divide-border overflow-hidden"
                      style={!isMousePointer ? { viewTransitionName: 'entry-details' } : undefined}
                    >
                      {isTransferMode && walletRow}
                      {otherWalletRow}
                      {tradeRows}

                      {isRuleEdit ? (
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
                          showTime={!isLoanDebt}
                          onChange={(next) => setDateTime(`${next.date}T${next.time ?? '00:00'}`)}
                        />
                      )}

                      {canRepeat && (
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

                      {isTransferMode && excludeRow}
                    </div>

                    {isRuleEdit && (
                      <p
                        data-testid="rule-edit-hint"
                        className="m-0 px-1 text-xs text-muted-foreground"
                      >
                        {t('recurring.editRuleHint')}
                      </p>
                    )}

                    {/* More details toggle (not for transfers or trades) */}
                    {!isTransferMode && !isTradeMode && (
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          data-testid="entry-more-details-toggle"
                          onClick={() => setShowMore((prev) => !prev)}
                          className="min-h-11 px-1 flex items-center justify-between text-sm font-medium text-primary bg-transparent border-0 cursor-pointer"
                        >
                          <span>{t('personalEntry.moreDetails')}</span>
                          <Icon name={showMore ? 'chevronUp' : 'chevronDown'} size={18} />
                        </button>

                        {showMore && (
                          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
                            {excludeRow}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
          </>
        )}
      </main>

      {/* Docked keypad when amount is focused, or BottomBar Save when keypad is closed */}
      {!isLoading &&
        !isLoanLoading &&
        !walletsQuery.isError &&
        !isLoanLedgerError &&
        !isLoanViewError &&
        !isEditMissing &&
        !isRuleMissing &&
        !isPlannedMissing &&
        !noActiveWallet && (
        effectiveKeypadOpen ? (
          <DockedAmountKeypad
            open={keypadOpen}
            onClose={() => finishAmountOrClose(activeMinor, false)}
            onEscape={handleKeypadEscape}
            focusToken={keypadFocusToken}
            tabOutRef={categoryGridRef}
            amountAreaRef={amountAreaRef}
            value={activeExpr}
            currency={activeCurrency}
            onChange={setActiveExpr}
            onDone={handleKeypadDone}
            doneLabel={t('personalEntry.done')}
            deleteLabel={t('personalEntry.deleteDigit')}
            disabled={isSaving || hasArchivedWallet}
          />
        ) : (
          <div ref={saveBarRef} className="contents">
            <BottomBar style={!isMousePointer ? { viewTransitionName: 'entry-save' } : undefined}>
              {(() => {
                const transferDisabledReason = !isTransferMode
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
                          : null;
                const loanDisabled =
                  isLoanDebt &&
                  (primaryMinor === null ||
                    primaryMinor <= 0 ||
                    quickSplit.chosen.size === 0 ||
                    quickSplit.result?.ok === false);
                const loanDisabledReason = !isLoanDebt
                  ? null
                  : primaryMinor === null || primaryMinor <= 0
                    ? t('loanDebt.enterAmount')
                    : quickSplit.chosen.size === 0
                      ? t('loanDebt.chooseOnePerson')
                      : quickSplit.result?.ok === false
                        ? t('loanDebt.splitMismatch')
                        : null;
                const splitInvalid =
                  canShareChi && quickSplit.chosen.size > 0 && quickSplit.result?.ok === false;
                const saveDisabled = isTransferMode
                  ? transferDisabledReason !== null || isSaving || hasArchivedWallet
                  : isTradeMode
                    ? tradeDisabledReason !== null || isSaving || hasArchivedWallet
                    : isLoanDebt
                      ? loanDisabled || isSaving || hasArchivedWallet
                      : activeMinor === null || isSaving || hasArchivedWallet || splitInvalid;
                const saveWhat = isMousePointer
                  ? null
                  : isTransferMode
                    ? t(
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
                      : isLoanDebt
                        ? loanCategoryMeta.name ??
                          (quickSplit.flipped
                            ? (borrowCategory?.name ?? 'Đi vay')
                            : (lendCategory?.name ?? 'Cho vay'))
                        : (categoriesQuery.data?.categories ?? []).find(
                            (c) => c.id === effectiveCategoryId,
                          )?.name ?? null;
                const saveLabel = isCaptureConfirm
                  ? t('inbox.confirmOne')
                  : !isMousePointer && activeMinor !== null && saveWhat
                    ? t('personalEntry.saveSummary', {
                        amount: formatMoney(activeMinor, activeCurrency),
                        what: saveWhat,
                      })
                    : t('personalEntry.save');
                return (
                  <>
                    {transferDisabledReason && !isSaving && !hasArchivedWallet && (
                      <p
                        data-testid="transfer-disabled-reason"
                        className="m-0 text-center text-sm text-muted-foreground"
                      >
                        {transferDisabledReason}
                      </p>
                    )}
                    {loanDisabledReason && !isSaving && !hasArchivedWallet && (
                      <p
                        data-testid="loan-debt-disabled-reason"
                        className="m-0 text-center text-sm text-muted-foreground"
                      >
                        {loanDisabledReason}
                      </p>
                    )}
                    {tradeDisabledReason && !isSaving && !hasArchivedWallet && (
                      <p
                        data-testid="trade-disabled-reason"
                        className="m-0 text-center text-sm text-muted-foreground"
                      >
                        {tradeDisabledReason}
                      </p>
                    )}
                    <Button
                      type="button"
                      variant="primary"
                      block
                      loading={isSaving}
                      disabled={saveDisabled}
                      data-testid="entry-save-btn"
                      onClick={() => {
                        if (activeMinor !== null) void handleSave(activeMinor);
                      }}
                    >
                      {!isMousePointer ? (
                        <span style={{ viewTransitionName: 'entry-save-label', display: 'inline-block' }}>
                          {saveLabel}
                        </span>
                      ) : (
                        saveLabel
                      )}
                    </Button>
                  </>
                );
              })()}
            </BottomBar>
          </div>
        )
      )}

      {/* Wallet picker Sheet */}
      <WalletPickerSheet
        open={walletSheetTarget !== null}
        onClose={() => setWalletSheetTarget(null)}
        wallets={isLoanDebt ? vndWallets : activeWallets}
        selectedId={
          (walletSheetTarget === 'other' ? otherWallet?.id : selectedWallet?.id) ?? null
        }
        onPick={handleWalletPick}
      />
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
      {isLoanDebt && (
        <>
          <DanhMucSheet
            open={loanDanhMucOpen}
            onClose={() => setLoanDanhMucOpen(false)}
            value={loanCategory}
            onChange={setLoanCategory}
            personal={{ categories: categoriesQuery.data?.categories ?? [] }}
          />
          <PayerSheet
            open={loanPayerOpen}
            onClose={() => setLoanPayerOpen(false)}
            people={loanPayerPeople}
            me={ledger?.ownerPid ?? null}
            value={quickSplit.payerId}
            onChange={(pickedId) => {
              const meId = ledger?.ownerPid ?? null;
              quickSplit.setFlipped(Boolean(meId && pickedId !== meId));
            }}
          />
        </>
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
