import type { JSX } from 'react';
import type { ActivityFilter } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { ToggleGroup, ToggleGroupItem } from '@cc/web-ui/components/ui/toggle-group';
import { cn } from '@cc/web-ui/lib/utils';

const FILTERS: readonly { value: ActivityFilter; labelKey: 'activity.book.filter.all' | 'activity.book.filter.book' | 'activity.book.filter.group' | 'activity.book.filter.mine' }[] = [
  { value: 'all', labelKey: 'activity.book.filter.all' },
  { value: 'book', labelKey: 'activity.book.filter.book' },
  { value: 'group', labelKey: 'activity.book.filter.group' },
  { value: 'mine', labelKey: 'activity.book.filter.mine' },
];

export interface ActivityFilterChipsProps {
  value: ActivityFilter;
  onChange(next: ActivityFilter): void;
}

export function ActivityFilterChips({ value, onChange }: ActivityFilterChipsProps): JSX.Element {
  const t = useT();

  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next === 'all' || next === 'book' || next === 'group' || next === 'mine') {
          onChange(next);
        }
      }}
      spacing={1.5}
      aria-label={t('activity.book.filter.label')}
      className={cn('fsl-activity__filter w-full max-w-full justify-start gap-1.5 overflow-x-auto py-0.5')}
    >
      {FILTERS.map((f) => (
        <ToggleGroupItem
          key={f.value}
          value={f.value}
          data-testid={`activity-filter-${f.value}`}
          className={cn(
            'min-h-11 shrink-0 rounded-full border border-border bg-card px-3 text-sm font-medium text-foreground',
            'hover:bg-muted hover:text-foreground',
            'data-[state=on]:border-transparent data-[state=on]:bg-secondary data-[state=on]:font-semibold data-[state=on]:text-secondary-foreground',
          )}
        >
          {t(f.labelKey)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
