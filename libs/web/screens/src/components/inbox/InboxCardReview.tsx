import { useMemo, type JSX } from 'react';
import type { InboxItemView, WalletDetailView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InboxItemPanel } from './InboxItemPanel';
import { isInboxItemFine } from './InboxRow';
import { canQuickConfirm } from './quickConfirm';

export interface InboxCardReviewProps {
  /** Waiting items in list order (newest first); reversed internally to oldest first. */
  waitingItems: InboxItemView[];
  walletsById: Map<string, WalletDetailView>;
  sessionConfirmed: number;
  skippedIds: ReadonlySet<string>;
  resolvedIds: ReadonlySet<string>;
  passCompleted: number;
  batchPending?: boolean;
  onConfirmedItem: (item: InboxItemView) => void;
  onLaterItem: (item: InboxItemView) => void;
  onDismissItem: (item: InboxItemView) => void;
  onDuplicateResolved: (item: InboxItemView, same: boolean) => void;
  onConfirmFineBatch: (fineIds: string[]) => Promise<void>;
  onReviewSkipped: () => void;
}

export function InboxCardReview({
  waitingItems,
  walletsById,
  sessionConfirmed,
  skippedIds,
  resolvedIds,
  passCompleted,
  batchPending = false,
  onConfirmedItem,
  onLaterItem,
  onDismissItem,
  onDuplicateResolved,
  onConfirmFineBatch,
  onReviewSkipped,
}: InboxCardReviewProps): JSX.Element {
  const t = useT();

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
        (it) => isInboxItemFine(it) && canQuickConfirm(it, walletsById),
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

  return (
    <div data-testid="inbox-card-review" className="fsl-inbox-card flex flex-col gap-4">
      <div
        role="progressbar"
        aria-valuenow={current}
        aria-valuemin={0}
        aria-valuemax={total}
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

      <InboxItemPanel
        item={currentItem}
        variant="card"
        onConfirmed={() => onConfirmedItem(currentItem)}
        onLater={() => onLaterItem(currentItem)}
        onDismiss={() => onDismissItem(currentItem)}
        onDuplicateResolved={(same) => onDuplicateResolved(currentItem, same)}
      />
    </div>
  );
}
