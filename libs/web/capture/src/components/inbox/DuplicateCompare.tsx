import type { JSX } from 'react';
import {
  isCurrencyCode,
  vnDate,
  type CurrencyCode,
  type InboxFlagSummary,
  type InboxFlagView,
  type InboxItemView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '../../copy';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { cn } from '@cc/web-ui/lib/utils';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { captureBankTitle, formatInboxSource, formatInboxVnTime } from './InboxRow';

function toCurrencyCode(code: string | null | undefined, fallback: CurrencyCode = 'VND'): CurrencyCode {
  return code && isCurrencyCode(code) ? code : fallback;
}

function formatDateTime(isoOrYmd: string | null | undefined, fallbackYmd?: string | null): string | null {
  if (isoOrYmd) {
    const trimmed = isoOrYmd.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return formatDayMonth(trimmed);
    }
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms)) {
      const time = formatInboxVnTime(trimmed);
      const day = formatDayMonth(vnDate(new Date(ms)));
      return [time, day].filter(Boolean).join(' · ') || null;
    }
  }
  return fallbackYmd ? formatDayMonth(fallbackYmd) : null;
}

function normalizeCompare(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export interface DuplicateCompareProps {
  item: InboxItemView;
  flag: InboxFlagView;
  walletsById: Map<string, WalletDetailView>;
  allItemsById?: Map<string, InboxItemView>;
  pending?: boolean;
  error?: unknown;
  onResolve: (same: boolean) => void;
  containerTestId?: string;
  sameTestId?: string;
  differentTestId?: string;
}

export function DuplicateCompare({
  item,
  flag,
  walletsById,
  allItemsById,
  pending = false,
  error = null,
  onResolve,
  containerTestId = 'duplicate-compare',
  sameTestId = 'duplicate-same',
  differentTestId = 'duplicate-different',
}: DuplicateCompareProps): JSX.Element {
  const t = useT();
  const capture = item.capture;
  const isIncome = capture
    ? capture.draft.type === 'income' || capture.draft.type === 'sell'
    : item.draft?.type === 'income';

  const newAmount = capture ? capture.draft.amount : (item.draft?.amount ?? null);
  const newWallet = capture?.draft.walletId
    ? walletsById.get(capture.draft.walletId)
    : undefined;
  const newCurrency = toCurrencyCode(capture?.draft.currency, newWallet?.currency ?? 'VND');
  const newTitle =
    capture?.draft.merchant?.trim() ||
    (capture ? captureBankTitle(capture) : null) ||
    t('inbox.unknownMerchant');
  const newDateTime = formatDateTime(capture?.draft.occurredAt, item.dueOn);
  const newSource = capture
    ? formatInboxSource(
        capture.meta.source,
        t('inbox.sourceRecurring'),
        capture.draft.tags,
        t('import.source.sheet'),
        t('inbox.sourceTest'),
        t('pictures.row'),
      )
    : t('inbox.sourceRecurring');
  const newPlace = newWallet?.name ?? null;

  // Prefer server-provided summary; fall back to local waiting item when kind === 'item'.
  const fallbackItem = flag.kind === 'item' ? allItemsById?.get(flag.id) : undefined;
  const summary: InboxFlagSummary | null =
    flag.summary ??
    (fallbackItem?.capture && fallbackItem.capture.draft.amount !== null
      ? {
          amount: fallbackItem.capture.draft.amount,
          currency: fallbackItem.capture.draft.currency ?? 'VND',
          title:
            fallbackItem.capture.draft.merchant?.trim() ||
            captureBankTitle(fallbackItem.capture) ||
            null,
          at: fallbackItem.capture.draft.occurredAt || fallbackItem.dueOn,
          walletName: fallbackItem.capture.draft.walletId
            ? (walletsById.get(fallbackItem.capture.draft.walletId)?.name ?? null)
            : null,
          groupName: null,
        }
      : null);

  const matchedAmount = summary ? summary.amount : null;
  const matchedCurrency = summary ? toCurrencyCode(summary.currency) : newCurrency;
  const matchedTitle = summary
    ? summary.title?.trim() || t('inbox.unknownMerchant')
    : null;
  const matchedDateTime = summary ? formatDateTime(summary.at, null) : null;
  const matchedSource =
    flag.kind === 'item' && fallbackItem?.capture
      ? formatInboxSource(
          fallbackItem.capture.meta.source,
          t('inbox.sourceRecurring'),
          fallbackItem.capture.draft.tags,
          t('import.source.sheet'),
          t('inbox.sourceTest'),
          t('pictures.row'),
        )
      : null;
  const matchedPlace = summary
    ? summary.groupName ?? summary.walletName ?? null
    : null;
  const matchedGroupName = summary?.groupName ?? null;
  const matchedIsIncome =
    flag.kind === 'group_payment'
      ? true
      : flag.kind === 'group_expense'
        ? false
        : fallbackItem?.capture
          ? fallbackItem.capture.draft.type === 'income'
          : isIncome;

  const matchedLabel =
    flag.kind === 'transaction'
      ? t('inbox.dupMatchTransaction')
      : flag.kind === 'item'
        ? t('inbox.dupMatchItem')
        : flag.kind === 'group_expense'
          ? matchedGroupName
            ? t('inbox.dupMatchGroupExpenseNamed', { group: matchedGroupName })
            : t('inbox.dupMatchGroupExpense')
          : matchedGroupName
            ? t('inbox.dupMatchGroupPaymentNamed', { group: matchedGroupName })
            : t('inbox.dupMatchGroupPayment');

  const matchedHint =
    flag.kind === 'transaction'
      ? t('inbox.dupTxHint')
      : flag.kind === 'item'
        ? t('inbox.dupItemHint')
        : t('inbox.dupGroupHint');

  // Emphasise fields that differ between the two records.
  const amountDiffers = Boolean(
    newAmount !== null &&
      matchedAmount !== null &&
      (newAmount !== matchedAmount || newCurrency !== matchedCurrency),
  );
  const titleDiffers = Boolean(
    matchedTitle && normalizeCompare(newTitle) !== normalizeCompare(matchedTitle),
  );
  const timeDiffers = Boolean(
    newDateTime && matchedDateTime && newDateTime !== matchedDateTime,
  );
  const placeDiffers = Boolean(
    newPlace &&
      matchedPlace &&
      normalizeCompare(newPlace) !== normalizeCompare(matchedPlace),
  );

  const diffChipClass =
    'bg-warning-soft text-warning-foreground rounded-md px-1.5 py-0.5 font-semibold';

  return (
    <div
      data-testid={containerTestId}
      data-duplicate-compare="true"
      className="fsl-inbox-dup flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        {/* Card 1: New item */}
        <div
          data-testid="duplicate-card-new"
          className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1.5"
        >
          <span className="text-xs font-semibold text-muted-foreground">
            {t('inbox.dupNewItem')}
          </span>
          <div
            data-diff={amountDiffers ? 'true' : undefined}
            className={cn(
              'w-fit',
              amountDiffers && 'bg-warning-soft rounded-md px-1.5 py-0.5',
            )}
          >
            {newAmount !== null ? (
              <Amount
                value={isIncome ? newAmount : -newAmount}
                currency={newCurrency}
                size="lg"
                tone={isIncome ? 'success' : 'danger'}
              />
            ) : (
              <span className="text-lg font-semibold text-muted-foreground tabular-nums">
                —
              </span>
            )}
          </div>
          <span
            data-diff={titleDiffers ? 'true' : undefined}
            className={cn(
              'text-sm font-semibold text-foreground truncate w-fit max-w-full',
              titleDiffers && diffChipClass,
            )}
          >
            {newTitle}
          </span>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
            {newDateTime && (
              <span
                data-diff={timeDiffers ? 'true' : undefined}
                className={cn(timeDiffers && diffChipClass)}
              >
                {newDateTime}
              </span>
            )}
            {newDateTime && newSource && <span aria-hidden="true">·</span>}
            {newSource && <span>{newSource}</span>}
            {newPlace && (
              <>
                {(newDateTime || newSource) && <span aria-hidden="true">·</span>}
                <span
                  data-diff={placeDiffers ? 'true' : undefined}
                  className={cn(placeDiffers && diffChipClass)}
                >
                  {newPlace}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Card 2: Matched record */}
        <div
          data-testid="duplicate-card-matched"
          className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1.5"
        >
          <span className="text-xs font-semibold text-muted-foreground">
            {matchedLabel}
          </span>
          {summary && matchedAmount !== null ? (
            <>
              <div
                data-diff={amountDiffers ? 'true' : undefined}
                className={cn(
                  'w-fit',
                  amountDiffers && 'bg-warning-soft rounded-md px-1.5 py-0.5',
                )}
              >
                <Amount
                  value={matchedIsIncome ? matchedAmount : -matchedAmount}
                  currency={matchedCurrency}
                  size="lg"
                  tone={matchedIsIncome ? 'success' : 'danger'}
                />
              </div>
              {matchedTitle && (
                <span
                  data-diff={titleDiffers ? 'true' : undefined}
                  className={cn(
                    'text-sm font-semibold text-foreground truncate w-fit max-w-full',
                    titleDiffers && diffChipClass,
                  )}
                >
                  {matchedTitle}
                </span>
              )}
              {(matchedDateTime || matchedSource || matchedPlace) && (
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                  {matchedDateTime && (
                    <span
                      data-diff={timeDiffers ? 'true' : undefined}
                      className={cn(timeDiffers && diffChipClass)}
                    >
                      {matchedDateTime}
                    </span>
                  )}
                  {matchedSource && (
                    <>
                      {matchedDateTime && <span aria-hidden="true">·</span>}
                      <span>{matchedSource}</span>
                    </>
                  )}
                  {matchedPlace && (
                    <>
                      {(matchedDateTime || matchedSource) && (
                        <span aria-hidden="true">·</span>
                      )}
                      <span
                        data-diff={placeDiffers ? 'true' : undefined}
                        className={cn(placeDiffers && diffChipClass)}
                      >
                        {matchedPlace}
                      </span>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <span className="text-xs text-muted-foreground leading-snug">
              {matchedHint}
            </span>
          )}
        </div>
      </div>

      {error !== null && <InlineError error={error} />}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Button
            variant="primary"
            block
            data-testid={sameTestId}
            disabled={pending}
            loading={pending}
            onClick={() => onResolve(true)}
          >
            {t('inbox.dupSame')}
          </Button>
          <p className="m-0 text-xs text-muted-foreground text-center">
            {t('inbox.dupSameDesc')}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <Button
            variant="secondary"
            block
            data-testid={differentTestId}
            disabled={pending}
            onClick={() => onResolve(false)}
          >
            {t('inbox.dupDifferent')}
          </Button>
          <p className="m-0 text-xs text-muted-foreground text-center">
            {t('inbox.dupDifferentDesc')}
          </p>
        </div>
      </div>
    </div>
  );
}
