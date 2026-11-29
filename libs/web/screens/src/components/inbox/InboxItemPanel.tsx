import { useEffect, useMemo, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  isCurrencyCode,
  type CurrencyCode,
  type EntryInput,
  type InboxItemView,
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
import { cn } from '@cc/web-ui/lib/utils';
import {
  AmountField,
  evaluateAmountExpression,
  formatKeypadValue,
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
import { formatInboxSource, formatInboxVnTime } from './InboxRow';

export interface InboxItemPanelProps {
  item: InboxItemView;
  onDone?: () => void;
  onConfirmed?: () => void;
  onDismiss?: () => void;
  onOpenDuplicate?: () => void;
}

export function InboxItemPanel({
  item,
  onDone,
  onConfirmed,
  onDismiss,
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

  const [walletId, setWalletId] = useState<string>(initialWalletId);
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [amountExpr, setAmountExpr] = useState<string>('');
  const [amountTouched, setAmountTouched] = useState<boolean>(false);
  const [walletSheetOpen, setWalletSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const selectedWallet = useMemo(
    () =>
      allWallets.find((w) => w.id === walletId) ??
      activeWallets.find((w) => w.isDefault) ??
      activeWallets[0],
    [allWallets, activeWallets, walletId],
  );

  const walletCurrency: CurrencyCode = selectedWallet?.currency ?? 'VND';
  const draftCurrencyRaw = capture?.draft.currency ?? null;
  const draftCurrency: CurrencyCode =
    draftCurrencyRaw && isCurrencyCode(draftCurrencyRaw)
      ? draftCurrencyRaw
      : walletCurrency;
  const isForeignToWallet = Boolean(
    capture && draftCurrencyRaw && selectedWallet && draftCurrencyRaw !== selectedWallet.currency,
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
    setError(null);
    setWalletSheetOpen(false);
    setCategorySheetOpen(false);
    setRawOpen(false);

    const w =
      allWallets.find((itemW) => itemW.id === nextWalletId) ??
      activeWallets.find((itemW) => itemW.isDefault) ??
      activeWallets[0];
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

  const effectiveWalletId = selectedWallet?.id ?? '';
  const canConfirm = capture
    ? evaluatedAmount !== null &&
      evaluatedAmount > 0 &&
      Boolean(effectiveWalletId) &&
      Boolean(categoryId)
    : evaluatedAmount !== null && evaluatedAmount > 0;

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
      onDone?.();
    } catch (err) {
      setError(err);
    }
  };

  const matchedLabel =
    primaryFlag?.kind === 'transaction'
      ? t('inbox.dupMatchTransaction')
      : primaryFlag?.kind === 'item'
        ? t('inbox.dupMatchItem')
        : primaryFlag?.kind === 'group_expense'
          ? t('inbox.dupMatchGroupExpense')
          : t('inbox.dupMatchGroupPayment');

  const matchedHint =
    primaryFlag?.kind === 'transaction'
      ? t('inbox.dupTxHint')
      : primaryFlag?.kind === 'item'
        ? t('inbox.dupItemHint')
        : t('inbox.dupGroupHint');

  const rawAmount = capture ? capture.draft.amount : (item.draft?.amount ?? null);

  const matchedItem =
    primaryFlag?.kind === 'item'
      ? inboxQuery.data?.days.flatMap((d) => d.items).find((i) => i.id === primaryFlag.id)
      : undefined;
  const matchedLine = matchedItem?.capture
    ? [
        matchedItem.capture.draft.merchant,
        formatInboxVnTime(matchedItem.capture.draft.occurredAt),
        formatInboxSource(matchedItem.capture.meta.source, t('inbox.sourceRecurring')),
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <div
      data-testid={`inbox-panel-${item.id}`}
      className="fsl-inbox-panel flex flex-col gap-4"
    >
      {hasDuplicateFlag && primaryFlag ? (
        <div
          data-testid="inbox-panel-duplicate-cards"
          className="flex flex-col gap-3"
        >
          <div className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">
              {t('inbox.dupNewItem')}
            </span>
            {rawAmount !== null ? (
              <Amount
                value={isIncome ? rawAmount : -rawAmount}
                currency={draftCurrency}
                size="lg"
                tone={isIncome ? 'success' : 'danger'}
              />
            ) : (
              <span className="text-lg font-semibold text-muted-foreground tabular-nums">—</span>
            )}
            <span className="text-sm font-semibold text-foreground truncate">{title}</span>
            {metaLine && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {[metaLine, selectedWallet?.name].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>

          <div className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">
              {matchedLabel}
            </span>
            {rawAmount !== null ? (
              <Amount
                value={isIncome ? rawAmount : -rawAmount}
                currency={draftCurrency}
                size="lg"
                tone={isIncome ? 'success' : 'danger'}
              />
            ) : (
              <span className="text-lg font-semibold text-muted-foreground tabular-nums">—</span>
            )}
            {matchedLine && (
              <span className="text-sm font-semibold text-foreground truncate">{matchedLine}</span>
            )}
            <span className="text-xs text-muted-foreground leading-snug">
              {matchedHint}
            </span>
          </div>

          {error !== null && <InlineError error={error} />}

          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              block
              data-testid="inbox-panel-dup-same"
              disabled={resolveDuplicate.isPending}
              loading={resolveDuplicate.isPending}
              onClick={() => void handleResolveDuplicate(true)}
            >
              {t('inbox.dupSame')}
            </Button>
            <Button
              variant="secondary"
              block
              data-testid="inbox-panel-dup-different"
              disabled={resolveDuplicate.isPending}
              onClick={() => void handleResolveDuplicate(false)}
            >
              {t('inbox.dupDifferent')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <AmountField
              label={t('personalEntry.amountBoxLabel')}
              value={amountExpr}
              currency={walletCurrency}
              tone={isIncome ? 'success' : 'danger'}
              testId="inbox-panel-amount"
              inputTestId="inbox-panel-amount-input"
              onChange={(next) => {
                setAmountExpr(next);
                setAmountTouched(true);
                setError(null);
              }}
            />
            <div className="px-1 flex flex-col gap-0.5">
              <div className="text-base font-semibold text-foreground truncate">{title}</div>
              {metaLine && (
                <div className="text-sm text-muted-foreground tabular-nums">{metaLine}</div>
              )}
            </div>
          </div>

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
                'min-h-11 px-3.5 rounded-full bg-muted text-foreground text-sm font-medium inline-flex items-center gap-2 border-0 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                !selectedWallet && 'text-muted-foreground',
              )}
            >
              {selectedWallet ? (
                <WalletIcon icon={selectedWallet.icon} size="xs" />
              ) : (
                <Icon name="wallet" size={16} className="text-muted-foreground" />
              )}
              <span className="truncate max-w-[160px]">
                {selectedWallet ? selectedWallet.name : t('inbox.pickWallet')}
              </span>
              <Icon name="chevronDown" size={16} className="text-muted-foreground shrink-0" />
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

          {error !== null && <InlineError error={error} />}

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
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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

        {(onDismiss || capture) && (
          <Button
            variant="ghost"
            data-testid="inbox-panel-dismiss"
            disabled={dismissItem.isPending}
            className="min-h-11 px-3 text-danger"
            onClick={() => void handleDismiss()}
          >
            {t('inbox.dismiss')}
          </Button>
        )}
      </div>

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
