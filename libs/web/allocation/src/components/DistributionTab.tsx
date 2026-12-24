import { useMemo, useState, type FormEvent, type JSX } from 'react';
import { useNavigate } from 'react-router';
import { formatMoney, parseVnd } from '@cc/core';
import { type DistributionRowView, type DistributionUnratedWalletView } from '@cc/core-allocation';
import { useT } from '../copy';
import { useDistribution } from '../data/allocation';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { usePlannedItems } from '@cc/web-data-access/recurring';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';
import { KindBars } from './KindBars';
import { BreakdownSheet } from './BreakdownSheet';
import { RateSheet, type RateSheetWallet } from './RateSheet';

export function DistributionTab(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();

  const [by, setBy] = useState<'kind' | 'wallet'>('kind');
  const [freeText, setFreeText] = useState('');
  const [selectedRow, setSelectedRow] = useState<DistributionRowView | null>(null);
  const [rateTarget, setRateTarget] = useState<DistributionUnratedWalletView | null>(null);

  const distQuery = useDistribution(by);
  const walletsQuery = useWalletDetails();
  const dist = distQuery.data;

  const waitingSuggestionId = dist?.waitingSuggestionId ?? null;
  const plannedQuery = usePlannedItems({ enabled: Boolean(waitingSuggestionId) });

  const waitingItem = useMemo(() => {
    if (!waitingSuggestionId) return null;
    return (plannedQuery.data?.items ?? []).find((item) => item.id === waitingSuggestionId) ?? null;
  }, [waitingSuggestionId, plannedQuery.data?.items]);

  const walletBalanceById = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of walletsQuery.data?.wallets ?? []) {
      map.set(w.id, w.balance);
    }
    return map;
  }, [walletsQuery.data?.wallets]);

  const parsedFreeAmount = freeText.trim() !== '' ? parseVnd(freeText.trim()) : null;

  const handleFreeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (parsedFreeAmount === null || parsedFreeAmount <= 0) return;
    navigate(`/allocation/suggest?amount=${parsedFreeAmount}`);
  };

  const rateSheetWallet: RateSheetWallet | null = rateTarget
    ? {
        walletId: rateTarget.walletId,
        name: rateTarget.name,
        currency: rateTarget.currency,
        balance: walletBalanceById.get(rateTarget.walletId) ?? 0,
      }
    : null;

  if (distQuery.isPending && !dist) {
    return <SkeletonList rows={4} />;
  }

  if (distQuery.error && !dist) {
    return <InlineError error={distQuery.error} onRetry={distQuery.refetch} />;
  }

  if (!dist) {
    return <></>;
  }

  const waitingMeta = (waitingItem?.meta ?? {}) as Record<string, unknown>;
  const waitingAmount = typeof waitingMeta.amount === 'number' ? waitingMeta.amount : 0;
  const waitingName =
    typeof waitingMeta.name === 'string' && waitingMeta.name.trim() !== ''
      ? waitingMeta.name
      : typeof waitingMeta.label === 'string' && waitingMeta.label.trim() !== ''
        ? waitingMeta.label
        : t('alloc.plannedSuggestionTitle');

  const paydayHref = waitingSuggestionId
    ? `/allocation/suggest?itemId=${encodeURIComponent(waitingSuggestionId)}`
    : '/allocation/suggest';

  return (
    <div className="flex flex-col gap-4 w-full">
      {/* Payday card — only while an alloc_suggestion waits */}
      {waitingSuggestionId && (
        <div
          data-testid="alloc-payday-card"
          className="rounded-xl bg-card border border-border p-4 flex flex-col gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="size-9 rounded-full bg-warning-soft text-warning-foreground flex items-center justify-center shrink-0">
              <Icon name="wallet" size={18} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm text-foreground">
                {t('alloc.paydayTitle', { name: waitingName })}
              </div>
              {dist.plan && (
                <div className="text-xs text-muted-foreground">
                  {t('alloc.paydayReady', { plan: dist.plan.name })}
                </div>
              )}
            </div>
          </div>
          <Button variant="primary" block href={paydayHref}>
            {waitingAmount > 0
              ? t('alloc.paydayAction', { amount: formatMoney(waitingAmount, 'VND') })
              : t('alloc.plannedSuggestionTitle')}
          </Button>
        </div>
      )}

      {/* Free cash box when a plan exists; EmptyState when no plan yet */}
      {dist.plan ? (
        <div className="rounded-xl bg-card p-4 flex flex-col gap-2">
          <div className="font-semibold text-sm text-foreground">
            {t('alloc.freeTitle')}
          </div>
          <form onSubmit={handleFreeSubmit} className="flex items-center gap-2">
            <Input
              data-testid="alloc-free-amount"
              type="text"
              inputMode="decimal"
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder={t('alloc.freePlaceholder')}
              aria-label={t('alloc.freeTitle')}
              className="flex-1 min-h-11 rounded-xl text-base tabular-nums"
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={parsedFreeAmount === null || parsedFreeAmount <= 0}
              className="min-h-11 shrink-0"
            >
              {t('alloc.freeAction')}
            </Button>
          </form>
          <div className="text-xs text-muted-foreground">
            {t('alloc.freePlanHint', { plan: dist.plan.name })}
          </div>
        </div>
      ) : (
        <EmptyState
          icon="pie-chart"
          title={t('alloc.noPlanTitle')}
          action={
            <Button variant="primary" block href="/allocation/plans">
              {t('alloc.noPlanCta')}
            </Button>
          }
        />
      )}

      {/* Held section header + gear */}
      <div className="flex items-center gap-2 px-1">
        <h2 className="m-0 flex-1 text-sm font-semibold text-muted-foreground">
          {t('alloc.heldSection')}
        </h2>
        <Button
          variant="ghost"
          href="/allocation/plans"
          aria-label={t('alloc.plansSettingsAria')}
          title={t('alloc.plansSettingsAria')}
          className="size-11 p-0 text-muted-foreground shrink-0"
        >
          <Icon name="settings" size={20} />
        </Button>
      </div>

      {/* By kind | By wallet segmented switch */}
      <div className="flex bg-muted rounded-full p-1 gap-1">
        <button
          type="button"
          aria-pressed={by === 'kind'}
          onClick={() => setBy('kind')}
          className={cn(
            'flex-1 min-h-11 rounded-full text-sm font-semibold transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            by === 'kind'
              ? 'bg-card text-foreground shadow-xs'
              : 'bg-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t('alloc.byKind')}
        </button>
        <button
          type="button"
          aria-pressed={by === 'wallet'}
          onClick={() => setBy('wallet')}
          className={cn(
            'flex-1 min-h-11 rounded-full text-sm font-semibold transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            by === 'wallet'
              ? 'bg-card text-foreground shadow-xs'
              : 'bg-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t('alloc.byWallet')}
        </button>
      </div>

      {/* Bars or empty held note */}
      {dist.rows.length === 0 ? (
        <div className="rounded-xl bg-card p-4 text-sm text-muted-foreground">
          {t('alloc.emptyHeld')}
        </div>
      ) : (
        <KindBars rows={dist.rows} onSelect={setSelectedRow} />
      )}

      {/* Cost basis note */}
      <div className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground leading-relaxed">
        <Icon name="info" size={14} className="shrink-0 mt-0.5" />
        <span>{t('alloc.costBasisNote')}</span>
      </div>

      {/* Unrated wallets notice rows */}
      {dist.unrated.length > 0 && (
        <GroupedList>
          {dist.unrated.map((u) => (
            <div
              key={u.walletId}
              data-testid="alloc-unrated-row"
              className="flex items-center gap-3 px-4 py-3 min-h-11"
            >
              <span className="size-9 rounded-full bg-warning-soft text-warning-foreground flex items-center justify-center shrink-0">
                <Icon name="clock" size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('alloc.unratedTitle', { count: dist.unrated.length })}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {t('alloc.unratedRow', { wallet: u.name, currency: u.currency })}
                </div>
              </div>
              <Button
                variant="ghost"
                className="min-h-11 text-primary font-semibold shrink-0"
                onClick={() => setRateTarget(u)}
              >
                {t('alloc.unratedAction')}
              </Button>
            </div>
          ))}
        </GroupedList>
      )}

      <BreakdownSheet
        open={selectedRow !== null}
        by={by}
        row={selectedRow}
        onClose={() => setSelectedRow(null)}
      />

      <RateSheet
        open={rateSheetWallet !== null}
        wallet={rateSheetWallet}
        onClose={() => setRateTarget(null)}
      />
    </div>
  );
}
