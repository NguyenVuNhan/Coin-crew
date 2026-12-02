import type { JSX } from 'react';
import { formatMoney, type DistributionRowView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useBreakdown } from '@cc/web-data-access/allocation';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';

export interface BreakdownSheetProps {
  open: boolean;
  by: 'kind' | 'wallet';
  row: DistributionRowView | null;
  onClose: () => void;
}

function formatPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function BreakdownSheet({
  open,
  by,
  row,
  onClose,
}: BreakdownSheetProps): JSX.Element {
  const t = useT();

  const params =
    open && row
      ? by === 'kind'
        ? { kindId: row.id }
        : { walletId: row.id }
      : null;

  const breakdownQuery = useBreakdown(params, { enabled: open && row !== null });
  const data = breakdownQuery.data;

  const title = row
    ? t('alloc.breakdownTitle', {
        name: row.name,
        amount: formatMoney(row.vnd, 'VND'),
      })
    : '';

  const meta = row
    ? row.targetPct !== null
      ? t('alloc.breakdownMeta', {
          pct: formatPct(row.pct),
          target: formatPct(row.targetPct),
        })
      : t('alloc.breakdownMetaNoTarget', { pct: formatPct(row.pct) })
    : '';

  const txHref =
    by === 'wallet' && row
      ? `/transactions?walletId=${encodeURIComponent(row.id)}`
      : '/transactions';

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div data-testid="alloc-breakdown-sheet" className="flex flex-col gap-3">
        {meta && (
          <p className="m-0 text-xs text-muted-foreground tabular-nums">{meta}</p>
        )}

        {breakdownQuery.isPending && !data && <SkeletonList rows={3} />}

        {breakdownQuery.error && !data && (
          <InlineError
            error={breakdownQuery.error}
            onRetry={breakdownQuery.refetch}
          />
        )}

        {data && (
          <>
            {data.byWallet.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h3 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
                  {by === 'kind'
                    ? t('alloc.breakdownByWallet')
                    : t('alloc.breakdownByKind')}
                </h3>
                <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
                  {data.byWallet.map((item, idx) => (
                    <div
                      key={`${item.walletId}-${item.kindId ?? 'none'}-${idx}`}
                      className="flex items-center gap-3 px-4 py-3 min-h-11"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-foreground truncate">
                          {item.name}
                        </div>
                        {item.pending > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {t('alloc.pendingBuy')}
                          </div>
                        )}
                      </div>
                      <Amount value={item.vnd} currency="VND" size="sm" tone="neutral" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.byAsset.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h3 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
                  {t('alloc.breakdownByAsset')}
                </h3>
                <div className="rounded-xl bg-background divide-y divide-border overflow-hidden">
                  {data.byAsset.map((item, idx) => {
                    const subline =
                      item.pending > 0
                        ? t('alloc.pendingBuy')
                        : by === 'kind'
                          ? item.walletName
                          : item.kindName;
                    return (
                      <div
                        key={`${item.assetId ?? 'cash'}-${item.walletId}-${idx}`}
                        className="flex items-center gap-3 px-4 py-3 min-h-11"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm text-foreground truncate">
                            {item.name}
                          </div>
                          {subline && (
                            <div className="text-xs text-muted-foreground truncate">
                              {subline}
                            </div>
                          )}
                        </div>
                        <Amount value={item.vnd} currency="VND" size="sm" tone="neutral" />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        <Button variant="ghost" block href={txHref} onClick={onClose}>
          {t('alloc.viewTransactions')}
        </Button>
      </div>
    </Sheet>
  );
}
