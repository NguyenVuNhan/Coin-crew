import { useState, useMemo, useRef, useEffect, useCallback, type ReactNode } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type {
  TripView,
  ExpenseView,
  SplitMode,
  SportParticipantEntry,
  SportRule,
  SportCourtSlot,
  SportLocationSnapshot,
  TripLocationView,
  CurrencyCode,
  FxRateMode,
  FxRateSource,
  NoteSuggestion,
  NoteUse,
} from '@cc/core';
import type { ExpenseInput, SplitEntry, SplitError, SplitResult, ExtractedSportBooking } from '@cc/core-groups';
import { can, computeFxShares, computeShares, computeSportShares } from '@cc/core-groups';
import {
  CURRENCIES,
  convertForeignToVnd,
  FIXED_CATEGORIES,
  INVESTMENT_ONLY_CATEGORY_KEYS,
  fixedCategory,
  formatMoneyCode,
  formatVnd,
  isForeignCurrencyCode,
  GENERAL_CATEGORY_KEY,
  isFundPaid,
  isPlanningExpense,
  parseVnd,
  roundToThousand,
} from '@cc/core';
import { useT, type MessageKey } from '../copy';
import { useTripView, usePersonalArea, useMe } from '@cc/web-data-access/hooks';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { apiSend, ApiClientError } from '@cc/web-data-access/client';
import { useGroupPeople, importPerson } from '../data/people';
import { useMyGroups } from '@cc/web-data-access/groups';
import { readLastWallet, useWalletDetails, writeLastWallet } from '@cc/web-data-access/personalMoney';
import { refreshAfterGroupExpenseSave } from '../data/tripInvalidation';
import { useAttendance } from '../data/attendance';
import { readSplitInput, fromEntryValue } from '@cc/web-util/splitInput';
import { compressBookingImage } from '@cc/web-util/qr';
import { recentGroups } from '@cc/web-util/recentGroups';
import { useIsMousePointer } from '@cc/web-util/media';
import { SplitBetween } from '../components/SplitBetween';
import { TurnoutCard } from '../components/TurnoutCard';
import { SplitPeopleSheet } from '../components/SplitPeopleSheet';
import { useBack } from '@cc/web-shared/lib/navHistory';
import { actorOf } from '../lib/rowActions';
import { fundAvailable, fundPaidCheck, isFundAdmin } from '../lib/fund';
import { EntryTypeSwitch, type EntryType } from '@cc/web-shared/components/EntryTypeSwitch';
import { IncomeForm } from '../components/IncomeForm';
import { FundPaidPanel } from '../components/FundPaidPanel';
import { SplitModePicker } from '../components/SplitModePicker';
import { Screen } from '@cc/web-shared/components/Screen';
import { AmountField, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { DockedAmountKeypad } from '@cc/web-shared/components/AmountKeypadDock';
import { SmallAmountModal } from '@cc/web-shared/components/SmallAmountModal';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import {
  EXPENSE_DRAFT_DEBOUNCE_MS,
  clearExpenseDraft,
  hasExpenseDraftContent,
  readExpenseDraft,
  writeExpenseDraft,
  type ExpenseDraft,
} from './expenseDraft';
import { CurrencyRateSheet, type CurrencyRateResult } from '@cc/web-shared/components/CurrencyRateSheet';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';
import {
  DanhMucSheet,
  NoteField,
  type DanhMucValue,
} from '../components/sharedExpense';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';
import { RecentCategoryStrip, type RecentCategoryChip } from '@cc/web-shared/components/RecentCategoryStrip';
import { ChoAiPicker, type ChoAiDestination, type ChoAiGroupOption } from '@cc/web-shared/components/ChoAiPicker';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';
import { useNoteSuggestions } from '@cc/web-shared/lib/useNoteSuggestions';
import { addCarryState, readAddCarry, type AddCarry } from '@cc/web-shared/lib/addCarry';
import { writeLastDestination } from '@cc/web-shared/lib/lastDestination';
import { AmountSuggestionChips } from '@cc/web-ui/components/AmountKeypad';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Skeleton, SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { cn } from '@cc/web-ui/lib/utils';
import { todayLocal } from '@cc/web-util/localDate';
import { calculateSlotsDuration, extractRecentStartTimes, formatSlotsRange } from '../lib/courtTime';
import { splitCaption } from '../lib/splitCaption';
import { parseForeignAmount, parseGroupAmount, sanitizeForeignAmount, sanitizeGroupAmount } from '../lib/groupAmount';
import type { ShuttleRow, SportGuestState } from '../components/expenseForm/sportInputs';
import { BookingImageField } from '../components/expenseForm/BookingImageField';
import { BookingPictureAsk } from '../components/expenseForm/BookingPictureAsk';
import { useSetSharing } from '@cc/web-data-access/sharing';
import { SportLocationFields } from '../components/expenseForm/SportLocationFields';
import { CourtSlotsField } from '../components/expenseForm/CourtSlotsField';
import { SportCostFields } from '../components/expenseForm/SportCostFields';
import { ExpenseSaveActions } from '../components/expenseForm/ExpenseSaveActions';
import { ExpenseEssentials } from '../components/expenseForm/ExpenseEssentials';
import { SharedDetailsList } from '../components/expenseForm/SharedDetailsList';
import { SportRuleFields } from '../components/expenseForm/SportRuleFields';
import { SportPersonRow } from '../components/expenseForm/SportPersonRow';
import { SplitInputRow } from '../components/expenseForm/SplitInputRow';
import { FUND_PAYER } from '../lib/fundPayer';

function focusAndScroll(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  el.focus?.({ preventScroll: true });
}

const SPLIT_ERRORS = new Set<string>([
  'NO_PARTICIPANTS',
  'INVALID_AMOUNT',
  'AMOUNTS_DONT_ADD_UP',
  'PERCENT_NOT_100',
  'SHARES_NOT_POSITIVE',
  'NEGATIVE_SHARE',
]);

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
    return todayLocal();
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
  // The picture waiting for an answer to "may it go to Google?".
  const [askPicture, setAskPicture] = useState<string | null>(null);
  const saveSharing = useSetSharing();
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
        date: e.spentOn || e.createdAt?.slice(0, 10) || todayLocal(),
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

    if (view.aiBookingExtract) await readBookingPicture(dataUrl);
    else if (view.aiBookingAsk) setAskPicture(dataUrl);
  }

  async function readBookingPicture(dataUrl: string): Promise<void> {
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
      // Sharing was switched off elsewhere: the picture and the typed fields simply stay.
      if (!(err instanceof ApiClientError && err.code === 'SHARING_OFF')) setSubmitError(err);
    } finally {
      setIsExtracting(false);
    }
  }

  async function answerBookingAsk(choice: 'yes' | 'no') {
    const dataUrl = askPicture;
    if (!dataUrl) return;
    try {
      await saveSharing.mutateAsync({ purpose: 'bookingPictures', choice });
    } catch {
      return; // The question stays open and shows the error.
    }
    setAskPicture(null);
    if (choice === 'yes') await readBookingPicture(dataUrl);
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
    setSpentOn(todayLocal());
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
        await refreshAfterGroupExpenseSave(queryClient, tripId);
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
            await refreshAfterGroupExpenseSave(queryClient, tripId);
            leave();
          } else {
            const res = await apiSend<{ expenseId: string }>(`/api/trips/${tripId}/expenses`, 'POST', body, tripId);
            await refreshAfterGroupExpenseSave(queryClient, tripId);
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
          await refreshAfterGroupExpenseSave(queryClient, tripId);
          finishSuccessfulSave();
        } else {
          const res = await apiSend<{ expenseId: string }>(`/api/trips/${tripId}/expenses`, 'POST', body, tripId);
          await refreshAfterGroupExpenseSave(queryClient, tripId);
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
          await refreshAfterGroupExpenseSave(queryClient, tripId);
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
              await refreshAfterGroupExpenseSave(queryClient, tripId, { linkedPersonal: true });
            } catch {
              linkFailed = true;
              await refreshAfterGroupExpenseSave(queryClient, tripId);
            }
          } else {
            await refreshAfterGroupExpenseSave(queryClient, tripId);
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
          <BookingImageField
            fileInputRef={fileInputRef}
            handleBookingImageSelect={handleBookingImageSelect}
            isExtracting={isExtracting}
            view={view}
            bookingImageDataUrl={bookingImageDataUrl}
            setBookingImageDataUrl={setBookingImageDataUrl}
          />
        )}

        {(isPlanningMode || isCompleteMode) && sportShown && (
          <div className="fsl-sport-schedule-card rounded-xl border border-border bg-card p-3 flex flex-col gap-3">
            <div className="fsl-field flex flex-col gap-1.5">
              <Label htmlFor="sport-location" className="fsl-field-label text-foreground">
                {t('sport.locationLabel')}
              </Label>
              <FormSelect
                id="sport-location"
                className="fsl-select"
                value={locationChoice}
                onValueChange={setLocationChoice}
              >
                <FormSelectOption value="">—</FormSelectOption>
                {(view.locations ?? []).map((loc) => (
                  <FormSelectOption key={loc.id} value={loc.id}>
                    {loc.name} · {loc.address}
                  </FormSelectOption>
                ))}
                <FormSelectOption value="__new__">{t('sport.addLocation')}</FormSelectOption>
              </FormSelect>
            </div>

            {locationChoice === '__new__' && (
              <SportLocationFields
                sportLocNameRef={sportLocNameRef}
                locName={locName}
                setLocName={setLocName}
                sportLocAddressRef={sportLocAddressRef}
                locAddress={locAddress}
                setLocAddress={setLocAddress}
                locPhone={locPhone}
                setLocPhone={setLocPhone}
                locMapUrl={locMapUrl}
                setLocMapUrl={setLocMapUrl}
              />
            )}

            <CourtSlotsField
              courtSlots={courtSlots}
              recentStartTimes={recentStartTimes}
              setCourtSlots={setCourtSlots}
            />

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
          <SportCostFields
            sportCourtInputRef={sportCourtInputRef}
            courtText={courtText}
            setCourtText={setCourtText}
            parsedCourt={parsedCourt}
            hasAttemptedSubmit={hasAttemptedSubmit}
            isPlanningMode={isPlanningMode}
            isSportAmountValid={isSportAmountValid}
            shuttleRows={shuttleRows}
            setShuttleRows={setShuttleRows}
            showExtra={showExtra}
            extraText={extraText}
            setExtraText={setExtraText}
            setShowExtra={setShowExtra}
            parsedExtra={parsedExtra}
            totalMaleSlots={totalMaleSlots}
            totalFemaleSlots={totalFemaleSlots}
            sportTotal={sportTotal}
          />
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
            <ExpenseSaveActions
              submitError={submitError}
              formatSubmitError={formatSubmitError}
              goneNames={goneNames}
              showSaveTitleReason={showSaveTitleReason}
              saveReasonId={saveReasonId}
              isSubmitting={isSubmitting}
              addAnotherRef={addAnotherRef}
              blockedByMessage={blockedByMessage}
              submitText={submitText}
              canSaveAndAdd={canSaveAndAdd}
              saveAndAddHintId={saveAndAddHintId}
              submitExpense={submitExpense}
            />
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

          <ExpenseEssentials
            description={description}
            titleInputRef={titleInputRef}
            setDescription={setDescription}
            titleError={titleError}
            setTitleError={setTitleError}
            noteSuggestions={noteSuggestions}
            noteSuggestionsHeading={noteSuggestionsHeading}
            noteCategoryInfo={noteCategoryInfo}
            handlePickNoteSuggestion={handlePickNoteSuggestion}
            setCategorySheetOpen={setCategorySheetOpen}
            categoryFromNote={categoryFromNote}
            categoryIcon={categoryIcon}
            categoryLabel={categoryLabel}
            spentOn={spentOn}
            setSpentOn={setSpentOn}
          />

          <section
            data-testid="group-cho-ai"
            aria-label={t('entry.choAi')}
            className="flex flex-col gap-2"
          >
            <SharedDetailsList
              canSwitchGroup={canSwitchGroup}
              choAiOpen={choAiOpen}
              setChoAiOpen={setChoAiOpen}
              view={view}
              payer={payer}
              sportSelected={sportSelected}
              sportTotal={sportTotal}
              setAmountText={setAmountText}
              setPayerId={setPayerId}
              offerFund={offerFund}
              available={available}
              formPeople={formPeople}
              me={me}
            />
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
                <SportRuleFields
                  ruleKind={ruleKind}
                  setRuleKind={setRuleKind}
                  discountText={discountText}
                  setDiscountText={setDiscountText}
                  maleWeightText={maleWeightText}
                  setMaleWeightText={setMaleWeightText}
                  femaleWeightText={femaleWeightText}
                  setFemaleWeightText={setFemaleWeightText}
                  sportResult={sportResult}
                />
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
                      <SportPersonRow
                        key={person.id}
                        person={person}
                        me={me}
                        isPlanningMode={isPlanningMode}
                        backIds={backIds}
                        href={href}
                        isAdminOrOrganiser={isAdminOrOrganiser}
                        genderPopoverId={genderPopoverId}
                        setGenderPopoverId={setGenderPopoverId}
                        badgeText={badgeText}
                        handleUpdateGender={handleUpdateGender}
                        openDrawerId={openDrawerId}
                        setOpenDrawerId={setOpenDrawerId}
                        displayShare={displayShare}
                        shareAmount={shareAmount}
                        guest={guest}
                        setSportGuests={setSportGuests}
                      />
                    );
                  }

                  return (
                    <SplitInputRow
                      key={person.id}
                      person={person}
                      me={me}
                      mode={mode}
                      isInputInvalid={isInputInvalid}
                      adjustInputs={adjustInputs}
                      placeholderFor={placeholderFor}
                      setAdjustInputs={setAdjustInputs}
                      amountsInputs={amountsInputs}
                      setAmountsInputs={setAmountsInputs}
                      percentInputs={percentInputs}
                      setPercentInputs={setPercentInputs}
                      sharesInputs={sharesInputs}
                      setSharesInputs={setSharesInputs}
                      fxCurrency={fxCurrency}
                      fxShareAmount={fxShareAmount}
                      shareAmount={shareAmount}
                      displayShare={displayShare}
                    />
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

        <BookingPictureAsk
          // Removing or replacing the picture closes the question.
          open={askPicture !== null && askPicture === bookingImageDataUrl}
          saving={saveSharing.isPending}
          error={saveSharing.error}
          onAllow={() => void answerBookingAsk('yes')}
          onAttachOnly={() => void answerBookingAsk('no')}
          onClose={() => {
            setAskPicture(null);
            saveSharing.reset();
          }}
        />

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
