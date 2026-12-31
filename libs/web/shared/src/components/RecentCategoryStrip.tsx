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

/** What the chips and "All" share: size, focus ring (set off from the chip, so it never reads as "selected"), press. */
const CHIP =
  'inline-flex items-center min-h-11 rounded-full border text-sm font-semibold cursor-pointer transition-[color,background-color,border-color,transform] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
const CHIP_IDLE = 'bg-card border-border text-foreground hover:bg-muted active:bg-muted';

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
      <div className="flex items-center">
        {/* The padding keeps focus rings inside the scroll box; the mask fades chips out only within that padding.
            With a mouse there is no easy way to scroll sideways, so chips are tighter there and shrink to fit. */}
        <div className="no-scrollbar flex min-w-0 gap-2 pointer-fine:gap-1.5 overflow-x-auto scroll-px-4 -my-1 py-1 -ml-4 pl-4 pr-4 pointer-fine:pr-2 [mask-image:linear-gradient(to_right,transparent,black_0.625rem,black_calc(100%-1rem),transparent)] pointer-fine:[mask-image:none]">
          {visible.map((cat) => {
            const selected = selectedId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`${testIdPrefix}-recent-category-${cat.id}`}
                aria-pressed={selected}
                title={cat.label}
                onClick={() => onPick(cat.id)}
                className={cn(
                  CHIP,
                  'shrink-0 gap-1.5 pl-1.5 pr-3 pointer-fine:shrink pointer-fine:min-w-20 pointer-fine:gap-1 pointer-fine:pl-2 pointer-fine:pr-2.5',
                  selected ? 'bg-secondary border-primary text-secondary-foreground' : CHIP_IDLE,
                )}
              >
                <span
                  className={cn(
                    'size-8 pointer-fine:size-4 rounded-full flex items-center justify-center shrink-0',
                    selected ? 'bg-primary text-primary-foreground pointer-fine:p-0.5' : 'bg-secondary text-secondary-foreground pointer-fine:bg-transparent',
                  )}
                >
                  <Icon name={selected ? 'check' : (cat.icon as IconName)} size={16} />
                </span>
                <span className="truncate max-w-36">{cat.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          data-testid={`${testIdPrefix}-recent-all`}
          aria-haspopup="dialog"
          onClick={onAll}
          className={cn(CHIP, CHIP_IDLE, 'shrink-0 gap-1 pl-3 pr-2')}
        >
          {t('personalEntry.allCategories')}
          <Icon name="chevronDown" size={16} className="text-muted-foreground" />
        </button>
      </div>
    </div>
  );
}
