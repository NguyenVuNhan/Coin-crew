import { useEffect, useMemo, useState, type JSX } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiClientError } from '@cc/web-data-access/client';
import { useQueryClient } from '@tanstack/react-query';
import {
  assetQuantityLabel,
  HIDDEN_PICKER_CATEGORY_KEYS,
  formatMoney,
  isOwnSavings,
  samePlace,
  type EntryInput,
  type EntryView,
  type ListResponse,
} from '@cc/core';
import { useT } from '../copy';
import { currentMonthLocal } from '@cc/web-util/localDate';
import {
  PERSONAL_LIST_KEY,
  useAssets,
  useCategories,
  useDeleteEntry,
  useDeleteLoanExpense,
  usePersonalEntry,
  usePersonalList,
  useRestoreEntries,
  useTags,
  useUpdateEntry,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useLoanHistory } from '@cc/web-data-access/contractLoans';
import { hydrateEntryView } from '@cc/web-data-access/reports';
import { useTxCopy } from '@cc/web-data-access/txCopy/hooks';
import {
  useRecurringRules,
  useRuleFromTransaction,
} from '@cc/web-data-access/recurring';
import { useDeposits } from '@cc/web-loans/data/termDeposits';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownLoadError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { Pill } from '@cc/web-ui/components/Pill';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
import { useDepositReminderDays } from '@cc/web-data-access/notifications';
import { DepositRow, DepositStatusPill } from '@cc/web-loans/components/DepositList';
import { DepositSheet } from '@cc/web-loans/components/DepositSheet';
import { DateTimePickerSheet } from '@cc/web-shared/components/DateTimePickerSheet';
import { formatEntryDayLabel } from '@cc/web-shared/components/EntryDateRow';
import { fxRateText } from '@cc/web-shared/components/FxRateStrip';
import { draftTitle } from '@cc/web-shared/components/PlannedItemCard';
import { Screen } from '@cc/web-shared/components/Screen';
import { TagInput } from '@cc/web-shared/components/TagInput';
import { resolveCategoryIcon } from '@cc/web-shared/components/TransactionRow';
import { formatFullCalendarDate } from '@cc/web-shared/lib/rowHelpers';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import type { EntryDetailProps } from '@cc/web-shared/lib/entryDetail';
import { useBack } from '@cc/web-shared/lib/navHistory';
import { scheduleInWords } from '@cc/web-shared/lib/scheduleWords';
import { BaselineField, loanBaseline, parseLoanAmount } from '@cc/web-loans/components/ManualLoanFields';

type ExpandedEntryField = 'category' | 'wallet' | 'datetime' | 'tags' | null;

const FIELD_ROW_CLASS =
  'flex w-full min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer bg-transparent border-0';

/** Resolves a linked movement leg to its parent entry before rendering detail content. */
export function TransactionDetailContent(
  props: EntryDetailProps,
): JSX.Element {
  const t = useT();
  const linked = props.entry.linkedEntry;
  const parentQuery = usePersonalEntry(linked?.id, { enabled: Boolean(linked) });
  const parentEntry = parentQuery.data?.entry;
  const needAssets = Boolean(
    parentEntry &&
      (parentEntry.type === 'buy' || parentEntry.type === 'sell') &&
      parentEntry.assetId &&
      !props.assets?.some((a) => a.id === parentEntry.assetId),
  );
  const assetsQuery = useAssets({ enabled: needAssets });

  if (linked) {
    if (parentQuery.isPending) {
      return <SkeletonList rows={4} />;
    }
    if (parentQuery.error || !parentEntry) {
      return (
        <InlineError
          error={parentQuery.error ?? ownLoadError(t('personalEntry.notFound'))}
          onRetry={() => void parentQuery.refetch()}
        />
      );
    }
    return (
      <TransactionDetailBody
        {...props}
        entry={parentEntry}
        assets={assetsQuery.data?.assets ?? props.assets ?? []}
      />
    );
  }

  const ref = props.entry.deposit;
  if (ref?.id) return <SavingReturnDetail key={props.entry.id} {...props} depositId={ref.id} />;

  return <TransactionDetailBody {...props} />;
}

/** Either part of a returned saving: both amounts and the saving. The interest line opens the interest entry. */
function SavingReturnDetail({ depositId, ...props }: EntryDetailProps & { depositId: string }): JSX.Element {
  const t = useT();
  const { entry, wallets, onDone, onOpenDeposit } = props;
  const depositsQuery = useDeposits(undefined, { status: 'all' });
  const deposit = depositsQuery.data?.deposits.find((d) => d.id === depositId);
  const isInterest = entry.deposit?.part === 'interest';
  const principalQuery = usePersonalEntry(deposit?.principalTxId ?? undefined, {
    enabled: isInterest && Boolean(deposit?.principalTxId),
  });
  const interestQuery = usePersonalEntry(deposit?.interestTxId ?? undefined, {
    enabled: !isInterest && Boolean(deposit?.interestTxId),
  });
  const reminderDays = useDepositReminderDays(deposit !== undefined);
  const [showInterest, setShowInterest] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const principal = isInterest ? principalQuery.data?.entry : entry;
  const interestEntry = isInterest ? entry : interestQuery.data?.entry;

  if (depositsQuery.isPending || principalQuery.isLoading || interestQuery.isLoading) {
    return <SkeletonList rows={4} />;
  }
  const other = isInterest ? principalQuery : interestQuery;
  const missing = other.error instanceof ApiClientError && other.error.status === 404;
  if (depositsQuery.isError || (other.isError && !missing)) {
    const failed = depositsQuery.isError ? depositsQuery : other;
    return <InlineError error={ownLoadError(t('deposit.loadError'))} onRetry={() => void failed.refetch()} />;
  }
  // Without the saving the row shows as the ordinary entry it is.
  if (!deposit) return <TransactionDetailBody {...props} savingInterest={isInterest} />;
  const interest = interestEntry && principal && principal.currency === interestEntry.currency && samePlace(principal, interestEntry) ? interestEntry : undefined;
  // A part moved or removed by hand shows what is there.
  if (!principal || (isInterest && !interest)) {
    return <TransactionDetailBody {...props} savingInterest={isInterest} />;
  }
  if (showInterest && interest) {
    return <TransactionDetailBody {...props} entry={interest} savingInterest />;
  }

  const walletName = wallets.find((w) => w.id === principal.walletId)?.name;
  const loanCount = deposit.loanLinks?.length ?? (deposit.loanId ? 1 : 0);
  const part = (label: string, counted: boolean, amount: string) => (
    <>
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        <span className="text-xs text-muted-foreground">
          {t(counted ? 'deposit.countsAsIncome' : 'deposit.notIncome')}
        </span>
      </span>
      <span className={cn('ml-auto font-semibold tabular-nums', counted ? 'text-success' : 'text-foreground')}>
        {amount}
      </span>
    </>
  );

  return (
    <div className="fsl-tx-detail flex flex-col gap-3 pb-2">
      <p className="m-0 text-xs text-muted-foreground">
        {[walletName, formatEntryDayLabel(principal.date, t)].filter(Boolean).join(' · ')}
      </p>
      <div className="rounded-xl bg-secondary px-3 py-2.5 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground truncate">{t('savings.returned')}</span>
        <span data-testid="tx-detail-amount" className="text-sm font-semibold tabular-nums shrink-0 text-foreground">
          {`+${formatMoney(principal.amount + (interest?.amount ?? 0), principal.currency)}`}
        </span>
      </div>
      <GroupedList bordered data-testid="saving-return">
        <div className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm">
          {part(t('deposit.principalPart'), false, formatMoney(principal.amount, principal.currency))}
        </div>
        {interest && (
          <button type="button" data-testid="saving-return-interest" onClick={() => setShowInterest(true)}
            className={FIELD_ROW_CLASS}>
            {part(t('deposit.interestPart'), !interest.excludeFromReports,
              `+${formatMoney(interest.amount, interest.currency)}`)}
            <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
          </button>
        )}
      </GroupedList>
      <div data-testid="tx-detail-deposit" className="overflow-hidden rounded-xl border border-border bg-card">
        <DepositRow
          deposit={deposit}
          reminderDays={reminderDays}
          asLink
          loanCount={loanCount > 0 ? loanCount : undefined}
          onOpen={(d) => {
            if (onOpenDeposit) onOpenDeposit(d);
            else setDepositOpen(true);
          }}
        />
      </div>
      <p data-testid="tx-detail-deposit-note" className="m-0 px-1 text-sm text-muted-foreground">
        {t('deposit.linkedNote')}
      </p>
      <DepositSheet
        deposit={deposit}
        open={depositOpen}
        onClose={() => setDepositOpen(false)}
        walletBalance={wallets.find((w) => w.id === deposit.walletId)?.balance ?? 0}
        onRemoved={onDone}
        onReopened={onDone}
      />
    </div>
  );
}

function TransactionDetailBody({
  entry,
  wallets,
  categories,
  assets = [],
  onDone,
  onOpenDeposit,
  savingInterest = false,
}: EntryDetailProps & { savingInterest?: boolean }): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const deleteEntry = useDeleteEntry();
  const deleteLoanExpense = useDeleteLoanExpense();
  // Book and sync rows carry reportAmount only for allocated payments, including zero.
  // Keep ordinary cached expenses readable without another transaction request.
  const fundingQuery = usePersonalEntry(entry.id, {
    enabled: entry.type === 'expense' && entry.currency === 'VND' && !entry.fx &&
      (entry.reportAmount !== undefined || !!entry.loanAllocation),
  });
  const allocation = fundingQuery.data ? fundingQuery.data.entry.loanAllocation : entry.loanAllocation;
  const fundingLoading = fundingQuery.isLoading && !entry.loanAllocation;
  const restoreEntries = useRestoreEntries();
  const updateEntry = useUpdateEntry();
  const ruleFromTx = useRuleFromTransaction();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [baselineText, setBaselineText] = useState('');
  const changesPrincipal = Boolean(allocation && (allocation.principal || allocation.extraPrincipal));
  const loanHistory = useLoanHistory(confirmOpen && changesPrincipal ? allocation?.loanId : null);
  const loanAnchor = loanHistory.data && loanBaseline(loanHistory.data);
  const baseline = loanAnchor && entry.date <= loanAnchor.date ? loanAnchor : null;
  const baselineAmount = baseline ? parseLoanAmount(baselineText) : undefined;
  const deletingEntry = deleteEntry.isPending || deleteLoanExpense.isPending;
  const [expanded, setExpanded] = useState<ExpandedEntryField>(null);
  const [localCategoryId, setLocalCategoryId] = useState<string | null>(entry.categoryId);
  const [localWalletId, setLocalWalletId] = useState<string>(entry.walletId);
  const [localDate, setLocalDate] = useState<string>(entry.date);
  const [localTime, setLocalTime] = useState<string | null>(entry.time);
  const [localTags, setLocalTags] = useState<string[]>(entry.tags);
  const [localExclude, setLocalExclude] = useState<boolean>(entry.excludeFromReports);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [repeatError, setRepeatError] = useState<unknown>(null);

  const isRecurring = entry.source === 'recurring';
  const canRepeat =
    entry.source === 'manual' &&
    (entry.type === 'expense' ||
      entry.type === 'income' ||
      entry.type === 'buy' ||
      entry.type === 'transfer_in' ||
      entry.type === 'transfer_out');
  const rulesQuery = useRecurringRules({ enabled: isRecurring });

  // A deposit's outgoing row and its returned principal are changed through the deposit, past ones included.
  // Only the deposit's own categories (the outgoing row and the returned principal) can be linked.
  const depositCandidate =
    (entry.type === 'expense' || entry.type === 'income') && entry.excludeFromReports;
  const entryCategory = categories.find((c) => c.id === entry.categoryId);
  // Without the categories (still loading, or failed) the deposits list itself says whether the row is linked.
  const categoryUnknown = categories.length === 0 && entry.categoryId !== null;
  const mayBeLinked =
    depositCandidate &&
    (categoryUnknown || HIDDEN_PICKER_CATEGORY_KEYS.has(entryCategory?.systemKey ?? ''));
  const depositsQuery = useDeposits(entry.walletId, { status: 'all', enabled: mayBeLinked });
  const linkedDeposit = mayBeLinked
    ? (depositsQuery.data?.deposits.find(
        (d) => d.depositTxId === entry.id || d.principalTxId === entry.id,
      ) ?? null)
    : null;
  // Until we know (or when the lookup failed), keep Repeat / Edit / Delete in place but disabled: a deposit's
  // rows never fall back to a plain edit.
  const linkLookupFailed = mayBeLinked && depositsQuery.isError;
  const linkPending = mayBeLinked && (depositsQuery.isPending || depositsQuery.isError);
  const reminderDays = useDepositReminderDays(linkedDeposit !== null);
  const linkedLoanCount = linkedDeposit
    ? (linkedDeposit.loanLinks?.length ?? (linkedDeposit.loanId ? 1 : 0))
    : 0;
  const [depositOpen, setDepositOpen] = useState(false);

  useEffect(() => {
    setExpanded(null);
    setSaveError(null);
    setRepeatError(null);
    setLocalCategoryId(entry.categoryId);
    setLocalWalletId(entry.walletId);
    setLocalDate(entry.date);
    setLocalTime(entry.time);
    setLocalTags(entry.tags);
    setLocalExclude(entry.excludeFromReports);
  }, [
    entry.id,
    entry.categoryId,
    entry.walletId,
    entry.date,
    entry.time,
    entry.tags,
    entry.excludeFromReports,
  ]);

  const isTransfer = entry.type === 'transfer_in' || entry.type === 'transfer_out';
  const isTrade = entry.type === 'buy' || entry.type === 'sell';
  const isBuy = entry.type === 'buy';
  const isExpense = entry.type === 'expense';
  const isStandardEntry = entry.type === 'expense' || entry.type === 'income';
  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));
  const category = localCategoryId
    ? categories.find((c) => c.id === localCategoryId)
    : undefined;
  const asset = entry.assetId ? assets.find((a) => a.id === entry.assetId) : undefined;
  const assetName = asset?.name ?? entry.assetId ?? '';

  const title = isTransfer
    ? t('personalEntry.transfer')
    : isTrade
      ? isBuy
        ? t('transactions.buyAssetTitle', { asset: assetName })
        : t('transactions.sellAssetTitle', { asset: assetName })
      : category?.name ??
        (isExpense ? t('personalEntry.expense') : t('personalEntry.income'));

  const formattedAmount = formatMoney(Math.abs(entry.amount), entry.currency);
  const signedText = isTransfer
    ? formattedAmount
    : isTrade
      ? isBuy
        ? `\u2212${formattedAmount}`
        : `+${formattedAmount}`
      : isExpense
        ? `\u2212${formattedAmount}`
        : `+${formattedAmount}`;

  const fx = !isTrade ? entry.fx : undefined;
  const ownMoney = isTransfer || isTrade || isOwnSavings(entry);
  const amountTone: 'neutral' | 'danger' | 'success' = ownMoney
    ? 'neutral'
    : isExpense
      ? 'danger'
      : 'success';
  const amountToneClass = ownMoney
    ? 'text-foreground'
    : isExpense
      ? 'text-danger'
      : 'text-success';

  const walletName = walletMap.get(localWalletId) ?? localWalletId;
  const counterpartName = entry.counterpartWalletId
    ? walletMap.get(entry.counterpartWalletId) ?? entry.counterpartWalletId
    : '';
  const cashWalletName = entry.cashWalletId
    ? walletMap.get(entry.cashWalletId) ?? entry.cashWalletId
    : '';

  const walletLine =
    isTransfer && counterpartName
      ? entry.type === 'transfer_out'
        ? `${walletName} \u2192 ${counterpartName}`
        : `${counterpartName} \u2192 ${walletName}`
      : cashWalletName
        ? entry.type === 'sell'
          ? `${walletName} \u2192 ${cashWalletName}`
          : `${cashWalletName} \u2192 ${walletName}`
        : walletName;

  const sameCurrencyWallets = useMemo(
    () => wallets.filter((w) => w.currency === entry.currency && !w.archived),
    [wallets, entry.currency],
  );

  const saveStandardPatch = (
    overrides: Partial<{
      categoryId: string | null;
      walletId: string;
      date: string;
      time: string | null;
      tags: string[];
      excludeFromReports: boolean;
    }>,
    onCollapsed?: () => void,
  ) => {
    if (!isStandardEntry) return;
    const nextCategoryId = overrides.categoryId !== undefined ? overrides.categoryId : localCategoryId;
    const nextWalletId = overrides.walletId !== undefined ? overrides.walletId : localWalletId;
    const nextDate = overrides.date !== undefined ? overrides.date : localDate;
    const nextTime = overrides.time !== undefined ? overrides.time : localTime;
    const nextTags = overrides.tags !== undefined ? overrides.tags : localTags;
    const nextExclude =
      overrides.excludeFromReports !== undefined ? overrides.excludeFromReports : localExclude;
    if (!nextCategoryId) return;

    const prev = {
      categoryId: localCategoryId,
      walletId: localWalletId,
      date: localDate,
      time: localTime,
      tags: localTags,
      exclude: localExclude,
    };
    setSaveError(null);
    setLocalCategoryId(nextCategoryId);
    setLocalWalletId(nextWalletId);
    setLocalDate(nextDate);
    setLocalTime(nextTime);
    setLocalTags(nextTags);
    setLocalExclude(nextExclude);

    const input: EntryInput = {
      type: entry.type === 'income' ? 'income' : 'expense',
      walletId: nextWalletId,
      amount: entry.amount,
      ...(entry.fx ? { fx: entry.fx } : {}),
      categoryId: nextCategoryId,
      date: nextDate,
      time: nextTime,
      note: entry.note,
      tags: nextTags,
      excludeFromReports: nextExclude,
    };

    updateEntry.mutate(
      { id: entry.id, input },
      {
        onSuccess: () => {
          onCollapsed?.();
        },
        onError: (err) => {
          setLocalCategoryId(prev.categoryId);
          setLocalWalletId(prev.walletId);
          setLocalDate(prev.date);
          setLocalTime(prev.time);
          setLocalTags(prev.tags);
          setLocalExclude(prev.exclude);
          setSaveError(err);
        },
      },
    );
  };

  const saveDatetimePatch = (next: { date: string; time: string | null }) => {
    if (next.date === localDate && next.time === localTime) return;
    if (isStandardEntry) {
      saveStandardPatch({ date: next.date, time: next.time });
      return;
    }
    if (!isTrade || !entry.assetId || entry.quantity == null) return;

    const prev = { date: localDate, time: localTime };
    setSaveError(null);
    setLocalDate(next.date);
    setLocalTime(next.time);

    const input: EntryInput = {
      type: entry.type === 'buy' ? 'buy' : 'sell',
      walletId: entry.walletId,
      assetId: entry.assetId,
      quantity: entry.quantity,
      amount: entry.amount,
      date: next.date,
      time: next.time,
      note: entry.note,
      tags: entry.tags,
    };

    updateEntry.mutate(
      { id: entry.id, input },
      {
        onError: (err) => {
          setLocalDate(prev.date);
          setLocalTime(prev.time);
          setSaveError(err);
        },
      },
    );
  };

  const handleEdit = () => {
    onDone();
    navigate(`/entries/${encodeURIComponent(entry.id)}/edit`, {
      state: {
        entry: {
          ...entry,
          ...(fundingQuery.data?.entry ?? {}),
          categoryId: localCategoryId,
          walletId: localWalletId,
          date: localDate,
          time: localTime,
          tags: localTags,
          excludeFromReports: localExclude,
        },
      },
    });
  };

  const handleDelete = async () => {
    if (deletingEntry || fundingLoading || baselineAmount === null || (changesPrincipal && !loanHistory.data)) return;
    try {
      const deleted = allocation
        ? await deleteLoanExpense.mutateAsync({
            id: entry.id,
            previousLoanRevision: loanHistory.data?.revision ?? allocation.revision,
            ...(baselineAmount === undefined ? {} : { previousBaselinePrincipal: baselineAmount }),
          })
        : await deleteEntry.mutateAsync(entry.id);
      setConfirmOpen(false);
      onDone();
      showUndo(
        {
          message: t('transactions.deleted'),
          actionLabel: t('common.undo'),
          onAction: () => {
            void restoreEntries.mutateAsync(deleted).catch(() => {
              if (allocation) showUndo({ message: t('loanExpense.undoFailed') });
            });
          },
        },
        5000,
      );
    } catch {
      // Keep the confirmation open so the mutation error can be shown there.
    }
  };

  const categoriesById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const assetsById = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );
  const matchedRule = useMemo(() => {
    if (!isRecurring || !entry.ruleId) return null;
    return rulesQuery.data?.rules.find((r) => r.id === entry.ruleId) ?? null;
  }, [isRecurring, entry.ruleId, rulesQuery.data?.rules]);

  const handleRepeatThis = async () => {
    setRepeatError(null);
    try {
      const res = await ruleFromTx.mutateAsync(entry.id);
      navigate(`/recurring/${encodeURIComponent(res.rule.id)}`);
    } catch (err) {
      setRepeatError(err);
    }
  };

  const fxRateBase = fx ? fxRateText(t, fx.currency, fx.rate, entry.currency) : null;
  const fxRateValue =
    fx && fxRateBase !== null
      ? fx.rateMode === 'total'
        ? `${fxRateBase} · ${t('fx.originBankTotal')}`
        : fxRateBase
      : null;

  const fxRateFactRow = fx && fxRateValue !== null && (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <span className="text-muted-foreground">{t('fx.rateFactLabel')}</span>
      <span
        data-testid="tx-detail-fx-rate"
        className="font-medium text-foreground tabular-nums text-right"
      >
        {fxRateValue}
      </span>
    </div>
  );

  const dateLabel = formatEntryDayLabel(localDate, t);
  const subtitleParts = [
    walletLine,
    localTime ? `${dateLabel} · ${localTime}` : dateLabel,
  ].filter(Boolean);

  const formattedDatetimeValue = localTime
    ? `${formatFullCalendarDate(localDate)} · ${localTime}`
    : formatFullCalendarDate(localDate);

  const editableDatetimeRow = (
    <div>
      <button
        type="button"
        data-testid="entry-row-field-datetime"
        aria-haspopup={allocation ? undefined : 'dialog'}
        aria-expanded={allocation ? undefined : expanded === 'datetime'}
        onClick={() => {
          if (allocation) handleEdit();
          else setExpanded('datetime');
        }}
        className={FIELD_ROW_CLASS}
      >
        <span className="shrink-0 text-muted-foreground">
          {t('personalEntry.date')}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground tabular-nums">
          <span className="truncate">{formattedDatetimeValue}</span>
          <Icon
            name="chevronRight"
            size={16}
            className="shrink-0 text-muted-foreground"
          />
        </span>
      </button>

      <DateTimePickerSheet
        value={{ date: localDate, time: localTime }}
        timeAuto={false}
        open={expanded === 'datetime'}
        onOpenChange={(open) => setExpanded(open ? 'datetime' : null)}
        onChange={saveDatetimePatch}
      />
    </div>
  );

  return (
    <div className="fsl-tx-detail flex flex-col gap-3 pb-2">
      <p className="m-0 text-xs text-muted-foreground">
        {subtitleParts.join(' · ')}
      </p>

      <div className="rounded-xl bg-secondary px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-foreground truncate">
            {entry.note || title}
          </span>
          {entry.beforeStart && (
            <Pill tone="neutral">{t('wallet.beforeStart')}</Pill>
          )}
        </div>
        {fx ? (
          <div
            data-testid="tx-detail-amount"
            className="fsl-tx-detail__fx flex flex-col items-end shrink-0"
          >
            <span
              className={cn(
                'inline-flex items-baseline text-sm font-semibold tabular-nums whitespace-nowrap',
                amountToneClass,
              )}
            >
              {!isTransfer && <span>{isExpense ? '\u2212' : '+'}</span>}
              <Amount
                value={Math.abs(fx.amount)}
                currency={fx.currency}
                currencyDisplay="code"
                tone={amountTone}
                size="sm"
              />
            </span>
            <Amount
              value={Math.abs(entry.amount)}
              currency={entry.currency}
              approximate={fx.rateMode !== 'total'}
              size="sm"
              className="text-xs font-normal text-muted-foreground"
            />
          </div>
        ) : (
          <span
            data-testid="tx-detail-amount"
            className={cn(
              'text-sm font-semibold tabular-nums shrink-0',
              amountToneClass,
            )}
          >
            {signedText}
          </span>
        )}
      </div>

      {linkLookupFailed && (
        <InlineError
          error={ownLoadError(t('deposit.loadError'))}
          onRetry={() => void depositsQuery.refetch()}
        />
      )}

      {linkedDeposit ? (
        <div className="flex flex-col gap-2">
          <div
            data-testid="tx-detail-deposit"
            className="overflow-hidden rounded-xl border border-border bg-card"
          >
            <DepositRow
              deposit={linkedDeposit}
              reminderDays={reminderDays}
              hideDaysLeft
              loanCount={linkedLoanCount > 0 ? linkedLoanCount : undefined}
              onOpen={(d) => {
                if (onOpenDeposit) onOpenDeposit(d);
                else setDepositOpen(true);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 px-1">
            <DepositStatusPill deposit={linkedDeposit} testId="tx-detail-deposit-status" />
            <p data-testid="tx-detail-deposit-note" className="m-0 text-sm text-muted-foreground">
              {t('deposit.linkedNote')}
            </p>
          </div>
        </div>
      ) : isStandardEntry ? (
        <GroupedList bordered>
          <div>
            <button
              type="button"
              data-testid="entry-row-field-category"
              aria-expanded={expanded === 'category'}
              onClick={() =>
                setExpanded((curr) => (curr === 'category' ? null : 'category'))
              }
              className={FIELD_ROW_CLASS}
            >
              <span className="shrink-0 text-muted-foreground">
                {t('transactions.categoryLabel')}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                {category && (
                  <Icon
                    name={resolveCategoryIcon(
                      category.icon,
                      isExpense ? 'expense' : 'income',
                    )}
                    size={16}
                    className="shrink-0 text-secondary-foreground"
                  />
                )}
                <span className="truncate">
                  {category?.name ?? t('transactions.otherCategory')}
                </span>
                <Icon
                  name="chevronRight"
                  size={16}
                  className="shrink-0 text-muted-foreground"
                />
              </span>
            </button>

            {expanded === 'category' && (
              <div className="border-t border-border px-3 py-3">
                <CategoryPicker
                  type={isExpense ? 'expense' : 'income'}
                  categories={categories}
                  recentIds={[]}
                  value={localCategoryId}
                  onChange={(cid) =>
                    saveStandardPatch({ categoryId: cid }, () => setExpanded(null))
                  }
                />
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              data-testid="entry-row-field-wallet"
              aria-expanded={expanded === 'wallet'}
              onClick={() => {
                if (allocation) handleEdit();
                else setExpanded((curr) => (curr === 'wallet' ? null : 'wallet'));
              }}
              className={FIELD_ROW_CLASS}
            >
              <span className="shrink-0 text-muted-foreground">
                {t('personalEntry.wallet')}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                <span className="truncate">{walletName}</span>
                <Icon
                  name="chevronRight"
                  size={16}
                  className="shrink-0 text-muted-foreground"
                />
              </span>
            </button>

            {expanded === 'wallet' && (
              <div className="border-t border-border divide-y divide-border">
                {sameCurrencyWallets.map((w) => {
                  const selected = localWalletId === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={updateEntry.isPending}
                      onClick={() =>
                        saveStandardPatch({ walletId: w.id }, () => setExpanded(null))
                      }
                      className={cn(
                        'flex w-full min-h-11 items-center justify-between gap-2 px-4 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer bg-transparent border-0',
                        selected ? 'font-semibold text-primary' : 'text-foreground',
                      )}
                    >
                      <span className="truncate">{w.name}</span>
                      {selected && (
                        <Icon name="check" size={16} className="shrink-0 text-primary" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {fxRateFactRow}

          {editableDatetimeRow}

          <div>
            <button
              type="button"
              data-testid="entry-row-field-tags"
              aria-expanded={expanded === 'tags'}
              onClick={() =>
                setExpanded((curr) => (curr === 'tags' ? null : 'tags'))
              }
              className={FIELD_ROW_CLASS}
            >
              <span className="shrink-0 text-muted-foreground">
                {t('personalEntry.tags')}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                <span className="truncate">
                  {localTags.length > 0
                    ? localTags.map((n) => `#${n}`).join(' ')
                    : ''}
                </span>
                <Icon
                  name="chevronRight"
                  size={16}
                  className="shrink-0 text-muted-foreground"
                />
              </span>
            </button>

            {expanded === 'tags' && (
              <div className="border-t border-border px-4 py-3">
                <TagInput
                  value={localTags}
                  onChange={(nextTags) => saveStandardPatch({ tags: nextTags })}
                />
              </div>
            )}
          </div>

          <div className="flex w-full min-h-12 items-center justify-between gap-3 px-4 py-2">
            <Label
              htmlFor="entry-row-exclude-switch"
              className="flex-1 min-h-11 flex items-center text-sm font-normal text-muted-foreground cursor-pointer"
            >
              {t('personalEntry.excludeFromReports')}
            </Label>
            <Switch
              id="entry-row-exclude-switch"
              checked={localExclude}
              disabled={updateEntry.isPending}
              onCheckedChange={(checked) =>
                saveStandardPatch({ excludeFromReports: checked })
              }
              aria-label={t('personalEntry.excludeFromReports')}
            />
          </div>
        </GroupedList>
      ) : (
        <GroupedList bordered>
          {isTrade && assetName && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('personalEntry.asset')}</span>
              <span data-testid="tx-detail-asset" className="font-medium text-foreground text-right">
                {assetName}
              </span>
            </div>
          )}

          {isTrade && entry.quantity != null && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('personalEntry.quantity')}</span>
              <span
                data-testid="tx-detail-quantity"
                className="font-medium text-foreground tabular-nums text-right"
              >
                {asset
                  ? assetQuantityLabel(entry.quantity, asset)
                  : String(entry.quantity)}
              </span>
            </div>
          )}

          {isTrade && asset && entry.quantity != null && entry.quantity > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t('transactions.pricePerUnit', { unit: asset.unit || asset.name })}
              </span>
              <span data-testid="tx-detail-unit-price" className="text-right">
                <Amount
                  value={Math.round((Math.abs(entry.amount) * 10 ** asset.decimals) / entry.quantity)}
                  currency={entry.currency}
                  tone="neutral"
                  size="sm"
                />
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t('personalEntry.wallet')}</span>
            <span className="font-medium text-foreground text-right">{walletLine}</span>
          </div>

          {fxRateFactRow}

          {isTrade ? (
            editableDatetimeRow
          ) : (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('personalEntry.date')}</span>
              <span className="font-medium text-foreground tabular-nums">
                {formattedDatetimeValue}
              </span>
            </div>
          )}

          {entry.note && (
            <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground shrink-0">
                {t('personalEntry.note')}
              </span>
              <span className="font-medium text-foreground text-right break-words">
                {entry.note}
              </span>
            </div>
          )}

          {entry.tags.length > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground shrink-0">
                {t('personalEntry.tags')}
              </span>
              <div className="flex flex-wrap justify-end gap-1.5">
                {entry.tags.map((tag) => (
                  <Pill key={tag} tone="accent" className="text-xs">
                    #{tag}
                  </Pill>
                ))}
              </div>
            </div>
          )}

          {entry.excludeFromReports && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t('personalEntry.excludeFromReports')}
              </span>
              <Icon name="check" size={16} className="text-foreground" />
            </div>
          )}
        </GroupedList>
      )}

      {isRecurring &&
        (matchedRule ? (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <Link
              to={`/recurring/${encodeURIComponent(matchedRule.id)}`}
              data-testid="tx-detail-rule"
              className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm text-foreground no-underline hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
            >
              <Icon name="repeat" size={18} className="shrink-0 text-secondary-foreground" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-foreground truncate">
                  {t('recurring.autoRecordedBy', {
                    name: draftTitle(matchedRule.draft, categoriesById, assetsById, t),
                  })}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {scheduleInWords(matchedRule.schedule, t)}
                </div>
              </div>
              <Icon name="chevronRight" size={16} className="shrink-0 text-muted-foreground" />
            </Link>
          </div>
        ) : !rulesQuery.isPending || !entry.ruleId ? (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div
              data-testid="tx-detail-rule"
              className="flex min-h-12 items-center gap-3 px-4 py-3 text-sm"
            >
              <Icon name="repeat" size={18} className="shrink-0 text-muted-foreground" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-foreground">{t('recurring.markLabel')}</div>
                <div className="text-xs text-muted-foreground">{t('recurring.ruleDeleted')}</div>
              </div>
            </div>
          </div>
        ) : null)}

      {canRepeat && !linkedDeposit && !savingInterest && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <button
            type="button"
            data-testid="tx-detail-repeat"
            disabled={ruleFromTx.isPending || linkPending}
            onClick={() => void handleRepeatThis()}
            className="flex w-full min-h-12 items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-primary bg-transparent border-0 cursor-pointer hover:bg-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
          >
            <Icon name="repeat" size={18} className="shrink-0 text-primary" />
            <span className="flex-1">{t('recurring.repeatThis')}</span>
          </button>
        </div>
      )}

      {repeatError !== null && <InlineError error={repeatError} />}
      {saveError !== null && <InlineError error={saveError} />}
      {allocation && (
        <section className="grid gap-1 rounded-xl bg-card px-4 py-3 text-sm" data-testid="tx-detail-loan-payment">
          <h2 className="font-semibold">{t('loanExpense.paymentDetails')}</h2>
          <dl className="m-0 grid gap-1">
            {([
              ['loanManual.principal', allocation.principal],
              ['loanManual.extraPrincipal', allocation.extraPrincipal],
              ['loanManual.interest', allocation.interest],
              ['loanManual.fee', allocation.fee],
            ] as const).filter(([, amount]) => amount > 0).map(([label, amount]) => (
              <div key={label} className="flex justify-between gap-2">
                <dt>{t(label)}</dt>
                <dd>{formatMoney(amount, 'VND')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {(deleteEntry.error || deleteLoanExpense.error) && <InlineError error={deleteLoanExpense.error ?? deleteEntry.error} />}

      {!linkedDeposit && (
      <div className="flex items-center gap-2 pt-1">
        <Button
          type="button"
          variant="secondary"
          data-testid="tx-detail-edit"
          disabled={linkPending}
          onClick={handleEdit}
          className="flex-1"
        >
          {t('transactions.edit')}
        </Button>
        {!savingInterest && (
          <Button
            type="button"
            variant="ghost"
            data-testid="tx-detail-delete"
            disabled={linkPending}
            onClick={() => setConfirmOpen(true)}
            className="flex-1 text-danger hover:text-danger hover:bg-danger-soft"
          >
            {t('transactions.delete')}
          </Button>
        )}
      </div>
      )}
      {savingInterest && <p className="m-0 px-1 text-sm text-muted-foreground">{t('deposit.interestNote')}</p>}

      <DepositSheet
        deposit={linkedDeposit}
        open={depositOpen && linkedDeposit !== null}
        onClose={() => setDepositOpen(false)}
        walletBalance={wallets.find((w) => w.id === entry.walletId)?.balance ?? 0}
        onRemoved={onDone}
        onReopened={entry.id === linkedDeposit?.principalTxId ? onDone : undefined}
      />

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('transactions.deleteConfirmTitle')}
      >
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-muted-foreground">
            {isTransfer
              ? t('transactions.deleteTransferBody')
              : t(allocation ? 'loanExpense.deleteBody' : 'transactions.deleteConfirmBody')}
          </p>
          {loanHistory.error && <InlineError error={loanHistory.error} />}
          {(deleteLoanExpense.error || deleteEntry.error) && <InlineError error={deleteLoanExpense.error ?? deleteEntry.error} />}
          {baseline && <BaselineField date={baseline.date} value={baselineText} onChange={setBaselineText} />}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              data-testid="tx-delete-confirm"
              loading={deletingEntry}
              disabled={fundingLoading || baselineAmount === null || (changesPrincipal && !loanHistory.data)}
              onClick={() => void handleDelete()}
            >
              {t('transactions.delete')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function TransactionDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { goBack } = useBack('/transactions');

  const stateEntry = (location.state as { entry?: EntryView } | null)?.entry;

  const cachedFromCache = (() => {
    if (!id) return null;
    const cachedLists = queryClient.getQueriesData<ListResponse>({
      queryKey: PERSONAL_LIST_KEY,
    });
    for (const [, data] of cachedLists) {
      if (!data) continue;
      for (const row of data.rows) {
        if (row.kind === 'entry' && row.entry.id === id) {
          return row.entry;
        }
      }
    }
    return null;
  })();

  const txCopy = useTxCopy();
  const copyRow = useMemo(() => {
    if (!id || txCopy.status !== 'ready' || !txCopy.snapshot) return null;
    return txCopy.snapshot.entries.find((e) => e.id === id) ?? null;
  }, [id, txCopy.status, txCopy.snapshot]);

  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const needTagsForCopy = Boolean(copyRow && copyRow.tagIds.length > 0);
  const tagsQuery = useTags({ enabled: needTagsForCopy });

  const copyHydrating = Boolean(
    copyRow && (walletsQuery.isPending || (needTagsForCopy && tagsQuery.isPending)),
  );

  const entryFromCopy = useMemo(() => {
    if (!copyRow || copyHydrating) return null;
    const walletById = new Map((walletsQuery.data?.wallets ?? []).map((w) => [w.id, w]));
    const tagNameById = new Map((tagsQuery.data?.tags ?? []).map((tag) => [tag.id, tag.name]));
    return hydrateEntryView(copyRow, walletById, tagNameById);
  }, [copyRow, copyHydrating, walletsQuery.data?.wallets, tagsQuery.data?.tags]);

  const copyOpening = txCopy.status === 'opening';
  const targetMonth =
    cachedFromCache?.date.slice(0, 7) ?? stateEntry?.date.slice(0, 7) ?? currentMonthLocal();
  const needServerLookup = Boolean(id) && !cachedFromCache && !copyRow && !copyOpening;
  const listQuery = usePersonalList(
    { month: targetMonth },
    { enabled: needServerLookup },
  );

  const entryFromList = useMemo(() => {
    if (!id || !listQuery.data) return null;
    for (const row of listQuery.data.rows) {
      if (row.kind === 'entry' && row.entry.id === id) {
        return row.entry;
      }
    }
    return null;
  }, [id, listQuery.data]);

  const entryQuery = usePersonalEntry(id, {
    enabled: needServerLookup && !entryFromList && listQuery.isSuccess,
  });

  const entry = useMemo(() => {
    if (cachedFromCache) return cachedFromCache;
    if (entryFromCopy) return entryFromCopy;
    if (entryFromList) return entryFromList;
    if (entryQuery.data?.entry) return entryQuery.data.entry;
    return stateEntry ?? null;
  }, [cachedFromCache, entryFromCopy, entryFromList, entryQuery.data?.entry, stateEntry]);

  const isTradeEntry = entry?.type === 'buy' || entry?.type === 'sell';
  const assetsQuery = useAssets({ enabled: isTradeEntry });

  const isEntryLoading =
    !entry &&
    (copyOpening ||
      copyHydrating ||
      (needServerLookup && listQuery.isPending) ||
      (needServerLookup && !entryFromList && listQuery.isSuccess && entryQuery.isPending));

  const serverError = !entry
    ? (listQuery.error ??
        (entryQuery.error && entryQuery.error.status !== 404 ? entryQuery.error : null))
    : null;

  return (
    <Screen title={t('transactions.detailTitle')} back="/transactions">
      <div className="py-4">
        {isEntryLoading || (isTradeEntry && assetsQuery.isPending) ? (
          <SkeletonList rows={4} />
        ) : serverError ? (
          <InlineError
            error={serverError}
            onRetry={() => (listQuery.error ? listQuery.refetch() : entryQuery.refetch())}
          />
        ) : !entry ? (
          <EmptyState
            icon="receipt"
            title={t('personalEntry.notFound')}
            action={
              <Button variant="primary" onClick={goBack}>
                {t('common.back')}
              </Button>
            }
          />
        ) : (
          <TransactionDetailContent
            entry={entry}
            wallets={walletsQuery.data?.wallets ?? []}
            categories={categoriesQuery.data?.categories ?? []}
            assets={assetsQuery.data?.assets ?? []}
            onDone={goBack}
          />
        )}
      </div>
    </Screen>
  );
}
