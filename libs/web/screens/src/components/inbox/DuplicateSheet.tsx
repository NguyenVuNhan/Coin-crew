import { useState, type JSX } from 'react';
import {
  formatMoney,
  type CurrencyCode,
  type DupCandidate,
  type InboxItemView,
  type WalletDetailView,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useResolveDuplicate } from '@cc/web-data-access/inbox';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { formatDayMonth } from '../../lib/scheduleWords';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatVnTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const vn = new Date(ms + VN_OFFSET_MS);
  return `${String(vn.getUTCHours()).padStart(2, '0')}:${String(vn.getUTCMinutes()).padStart(2, '0')}`;
}

export interface DuplicateSheetProps {
  item: InboxItemView | null;
  flag: { kind: DupCandidate['kind']; id: string } | null;
  walletsById: Map<string, WalletDetailView>;
  allItemsById: Map<string, InboxItemView>;
  onClose: () => void;
  onResolved: (same: boolean) => void;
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
  const capture = item?.capture ?? null;
  const currency = (capture?.draft.currency ?? 'VND') as CurrencyCode;
  const amount = capture?.draft.amount ?? null;
  const isIncome = capture?.draft.type === 'income';
  const walletName = capture?.draft.walletId
    ? walletsById.get(capture.draft.walletId)?.name
    : undefined;
  const itemTime = formatVnTime(capture?.draft.occurredAt);
  const itemDate = item ? formatDayMonth(item.dueOn) : '';
  const itemMeta = [itemTime, itemDate, capture?.meta.source, walletName]
    .filter(Boolean)
    .join(' · ');

  const matchedItem = flag?.kind === 'item' ? allItemsById.get(flag.id) : undefined;
  const matchedLabel =
    flag?.kind === 'transaction'
      ? t('inbox.dupMatchTransaction')
      : flag?.kind === 'item'
        ? t('inbox.dupMatchItem')
        : flag?.kind === 'group_expense'
          ? t('inbox.dupMatchGroupExpense')
          : t('inbox.dupMatchGroupPayment');

  const matchedHint =
    flag?.kind === 'transaction'
      ? t('inbox.dupTxHint')
      : flag?.kind === 'item'
        ? t('inbox.dupItemHint')
        : t('inbox.dupGroupHint');

  const handleResolve = async (same: boolean) => {
    if (!item || !flag) return;
    setError(null);
    try {
      await resolveDuplicate.mutateAsync({
        id: item.id,
        matchKind: flag.kind,
        matchId: flag.id,
        same,
      });
      onResolved(same);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const formattedAmount =
    amount !== null
      ? `${isIncome ? '+' : '\u2212'}${formatMoney(amount, currency)}`
      : '—';

  return (
    <Sheet open={open} onClose={onClose} title={t('inbox.dupSheetTitle')}>
      {item && flag && (
        <div
          data-testid="inbox-duplicate-sheet"
          className="fsl-inbox-dup flex flex-col gap-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">
                {t('inbox.dupNewItem')}
              </span>
              <span
                className={`text-base font-semibold tabular-nums ${
                  isIncome ? 'text-success' : 'text-danger'
                }`}
              >
                {formattedAmount}
              </span>
              <span className="text-sm font-semibold text-foreground truncate">
                {capture?.draft.merchant?.trim() || t('inbox.unknownMerchant')}
              </span>
              {itemMeta && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {itemMeta}
                </span>
              )}
            </div>

            <div className="rounded-xl bg-muted/60 border border-border p-3.5 flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">
                {matchedLabel}
              </span>
              <span
                className={`text-base font-semibold tabular-nums ${
                  isIncome ? 'text-success' : 'text-danger'
                }`}
              >
                {formattedAmount}
              </span>
              {matchedItem?.capture ? (
                <>
                  <span className="text-sm font-semibold text-foreground truncate">
                    {matchedItem.capture.draft.merchant?.trim() ||
                      t('inbox.unknownMerchant')}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {[
                      formatVnTime(matchedItem.capture.draft.occurredAt),
                      formatDayMonth(matchedItem.dueOn),
                      matchedItem.capture.meta.source,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </>
              ) : (
                <span className="text-xs text-muted-foreground leading-snug">
                  {matchedHint}
                </span>
              )}
            </div>
          </div>

          {error !== null && <InlineError error={error} />}

          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              block
              data-testid="duplicate-same"
              disabled={resolveDuplicate.isPending}
              loading={resolveDuplicate.isPending}
              onClick={() => handleResolve(true)}
            >
              {t('inbox.dupSame')}
            </Button>
            <Button
              variant="secondary"
              block
              data-testid="duplicate-different"
              disabled={resolveDuplicate.isPending}
              onClick={() => handleResolve(false)}
            >
              {t('inbox.dupDifferent')}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
