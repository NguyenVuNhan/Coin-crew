import { useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatMoney, type CurrencyCode, type InboxItemView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { PERSONAL_INBOX_KEY } from '@cc/web-data-access/inbox';
import { useConfirmPlanned } from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { formatDayMonth } from '../../lib/scheduleWords';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatVnTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const vn = new Date(ms + VN_OFFSET_MS);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function sourceLabel(source: string | null | undefined, recurringLabel: string): string {
  if (!source) return recurringLabel;
  switch (source) {
    case 'apple_pay':
      return 'Apple Pay';
    case 'google_wallet':
      return 'Google Wallet';
    case 'sheet':
      return 'Sheet';
    case 'shortcut':
      return 'Shortcut';
    default:
      return source.startsWith('android:') ? source.slice('android:'.length) : source;
  }
}

export interface InboxItemPanelProps {
  item: InboxItemView;
  onConfirmed?: () => void;
  onDismiss?: () => void;
  onOpenDuplicate?: () => void;
}

export function InboxItemPanel({
  item,
  onConfirmed,
  onDismiss,
  onOpenDuplicate,
}: InboxItemPanelProps): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const confirmPlanned = useConfirmPlanned();
  const [error, setError] = useState<unknown>(null);

  const capture = item.capture;
  const amount = capture ? capture.draft.amount : (item.draft?.amount ?? null);
  const currency = (capture?.draft.currency ?? 'VND') as CurrencyCode;
  const isIncome = capture
    ? capture.draft.type === 'income'
    : item.draft?.type === 'income';
  const title = capture
    ? capture.draft.merchant?.trim() || t('inbox.unknownMerchant')
    : item.draft?.note?.trim() || t('inbox.sourceRecurring');
  const time = capture ? formatVnTime(capture.draft.occurredAt) : null;
  const src = capture
    ? sourceLabel(capture.meta.source, t('inbox.sourceRecurring'))
    : t('inbox.sourceRecurring');
  const dateLabel = formatDayMonth(item.dueOn);
  const metaLine = [time, dateLabel, src].filter(Boolean).join(' · ');

  const hasDuplicateFlag = Boolean(capture && capture.flags.length > 0);
  const canConfirm = amount !== null && amount > 0;
  const editHref = `/entries/new?planned=${encodeURIComponent(item.id)}`;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setError(null);
    try {
      await confirmPlanned.mutateAsync({ id: item.id });
      await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
      onConfirmed?.();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div
      data-testid={`inbox-panel-${item.id}`}
      className="fsl-inbox-panel flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <div
          data-testid="inbox-panel-amount"
          className={`text-2xl font-bold tabular-nums ${
            amount === null
              ? 'text-muted-foreground'
              : isIncome
                ? 'text-success'
                : 'text-danger'
          }`}
        >
          {amount === null
            ? t('inbox.flagNeedsAmount')
            : `${isIncome ? '+' : '\u2212'}${formatMoney(amount, currency)}`}
        </div>
        <div className="text-base font-semibold text-foreground truncate">{title}</div>
        {metaLine && (
          <div className="text-sm text-muted-foreground tabular-nums">{metaLine}</div>
        )}
      </div>

      {error !== null && <InlineError error={error} />}

      <div className="flex flex-col gap-2">
        {hasDuplicateFlag && onOpenDuplicate && (
          <Button
            variant="secondary"
            block
            data-testid="inbox-panel-duplicate"
            onClick={onOpenDuplicate}
          >
            {t('inbox.flagDup')}
          </Button>
        )}

        <Button
          variant="primary"
          block
          data-testid="inbox-panel-confirm"
          disabled={!canConfirm || confirmPlanned.isPending}
          loading={confirmPlanned.isPending}
          onClick={handleConfirm}
        >
          {t('inbox.confirmOne')}
        </Button>

        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            variant="ghost"
            href={editHref}
            data-testid="inbox-panel-edit"
            className="min-h-11 px-3 text-primary"
          >
            {t('inbox.editMore')}
          </Button>
          {onDismiss && capture && (
            <Button
              variant="ghost"
              data-testid="inbox-panel-dismiss"
              className="min-h-11 px-3 text-danger"
              onClick={onDismiss}
            >
              {t('inbox.dismiss')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
