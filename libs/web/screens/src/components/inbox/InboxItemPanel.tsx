import { useEffect, useId, useMemo, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CURRENCIES,
  formatMoney,
  type CategoryView,
  type CurrencyCode,
  type EntryInput,
  type InboxItemView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  PERSONAL_INBOX_KEY,
  useDismissInboxItem,
  useInbox,
  useResolveDuplicate,
} from '@cc/web-data-access/inbox';
import {
  useCategories,
  usePersonalList,
  useWalletDetails,
} from '@cc/web-data-access/personalMoney';
import { useConfirmPlanned } from '@cc/web-data-access/recurring';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import {
  evaluateAmountExpression,
  formatKeypadValue,
  sanitizeAmountInput,
} from '../AmountField';
import { CategoryPicker } from '../CategoryPicker';
import { categoryIconName } from '../categoryIcon';
import { WalletIcon } from '../WalletIcon';
import { formatDayMonth } from '../../lib/scheduleWords';
import {
  CaptureClue,
  CaptureRawSheet,
  appendForeignNote,
  estimateForeignToWallet,
  formatForeignOriginal,
  isoToVnDateTime,
} from './CaptureClue';
import { DuplicateCompare } from './DuplicateCompare';
import { formatInboxSource, formatInboxVnTime } from './InboxRow';

export interface InboxItemPanelProps {
  item: InboxItemView;
  variant?: 'panel' | 'card';
  onDone?: () => void;
  onConfirmed?: () => void;
  onDismiss?: () => void;
  onLater?: () => void;
  onOpenDuplicate?: () => void;
  onDuplicateResolved?: (same: boolean) => void;
}

export function InboxItemPanel({
  item,
  variant = 'panel',
  onDone,
  onConfirmed,
  onDismiss,
  onLater,
  onDuplicateResolved,
}: InboxItemPanelProps): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const confirmPlanned = useConfirmPlanned();
  const dismissItem = useDismissInboxItem();
  const resolveDuplicate = useResolveDuplicate();
  const walletsQuery = useWalletDetails();
  const categoriesQuery = useCategories();
  const inboxQuery = useInbox();

  const allWallets = useMemo(
    () => walletsQuery.data?.wallets ?? [],
    [walletsQuery.data?.wallets],
  );
  const activeWallets = useMemo(
    () => allWallets.filter((w) => !w.archived),
    [allWallets],
  );
  const categories = useMemo(
    () => categoriesQuery.data?.categories ?? [],
    [categoriesQuery.data?.categories],
  );
  const recentIds = useMemo(
    () => categoriesQuery.data?.recentIds ?? [],
    [categoriesQuery.data?.recentIds],
  );

  const capture = item.capture;
  const isIncome = capture
    ? capture.draft.type === 'income'
    : item.draft?.type === 'income';
  const entryType: 'expense' | 'income' = isIncome ? 'income' : 'expense';
  const initialWalletId = capture
    ? (capture.draft.walletId ?? '')
    : (item.draft?.walletId ?? '');
  const initialCategoryId = capture
    ? capture.draft.categoryId
    : (item.draft?.categoryId ?? null);

  const amountInputId = useId();
  const [walletId, setWalletId] = useState<string>(initialWalletId);
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [amountExpr, setAmountExpr] = useState<string>('');
  const [amountTouched, setAmountTouched] = useState<boolean>(false);
  const [amountFocused, setAmountFocused] = useState<boolean>(false);
  const [walletSheetOpen, setWalletSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const selectedWallet = useMemo(
    () =>
      walletId
        ? allWallets.find((w) => w.id === walletId)
        : capture
          ? undefined
          : (activeWallets.find((w) => w.isDefault) ?? activeWallets[0]),
    [allWallets, activeWallets, walletId, capture],
  );

  const walletCurrency: CurrencyCode = selectedWallet?.currency ?? 'VND';
  const draftCurrencyRaw = capture?.draft.currency ?? null;
  const isForeignToWallet = Boolean(
    capture && draftCurrencyRaw && draftCurrencyRaw !== walletCurrency,
  );

  const fxHistoryQuery = usePersonalList(
    { walletId: selectedWallet?.id, recent: 20 },
    { enabled: isForeignToWallet && Boolean(selectedWallet?.id) },
  );

  const fxEstimate = useMemo(() => {
    if (!isForeignToWallet || !capture || !selectedWallet) return null;
    return estimateForeignToWallet({
      foreignMinor: capture.draft.amount,
      fromCurrency: capture.draft.currency,
      toCurrency: selectedWallet.currency,
      recentRows: fxHistoryQuery.data?.rows,
      wallets: allWallets,
    });
  }, [isForeignToWallet, capture, selectedWallet, fxHistoryQuery.data?.rows, allWallets]);

  // Reset local form state whenever a different item is shown in the panel.
  useEffect(() => {
    const cap = item.capture;
    const nextWalletId = cap ? (cap.draft.walletId ?? '') : (item.draft?.walletId ?? '');
    const nextCategoryId = cap ? cap.draft.categoryId : (item.draft?.categoryId ?? null);
    setWalletId(nextWalletId);
    setCategoryId(nextCategoryId);
    setAmountTouched(false);
    setAmountFocused(false);
    setError(null);
    setWalletSheetOpen(false);
    setCategorySheetOpen(false);
    setRawOpen(false);

    const w = nextWalletId
      ? allWallets.find((itemW) => itemW.id === nextWalletId)
      : cap
        ? undefined
        : (activeWallets.find((itemW) => itemW.isDefault) ?? activeWallets[0]);
    const wCur: CurrencyCode = w?.currency ?? 'VND';
    const rawAmt = cap ? cap.draft.amount : (item.draft?.amount ?? null);
    const foreign = Boolean(cap?.draft.currency && cap.draft.currency !== wCur);

    if (foreign) {
      setAmountExpr('');
    } else if (rawAmt !== null && rawAmt > 0) {
      setAmountExpr(formatKeypadValue(rawAmt, wCur));
    } else {
      setAmountExpr('');
    }
  }, [item.id, walletsQuery.isPending]);

  // Apply estimated VND amount once recent history loads for a foreign-currency item.
  useEffect(() => {
    if (!isForeignToWallet || amountTouched || !fxEstimate) return;
    if (amountExpr !== '') return;
    setAmountExpr(formatKeypadValue(fxEstimate.estimatedMinor, walletCurrency));
  }, [isForeignToWallet, amountTouched, fxEstimate, amountExpr, walletCurrency]);

  const evaluatedAmount = evaluateAmountExpression(amountExpr, walletCurrency);
  const selectedCategory = useMemo(
    () => (categoryId ? categories.find((c) => c.id === categoryId) : undefined),
    [categories, categoryId],
  );

  const title = capture
    ? capture.draft.merchant?.trim() || selectedCategory?.name || t('inbox.unknownMerchant')
    : item.draft?.note?.trim() || t('inbox.sourceRecurring');
  const time = capture ? formatInboxVnTime(capture.draft.occurredAt) : null;
  const src = capture
    ? formatInboxSource(capture.meta.source, t('inbox.sourceRecurring'))
    : t('inbox.sourceRecurring');
  const dateLabel = formatDayMonth(item.dueOn);
  const metaLine = [time, dateLabel, src].filter(Boolean).join(' · ');

  const primaryFlag = capture?.flags[0] ?? null;
  const hasDuplicateFlag = Boolean(primaryFlag);
  const editHref = `/entries/new?planned=${encodeURIComponent(item.id)}`;

  const foreignOriginal =
    isForeignToWallet && capture?.draft.amount && capture.draft.currency
      ? formatForeignOriginal(capture.draft.amount, capture.draft.currency)
      : null;

  const recentCategories = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const result: CategoryView[] = [];
    for (const id of recentIds) {
      const cat = byId.get(id);
      if (!cat || cat.hidden || cat.type !== entryType) continue;
      result.push(cat);
      if (result.length >= 4) break;
    }
    return result;
  }, [categories, recentIds, entryType]);

  const effectiveWalletId = selectedWallet?.id ?? '';
  const canConfirm = capture
    ? evaluatedAmount !== null &&
      evaluatedAmount > 0 &&
      Boolean(effectiveWalletId) &&
      Boolean(categoryId)
    : evaluatedAmount !== null && evaluatedAmount > 0;

  let confirmBlockReason: string | null = null;
  if (hasDuplicateFlag) {
    confirmBlockReason = t('inbox.reasonCheckDuplicate');
  } else if (!canConfirm) {
    if (capture && !effectiveWalletId) {
      confirmBlockReason = t('inbox.reasonNeedWallet');
    } else if (evaluatedAmount === null || evaluatedAmount <= 0) {
      confirmBlockReason = isForeignToWallet
        ? t('inbox.reasonNeedForeignAmount', { currency: walletCurrency })
        : t('inbox.reasonNeedAmount');
    } else if (capture && !categoryId) {
      confirmBlockReason = t('inbox.reasonNeedCategory');
    }
  }

  const handleConfirm = async () => {
    if (!canConfirm || evaluatedAmount === null) return;
    setError(null);
    try {
      if (capture) {
        const { date, time: vnTime } = isoToVnDateTime(capture.draft.occurredAt, item.dueOn);
        const baseNote = capture.draft.note ?? capture.draft.merchant ?? '';
        const finalNote = foreignOriginal
          ? appendForeignNote(baseNote, foreignOriginal)
          : baseNote.trim();
        const entry: EntryInput = {
          type: entryType,
          walletId: effectiveWalletId,
          categoryId: categoryId!,
          amount: evaluatedAmount,
          date,
          time: vnTime,
          note: finalNote || null,
          tags: capture.draft.tags ?? [],
        };
        await confirmPlanned.mutateAsync({ id: item.id, input: { entry } });
      } else {
        await confirmPlanned.mutateAsync({ id: item.id });
      }
      await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
      onConfirmed?.();
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const handleDismiss = async () => {
    if (onDismiss) {
      onDismiss();
      return;
    }
    if (!capture) return;
    setError(null);
    try {
      await dismissItem.mutateAsync({ id: item.id });
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const handleResolveDuplicate = async (same: boolean) => {
    if (!primaryFlag) return;
    setError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: item.id,
        matchKind: primaryFlag.kind,
        matchId: primaryFlag.id,
        same,
      });
      onDuplicateResolved?.(same);
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const walletsById = useMemo(() => {
    const map = new Map<string, WalletDetailView>();
    for (const w of allWallets) map.set(w.id, w);
    return map;
  }, [allWallets]);

  const allItemsById = useMemo(() => {
    const map = new Map<string, InboxItemView>();
    for (const d of inboxQuery.data?.days ?? []) {
      for (const it of d.items) map.set(it.id, it);
    }
    for (const it of inboxQuery.data?.notPayment ?? []) map.set(it.id, it);
    for (const it of inboxQuery.data?.dismissed ?? []) map.set(it.id, it);
    return map;
  }, [inboxQuery.data]);

  const isCard = variant === 'card';
  const amountInvalid = amountExpr.length > 0 && evaluatedAmount === null;
  const amountToneClass = isIncome ? 'text-success' : 'text-danger';
  const isForeignEmptyVnd =
    isForeignToWallet && walletCurrency === 'VND' && amountExpr === '';
  const showGroupedOverlay = !amountFocused && evaluatedAmount !== null;

  const amountBox = (
    <div
      data-testid="inbox-panel-amount"
      className={cn(
        'w-full rounded-xl bg-card border border-transparent px-4 py-3 flex items-center justify-between gap-3 min-h-16 transition-colors',
        'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
        amountInvalid &&
          'border-destructive ring-[3px] ring-destructive/20 focus-within:border-destructive focus-within:ring-destructive/20',
      )}
    >
      <Label
        htmlFor={amountInputId}
        className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer"
      >
        {t('personalEntry.amountBoxLabel')}
      </Label>
      <div className="relative flex items-baseline justify-end gap-1 flex-1 min-w-0">
        <Input
          id={amountInputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={t('personalEntry.amountBoxLabel')}
          aria-invalid={amountInvalid || undefined}
          data-testid="inbox-panel-amount-input"
          value={amountExpr}
          placeholder={
            isForeignEmptyVnd ? t('inbox.foreignAmountPlaceholder') : '0'
          }
          onFocus={() => setAmountFocused(true)}
          onBlur={() => {
            setAmountFocused(false);
            if (evaluatedAmount !== null) {
              const formatted = formatKeypadValue(evaluatedAmount, walletCurrency);
              if (formatted !== amountExpr) {
                setAmountExpr(formatted);
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (evaluatedAmount !== null) {
                const formatted = formatKeypadValue(evaluatedAmount, walletCurrency);
                if (formatted !== amountExpr) {
                  setAmountExpr(formatted);
                }
              }
            }
          }}
          onChange={(e) => {
            const next = sanitizeAmountInput(e.target.value, walletCurrency);
            if (next !== amountExpr) {
              setAmountExpr(next);
              setAmountTouched(true);
              setError(null);
            }
          }}
          className={cn(
            'h-11 min-h-11 border-0 shadow-none bg-transparent px-0 py-0 text-right text-2xl font-bold tabular-nums focus-visible:ring-0 focus-visible:border-transparent aria-invalid:ring-0 aria-invalid:border-transparent placeholder:text-muted-foreground placeholder:font-medium',
            isForeignEmptyVnd && 'placeholder:text-base',
            showGroupedOverlay
              ? 'text-transparent caret-foreground selection:bg-transparent'
              : amountExpr
                ? amountToneClass
                : 'text-foreground',
          )}
        />
        {showGroupedOverlay && evaluatedAmount !== null && (
          <span
            data-testid="inbox-panel-amount-display"
            aria-hidden="true"
            className={cn(
              'pointer-events-none select-none absolute inset-y-0 right-0 flex items-center text-2xl font-bold tabular-nums',
              amountToneClass,
            )}
          >
            {formatMoney(evaluatedAmount, walletCurrency)}
          </span>
        )}
        {!showGroupedOverlay && !isForeignEmptyVnd && (
          <span
            aria-hidden="true"
            className={cn(
              'text-2xl font-bold tabular-nums shrink-0 select-none',
              amountExpr ? amountToneClass : 'text-muted-foreground font-medium',
            )}
          >
            {CURRENCIES[walletCurrency].symbol}
          </span>
        )}
      </div>
    </div>
  );

  const recentChipsRow =
    recentCategories.length > 0 ? (
      <div
        data-testid="inbox-recent-categories"
        className="fsl-inbox-panel__recent-cats flex flex-wrap items-center gap-2"
      >
        {recentCategories.map((cat) => {
          const active = categoryId === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`inbox-recent-cat-${cat.id}`}
              aria-pressed={active}
              onClick={() => {
                setCategoryId(cat.id);
                setError(null);
              }}
              className={cn(
                'min-h-11 px-3 rounded-full text-sm font-medium inline-flex items-center gap-1.5 border cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-secondary text-secondary-foreground border-primary/30 font-semibold'
                  : 'bg-card text-foreground border-border hover:bg-muted',
              )}
            >
              <Icon
                name={categoryIconName(cat.icon, entryType)}
                size={15}
                className={cn(
                  'shrink-0',
                  active ? 'text-secondary-foreground' : 'text-muted-foreground',
                )}
              />
              <span className="truncate max-w-[140px]">{cat.name}</span>
            </button>
          );
        })}
      </div>
    ) : null;

  const mainBody =
    hasDuplicateFlag && primaryFlag ? (
      <div className="flex flex-col gap-3">
        {confirmBlockReason && (
          <p
            data-testid="inbox-panel-confirm-reason"
            className="m-0 text-xs font-medium text-warning-foreground"
          >
            {confirmBlockReason}
          </p>
        )}
        <DuplicateCompare
          item={item}
          flag={primaryFlag}
          walletsById={walletsById}
          allItemsById={allItemsById}
          pending={resolveDuplicate.isPending}
          error={error}
          onResolve={(same) => void handleResolveDuplicate(same)}
          containerTestId="inbox-panel-duplicate-cards"
          sameTestId="inbox-panel-dup-same"
          differentTestId="inbox-panel-dup-different"
        />
      </div>
    ) : (
      <>
        {isCard ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              {metaLine && (
                <div className="text-xs text-muted-foreground tabular-nums">{metaLine}</div>
              )}
              <div
                data-testid="inbox-card-title"
                className="text-lg font-semibold text-foreground leading-snug break-words"
              >
                {title}
              </div>
            </div>
            {amountBox}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {amountBox}
            <div className="px-1 flex flex-col gap-0.5">
              <div className="text-base font-semibold text-foreground truncate">{title}</div>
              {metaLine && (
                <div className="text-sm text-muted-foreground tabular-nums">{metaLine}</div>
              )}
            </div>
          </div>
        )}

        {isForeignToWallet && foreignOriginal && (
          <div
            data-testid="capture-fx-estimate"
            className="fsl-capture-fx rounded-xl bg-warning-soft text-warning-foreground px-3.5 py-2.5 text-sm flex flex-col gap-1"
          >
            {fxEstimate ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <span>{t('inbox.fxEstimate', { original: foreignOriginal })}:</span>
                <Amount
                  value={fxEstimate.estimatedMinor}
                  currency={walletCurrency}
                  size="sm"
                  tone="neutral"
                  className="text-warning-foreground"
                />
              </span>
            ) : (
              <span>
                {t('inbox.fxNoRate', {
                  original: foreignOriginal,
                  currency: walletCurrency,
                })}
              </span>
            )}
          </div>
        )}

        {capture && (
          <CaptureClue
            clue={capture.meta.clue}
            merchantKey={capture.meta.merchantKey}
            occurredAt={capture.draft.occurredAt}
            categories={categories}
          />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="inbox-panel-wallet-chip"
            onClick={() => setWalletSheetOpen(true)}
            className={cn(
              'min-h-11 px-3.5 rounded-full text-sm inline-flex items-center gap-2 border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selectedWallet
                ? 'bg-muted text-foreground font-medium hover:bg-accent'
                : 'bg-warning-soft text-warning-foreground font-semibold hover:bg-warning-soft/80',
            )}
          >
            {selectedWallet ? (
              <WalletIcon icon={selectedWallet.icon} size="xs" />
            ) : (
              <Icon name="wallet" size={16} className="text-warning-foreground shrink-0" />
            )}
            <span className="truncate max-w-[160px]">
              {selectedWallet ? selectedWallet.name : t('inbox.pickWallet')}
            </span>
            <Icon
              name="chevronDown"
              size={16}
              className={cn(
                'shrink-0',
                selectedWallet ? 'text-muted-foreground' : 'text-warning-foreground',
              )}
            />
          </button>

          <button
            type="button"
            data-testid="inbox-panel-category-chip"
            onClick={() => setCategorySheetOpen(true)}
            className={cn(
              'min-h-11 px-3.5 rounded-full bg-muted text-foreground text-sm font-medium inline-flex items-center gap-2 border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              !selectedCategory && 'text-muted-foreground',
            )}
          >
            <Icon
              name={
                selectedCategory
                  ? categoryIconName(selectedCategory.icon, entryType)
                  : 'tag'
              }
              size={16}
              className="text-muted-foreground shrink-0"
            />
            <span className="truncate max-w-[160px]">
              {selectedCategory ? selectedCategory.name : t('inbox.pickCategory')}
            </span>
            <Icon name="chevronDown" size={16} className="text-muted-foreground shrink-0" />
          </button>
        </div>

        {recentChipsRow}

        {error !== null && <InlineError error={error} />}
      </>
    );

  const confirmActionBlock = !hasDuplicateFlag ? (
    <div className="flex flex-col gap-1.5">
      {confirmBlockReason && (
        <p
          data-testid="inbox-panel-confirm-reason"
          className="m-0 text-xs text-muted-foreground text-center"
        >
          {confirmBlockReason}
        </p>
      )}
      <Button
        variant="primary"
        block
        data-testid="inbox-panel-confirm"
        disabled={!canConfirm || confirmPlanned.isPending}
        loading={confirmPlanned.isPending}
        onClick={() => void handleConfirm()}
      >
        {t('inbox.confirmOne')}
      </Button>
    </div>
  ) : null;

  const secondaryLinks = (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 pt-1',
        isCard ? 'justify-center' : 'justify-between',
      )}
    >
      {isCard && (onDismiss || capture) && (
        <Button
          variant="ghost"
          data-testid="inbox-panel-dismiss"
          disabled={dismissItem.isPending}
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void handleDismiss()}
        >
          {t('inbox.dismiss')}
        </Button>
      )}

      <Button
        variant="ghost"
        href={editHref}
        data-testid="inbox-panel-edit"
        className="min-h-11 px-3 text-primary"
      >
        {t('inbox.editMore')}
      </Button>

      {capture?.hasRaw && (
        <Button
          variant="ghost"
          data-testid="capture-raw-link"
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => setRawOpen(true)}
        >
          {t('inbox.viewRaw')}
        </Button>
      )}

      {!isCard && (onDismiss || capture) && (
        <Button
          variant="ghost"
          data-testid="inbox-panel-dismiss"
          disabled={dismissItem.isPending}
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void handleDismiss()}
        >
          {t('inbox.dismiss')}
        </Button>
      )}
    </div>
  );

  return (
    <div
      data-testid={`inbox-panel-${item.id}`}
      className="fsl-inbox-panel flex flex-col gap-4"
    >
      {isCard ? (
        <>
          <div
            data-testid={`inbox-card-${item.id}`}
            className="fsl-inbox-card__surface rounded-xl bg-card border border-border p-5 flex flex-col gap-4"
          >
            {mainBody}
          </div>

          <div className="fsl-inbox-card__actions flex flex-col gap-2.5">
            {confirmActionBlock}
            {onLater && (
              <Button
                variant="secondary"
                block
                data-testid="inbox-card-later"
                onClick={onLater}
              >
                {t('inbox.later')}
              </Button>
            )}
            {secondaryLinks}
          </div>
        </>
      ) : (
        <>
          {mainBody}
          {confirmActionBlock}
          {secondaryLinks}
        </>
      )}

      {/* Wallet picker Sheet (same pattern as EntryPage) */}
      <Sheet
        open={walletSheetOpen}
        onClose={() => setWalletSheetOpen(false)}
        title={t('personalEntry.pickWallet')}
      >
        <div data-testid="wallet-picker-list" className="flex flex-col divide-y divide-border">
          {activeWallets.map((w) => {
            const isSelected = w.id === selectedWallet?.id;
            return (
              <button
                key={w.id}
                type="button"
                data-testid={`wallet-option-${w.id}`}
                onClick={() => {
                  setWalletId(w.id);
                  setWalletSheetOpen(false);
                }}
                className="min-h-11 px-2 py-3 flex items-center justify-between gap-3 bg-transparent border-x-0 border-t-0 text-left cursor-pointer hover:bg-muted rounded-xl"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <WalletIcon icon={w.icon} size="sm" />
                  <div className="flex flex-col min-w-0">
                    <span className="text-base font-medium text-foreground truncate">{w.name}</span>
                    <span className="text-xs text-muted-foreground">{w.currency}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Amount value={w.balance} currency={w.currency} size="sm" tone="neutral" />
                  {isSelected && <Icon name="check" size={18} className="text-primary" />}
                </div>
              </button>
            );
          })}
        </div>
      </Sheet>

      {/* Category picker Sheet (reusing EntryPage's CategoryPicker) */}
      <Sheet
        open={categorySheetOpen}
        onClose={() => setCategorySheetOpen(false)}
        title={t('personalEntry.pickCategory')}
      >
        <CategoryPicker
          type={entryType}
          categories={categories}
          recentIds={recentIds}
          wallet={
            selectedWallet
              ? { id: selectedWallet.id, kind: selectedWallet.kind }
              : undefined
          }
          value={categoryId}
          onChange={(cid) => {
            setCategoryId(cid);
            setCategorySheetOpen(false);
          }}
        />
      </Sheet>

      <CaptureRawSheet
        itemId={item.id}
        open={rawOpen}
        onClose={() => setRawOpen(false)}
      />
    </div>
  );
}
