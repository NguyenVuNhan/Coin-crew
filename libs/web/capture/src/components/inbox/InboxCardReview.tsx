import { useMemo, useState, type JSX } from 'react';
import {
  formatMoney,
  type CurrencyCode,
  type InboxImportGroup,
  type InboxItemView,
  type RecurringRuleView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '../../copy';
import { useResolveDuplicate } from '@cc/web-data-access/inbox';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { formatImportDateRange } from '../../lib/importFormat';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { ConflictCompare } from './DuplicateSheet';
import { InboxItemPanel } from './InboxItemPanel';
import {
  captureBankTitle,
  formatImportGroupLabel,
  formatInboxSource,
  formatInboxVnTime,
  isInboxItemFine,
} from './InboxRow';
import { canQuickConfirm } from './quickConfirm';

export interface InboxCardReviewProps {
  /** Waiting items in list order (newest first); reversed internally to oldest first. */
  waitingItems: InboxItemView[];
  walletsById: Map<string, WalletDetailView>;
  rulesById?: Map<string, RecurringRuleView>;
  importGroup?: InboxImportGroup | null;
  sessionConfirmed: number;
  skippedIds: ReadonlySet<string>;
  resolvedIds: ReadonlySet<string>;
  passCompleted: number;
  batchPending?: boolean;
  onViewList?: () => void;
  onConfirmedItem: (item: InboxItemView) => void;
  onPlannedResolved?: (item: InboxItemView, message: string) => void;
  onLaterItem: (item: InboxItemView) => void;
  onDismissItem: (item: InboxItemView) => void;
  onDuplicateResolved: (
    item: InboxItemView,
    same: boolean,
    replaced?: boolean,
  ) => void;
  onConfirmFineBatch: (fineIds: string[]) => Promise<void>;
  onReviewSkipped: () => void;
}

export function InboxCardReview({
  waitingItems,
  walletsById,
  rulesById,
  importGroup = null,
  sessionConfirmed,
  skippedIds,
  resolvedIds,
  passCompleted,
  batchPending = false,
  onViewList,
  onConfirmedItem,
  onPlannedResolved,
  onLaterItem,
  onDismissItem,
  onDuplicateResolved,
  onConfirmFineBatch,
  onReviewSkipped,
}: InboxCardReviewProps): JSX.Element {
  const t = useT();
  const resolveDuplicate = useResolveDuplicate();
  const [conflictError, setConflictError] = useState<unknown>(null);

  const orderedWaiting = useMemo(
    () => [...waitingItems].reverse().filter((it) => !resolvedIds.has(it.id)),
    [waitingItems, resolvedIds],
  );

  const activeQueue = useMemo(
    () => orderedWaiting.filter((it) => !skippedIds.has(it.id)),
    [orderedWaiting, skippedIds],
  );

  const skippedWaiting = useMemo(
    () => orderedWaiting.filter((it) => skippedIds.has(it.id)),
    [orderedWaiting, skippedIds],
  );

  const fineItems = useMemo(
    () =>
      activeQueue.filter(
        (it) =>
          isInboxItemFine(it) &&
          (it.capture?.meta.source === 'sheet' || canQuickConfirm(it, walletsById)),
      ),
    [activeQueue, walletsById],
  );

  if (activeQueue.length === 0) {
    const hasSkipped = skippedWaiting.length > 0;
    const bodyText =
      sessionConfirmed > 0
        ? t(
            sessionConfirmed === 1
              ? 'inbox.doneConfirmed_one'
              : 'inbox.doneConfirmed',
            { count: sessionConfirmed },
          )
        : t('inbox.doneBody');

    return (
      <div
        data-testid="inbox-card-done"
        className="fsl-inbox-card-done rounded-xl bg-card border border-border p-5 flex flex-col gap-4"
      >
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden="true"
            className="size-12 rounded-2xl bg-success-soft text-success grid place-items-center shrink-0"
          >
            <Icon name="circleCheck" size={24} />
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="m-0 text-base font-semibold text-foreground">
              {t('inbox.doneTitle')}
            </h2>
            <p
              data-testid="inbox-card-done-summary"
              className="m-0 text-sm text-muted-foreground tabular-nums"
            >
              {bodyText}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {hasSkipped && (
            <Button
              variant="primary"
              block
              data-testid="inbox-card-review-skipped"
              onClick={onReviewSkipped}
            >
              {t(
                skippedWaiting.length === 1
                  ? 'inbox.reviewSkipped_one'
                  : 'inbox.reviewSkipped',
                { count: skippedWaiting.length },
              )}
            </Button>
          )}
          <Button
            variant={hasSkipped ? 'secondary' : 'primary'}
            block
            href="/"
            data-testid="inbox-done-home"
          >
            {t('inbox.backToBook')}
          </Button>
        </div>
      </div>
    );
  }

  const currentItem = activeQueue[0]!;
  const total = passCompleted + activeQueue.length;
  const current = passCompleted + 1;
  const progressPct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  const importHeaderText = importGroup
    ? [
        formatImportGroupLabel(importGroup, t),
        formatImportDateRange(importGroup.firstDate, importGroup.lastDate),
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  const conflictFlag =
    currentItem.capture?.flags.find((f) => f.conflict) ?? null;

  const handleResolveConflict = async (same: boolean, replace?: boolean) => {
    if (!conflictFlag) return;
    setConflictError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: currentItem.id,
        matchKind: conflictFlag.kind,
        matchId: conflictFlag.id,
        same,
        ...(replace ? { replace: true } : {}),
      });
      onDuplicateResolved(currentItem, same, replace);
    } catch (err) {
      setConflictError(err);
    }
  };

  const renderConflictCard = () => {
    if (!conflictFlag || !currentItem.capture) return null;
    const cap = currentItem.capture;
    const wallet = cap.draft.walletId ? walletsById.get(cap.draft.walletId) : undefined;
    const toWallet = cap.draft.toWalletId
      ? walletsById.get(cap.draft.toWalletId)
      : undefined;
    const currency = (cap.draft.currency ?? wallet?.currency ?? 'VND') as CurrencyCode;
    const time = formatInboxVnTime(cap.draft.occurredAt);
    const src = formatInboxSource(
      cap.meta.source,
      t('inbox.sourceRecurring'),
      cap.draft.tags,
      t('import.source.sheet'),
      t('inbox.sourceTest'),
      t('pictures.row'),
    );
    const metaLine = [formatDayMonth(currentItem.dueOn), time, src]
      .filter(Boolean)
      .join(' · ');
    const title =
      cap.draft.merchant?.trim() ||
      captureBankTitle(cap) ||
      (wallet && toWallet
        ? `${wallet.name} → ${toWallet.name}`
        : t('import.transferLabel'));

    return (
      <div
        data-testid={`inbox-card-${currentItem.id}`}
        className="fsl-inbox-card__surface rounded-xl bg-card border border-border p-5 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          {metaLine && (
            <div className="text-xs text-muted-foreground tabular-nums">{metaLine}</div>
          )}
          <div
            data-testid="inbox-card-title"
            className="text-lg font-semibold text-foreground leading-snug break-words"
          >
            {title}
          </div>
          {cap.draft.amount !== null && (
            <div className="text-2xl font-bold text-foreground tabular-nums">
              {formatMoney(cap.draft.amount, currency)}
            </div>
          )}
        </div>

        <ConflictCompare
          item={currentItem}
          flag={conflictFlag}
          walletsById={walletsById}
          pending={resolveDuplicate.isPending}
          error={conflictError}
          onUseSheet={() => void handleResolveConflict(true, true)}
          onKeepOld={() => void handleResolveConflict(true, false)}
          onKeepBoth={() => void handleResolveConflict(false, false)}
          onLater={() => onLaterItem(currentItem)}
        />
      </div>
    );
  };

  return (
    <div data-testid="inbox-card-review" className="fsl-inbox-card flex flex-col gap-4">
      {importHeaderText && (
        <div
          data-testid="inbox-card-import-header"
          className="flex items-center justify-between gap-2 px-1"
        >
          <span className="text-sm font-semibold text-foreground tabular-nums line-clamp-2">
            {importHeaderText}
          </span>
          {onViewList && (
            <Button
              variant="ghost"
              data-testid="inbox-card-view-list"
              onClick={onViewList}
              className="min-h-11 px-2 text-xs text-primary shrink-0"
            >
              {t('import.viewList')}
            </Button>
          )}
        </div>
      )}

      <div
        role="progressbar"
        aria-label={t('inbox.cardProgressLabel')}
        aria-valuenow={current}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuetext={t('inbox.cardProgressValue', { current, total })}
        data-testid="inbox-card-progress"
        className="h-1 w-full rounded-full bg-muted overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-primary transition-all duration-150 ease-out motion-reduce:transition-none"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {fineItems.length > 0 && (
        <button
          type="button"
          data-testid="inbox-card-fine-banner"
          disabled={batchPending}
          onClick={() => void onConfirmFineBatch(fineItems.map((it) => it.id))}
          className="fsl-inbox-card__banner min-h-11 w-full rounded-xl bg-secondary text-secondary-foreground px-4 py-2.5 text-sm font-semibold flex items-center justify-between gap-2 border-0 cursor-pointer hover:bg-secondary/80 disabled:opacity-50 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="tabular-nums">
            {t(
              fineItems.length === 1
                ? 'inbox.fineBanner_one'
                : 'inbox.fineBanner',
              { count: fineItems.length },
            )}
          </span>
          <Icon name="circleCheck" size={18} className="shrink-0" />
        </button>
      )}

      {conflictFlag ? (
        renderConflictCard()
      ) : (
        <InboxItemPanel
          item={currentItem}
          rule={currentItem.ruleId ? rulesById?.get(currentItem.ruleId) : undefined}
          variant="card"
          waitingItems={waitingItems}
          onConfirmed={() => onConfirmedItem(currentItem)}
          onPlannedResolved={(message) => onPlannedResolved?.(currentItem, message)}
          onLater={() => onLaterItem(currentItem)}
          onDismiss={() => onDismissItem(currentItem)}
          onDuplicateResolved={(same) => onDuplicateResolved(currentItem, same)}
        />
      )}
    </div>
  );
}
