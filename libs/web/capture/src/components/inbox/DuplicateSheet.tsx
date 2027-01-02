import { useState, type JSX } from 'react';
import {
  formatMoney,
  isCurrencyCode,
  vnDate,
  type CurrencyCode,
  type InboxFlagView,
  type InboxItemView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '../../copy';
import { useResolveDuplicate } from '@cc/web-data-access/inbox';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { formatDayMonth } from '@cc/web-shared/lib/scheduleWords';
import { DuplicateCompare } from './DuplicateCompare';
import { captureBankTitle, formatInboxSource, formatInboxVnTime } from './InboxRow';

function toCurrencyCode(
  code: string | null | undefined,
  fallback: CurrencyCode = 'VND',
): CurrencyCode {
  return code && isCurrencyCode(code) ? code : fallback;
}

function formatConflictDateTime(
  isoOrYmd: string | null | undefined,
  fallbackYmd?: string | null,
): string | null {
  if (isoOrYmd) {
    const trimmed = isoOrYmd.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return formatDayMonth(trimmed);
    }
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms)) {
      const time = formatInboxVnTime(trimmed);
      const day = formatDayMonth(vnDate(new Date(ms)));
      return [day, time].filter(Boolean).join(' · ') || null;
    }
  }
  return fallbackYmd ? formatDayMonth(fallbackYmd) : null;
}

export interface ConflictCompareProps {
  item: InboxItemView;
  flag: InboxFlagView;
  walletsById: Map<string, WalletDetailView>;
  pending?: boolean;
  error?: unknown;
  onUseSheet: () => void;
  onKeepOld: () => void;
  onKeepBoth: () => void;
  onLater?: () => void;
}

export function ConflictCompare({
  item,
  flag,
  walletsById,
  pending = false,
  error = null,
  onUseSheet,
  onKeepOld,
  onKeepBoth,
  onLater,
}: ConflictCompareProps): JSX.Element {
  const t = useT();
  const capture = item.capture;
  const draftType = capture?.draft.type ?? null;
  const isTransfer = draftType === 'transfer';
  const isIncome = draftType === 'income' || draftType === 'sell';

  const wallet = capture?.draft.walletId
    ? walletsById.get(capture.draft.walletId)
    : undefined;
  const toWallet = capture?.draft.toWalletId
    ? walletsById.get(capture.draft.toWalletId)
    : undefined;
  const sheetCurrency = toCurrencyCode(
    capture?.draft.currency,
    wallet?.currency ?? 'VND',
  );
  const sheetAmount = capture?.draft.amount ?? null;
  const sheetTypeLabel =
    draftType === 'transfer'
      ? t('import.transferLabel')
      : draftType === 'buy'
        ? t('import.buyLabel')
        : draftType === 'sell'
          ? t('import.sellLabel')
          : draftType === 'income'
            ? t('import.incomeLabel')
            : t('import.expenseLabel');

  const sheetDetail =
    isTransfer && wallet && toWallet
      ? `${wallet.name} → ${toWallet.name}`
      : capture?.draft.merchant?.trim() || (capture ? captureBankTitle(capture) : null) || wallet?.name || null;
  const sheetDateTime = formatConflictDateTime(
    capture?.draft.occurredAt,
    item.dueOn,
  );
  const sheetSource = capture
    ? formatInboxSource(
        capture.meta.source,
        t('inbox.sourceRecurring'),
        capture.draft.tags,
        t('import.source.sheet'),
        t('inbox.sourceTest'),
        t('pictures.row'),
      )
    : null;
  const sheetMeta = [sheetDateTime, sheetSource].filter(Boolean).join(' · ');

  const summary = flag.summary ?? null;
  const matchedCurrency = toCurrencyCode(summary?.currency, sheetCurrency);
  const matchedDateTime = summary ? formatConflictDateTime(summary.at, null) : null;
  const matchedMeta = [matchedDateTime, summary?.walletName ?? null]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-testid="inbox-conflict-compare"
      className="fsl-inbox-conflict flex flex-col gap-4"
    >
      <div>
        <Pill tone="warning">{t('import.conflictPill')}</Pill>
      </div>

      <div className="flex flex-col gap-3">
        <div
          data-testid="conflict-card-sheet"
          className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1.5"
        >
          <span className="text-xs font-semibold text-muted-foreground">
            {t('import.conflictInSheet')}
          </span>
          <div className="text-sm text-foreground">
            <strong className="font-semibold">{sheetTypeLabel}</strong>
            {sheetDetail ? ` · ${sheetDetail}` : ''}
          </div>
          {sheetAmount !== null && (
            <div className="text-base font-semibold tabular-nums text-foreground">
              {isTransfer ? (
                formatMoney(sheetAmount, sheetCurrency)
              ) : (
                <Amount
                  value={isIncome ? sheetAmount : -sheetAmount}
                  currency={sheetCurrency}
                  size="md"
                  tone={isIncome ? 'success' : 'danger'}
                />
              )}
            </div>
          )}
          {sheetMeta && (
            <div className="text-xs text-muted-foreground tabular-nums">
              {sheetMeta}
            </div>
          )}
        </div>

        <div
          data-testid="conflict-card-ledger"
          className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1.5"
        >
          <span className="text-xs font-semibold text-muted-foreground">
            {t('import.conflictInLedger')}
          </span>
          {summary ? (
            <>
              <div className="text-sm font-semibold text-foreground">
                {summary.title?.trim() || t('inbox.dupMatchTransaction')}
              </div>
              <Amount
                value={-summary.amount}
                currency={matchedCurrency}
                size="md"
                tone="danger"
              />
              {matchedMeta && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  {matchedMeta}
                </div>
              )}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('inbox.dupTxHint')}
            </span>
          )}
        </div>
      </div>

      {error !== null && <InlineError error={error} />}

      <div className="flex flex-col gap-2.5">
        <Button
          variant="primary"
          block
          data-testid="dup-use-sheet"
          disabled={pending}
          loading={pending}
          onClick={onUseSheet}
        >
          {t('import.conflictUseSheet')}
        </Button>
        <Button
          variant="secondary"
          block
          data-testid="dup-keep-old"
          disabled={pending}
          onClick={onKeepOld}
        >
          {t('import.conflictKeepOld')}
        </Button>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
          <Button
            variant="ghost"
            data-testid="dup-keep-both"
            disabled={pending}
            onClick={onKeepBoth}
            className="min-h-11 px-3 text-primary"
          >
            {t('import.conflictKeepBoth')}
          </Button>
          {onLater && (
            <Button
              variant="ghost"
              data-testid="inbox-card-later"
              disabled={pending}
              onClick={onLater}
              className="min-h-11 px-3 text-muted-foreground"
            >
              {t('import.conflictLater')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export interface DuplicateSheetProps {
  item: InboxItemView | null;
  flag: InboxFlagView | null;
  walletsById: Map<string, WalletDetailView>;
  allItemsById: Map<string, InboxItemView>;
  onClose: () => void;
  onResolved: (same: boolean, replaced?: boolean) => void;
}

export function DuplicateSheet({
  item,
  flag,
  walletsById,
  allItemsById,
  onClose,
  onResolved,
}: DuplicateSheetProps): JSX.Element {
  const t = useT();
  const resolveDuplicate = useResolveDuplicate();
  const [error, setError] = useState<unknown>(null);

  const open = Boolean(item && flag);

  const handleResolve = async (same: boolean, replace?: boolean) => {
    if (!item || !flag) return;
    setError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: item.id,
        matchKind: flag.kind,
        matchId: flag.id,
        same,
        ...(replace ? { replace: true } : {}),
      });
      onResolved(same, replace);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('inbox.dupSheetTitle')}>
      {item && flag && (
        flag.conflict ? (
          <ConflictCompare
            item={item}
            flag={flag}
            walletsById={walletsById}
            pending={resolveDuplicate.isPending}
            error={error}
            onUseSheet={() => void handleResolve(true, true)}
            onKeepOld={() => void handleResolve(true, false)}
            onKeepBoth={() => void handleResolve(false, false)}
          />
        ) : (
          <DuplicateCompare
            item={item}
            flag={flag}
            walletsById={walletsById}
            allItemsById={allItemsById}
            pending={resolveDuplicate.isPending}
            error={error}
            onResolve={(same) => void handleResolve(same)}
            containerTestId="inbox-duplicate-sheet"
            sameTestId="duplicate-same"
            differentTestId="duplicate-different"
          />
        )
      )}
    </Sheet>
  );
}
