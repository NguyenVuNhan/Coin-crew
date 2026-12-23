import type { JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { cn } from '@cc/web-ui/lib/utils';

export interface InvestmentKindPillsProps {
  tab: 'expense' | 'income';
  value: 'trade' | 'other';
  onChange(value: 'trade' | 'other'): void;
}

export function InvestmentKindPills({
  tab,
  value,
  onChange,
}: InvestmentKindPillsProps): JSX.Element {
  const t = useT();
  const tradeLabel = t(tab === 'expense' ? 'personalEntry.buyAsset' : 'personalEntry.sellAsset');
  const otherLabel = t(tab === 'expense' ? 'personalEntry.feePill' : 'personalEntry.dividendPill');

  const pillClass = (active: boolean) =>
    cn(
      'min-h-11 px-4 rounded-full text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      active
        ? 'bg-secondary text-secondary-foreground border border-transparent'
        : 'bg-card text-muted-foreground border border-border hover:bg-muted',
    );

  return (
    <div
      role="group"
      aria-label={t(tab === 'expense' ? 'personalEntry.buyTab' : 'personalEntry.sellTab')}
      data-testid="invest-pills"
      className="flex flex-wrap gap-2"
    >
      <button
        type="button"
        data-testid="invest-pill-trade"
        aria-pressed={value === 'trade'}
        onClick={() => onChange('trade')}
        className={pillClass(value === 'trade')}
      >
        {tradeLabel}
      </button>
      <button
        type="button"
        data-testid="invest-pill-other"
        aria-pressed={value === 'other'}
        onClick={() => onChange('other')}
        className={pillClass(value === 'other')}
      >
        {otherLabel}
      </button>
    </div>
  );
}
