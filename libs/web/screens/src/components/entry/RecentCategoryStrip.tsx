import type { JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { Icon, type IconName } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';

export interface RecentCategoryChip {
  id: string;
  label: string;
  /** Lucide icon name. */
  icon: string;
}

export interface RecentCategoryStripProps {
  /** At most 3 category chips are shown. */
  categories: readonly RecentCategoryChip[];
  selectedId: string | null;
  onPick(id: string): void;
  onAll(): void;
  /** Test ID prefix (default `'entry'`). */
  testIdPrefix?: string;
  className?: string;
}

/** Quick-pick strip of up to 3 recent categories plus a pinned "All" chip. */
export function RecentCategoryStrip({
  categories,
  selectedId,
  onPick,
  onAll,
  testIdPrefix = 'entry',
  className,
}: RecentCategoryStripProps): JSX.Element | null {
  const t = useT();
  const visible = categories.slice(0, 3);
  if (visible.length === 0) return null;

  return (
    <div
      data-testid={`${testIdPrefix}-recent-categories`}
      data-keypad-keep-open="true"
      className={cn('flex flex-col gap-2', className)}
    >
      <span className="px-1 text-xs font-semibold text-muted-foreground">
        {t('personalEntry.recentCategoriesTap')}
      </span>
      <div className="flex items-center gap-2">
        <div className="flex flex-1 min-w-0 gap-2 overflow-x-auto">
          {visible.map((cat) => {
            const selected = selectedId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`${testIdPrefix}-recent-category-${cat.id}`}
                aria-pressed={selected}
                onClick={() => onPick(cat.id)}
                className={cn(
                  'shrink-0 inline-flex items-center gap-1.5 min-h-11 pl-1.5 pr-3 rounded-full bg-card border border-border text-sm font-semibold text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected && 'ring-2 ring-primary',
                )}
              >
                <span className="size-8 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                  <Icon name={cat.icon as IconName} size={16} />
                </span>
                <span className="whitespace-nowrap">{cat.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          data-testid={`${testIdPrefix}-recent-all`}
          onClick={onAll}
          className="shrink-0 inline-flex items-center min-h-11 px-3.5 rounded-full bg-muted text-sm font-semibold text-foreground cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('personalEntry.allCategories')}
        </button>
      </div>
    </div>
  );
}
