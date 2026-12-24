import type { ComponentProps, JSX } from 'react';
import { cn } from '../lib/utils';
import { ItemGroup } from './ui/item';

export interface GroupedListProps extends ComponentProps<typeof ItemGroup> {
  /** A hairline around the block, for lists on a sheet or beside other outlined cards. */
  bordered?: boolean;
}

/**
 * The white rounded block that holds rows (DESIGN.md "Grouped lists and rows"): shadcn `ItemGroup` with the Friendly look.
 * Put `Item` or `ActionRow` rows inside. It has no list role of its own, because most rows here are buttons or facts;
 * pass `role="list"` only when every child is a `role="listitem"`.
 */
export function GroupedList({ bordered = false, role, className, ...props }: GroupedListProps): JSX.Element {
  return (
    <ItemGroup
      role={role}
      className={cn(
        'gap-0 has-data-[size=sm]:gap-0 has-data-[size=xs]:gap-0 overflow-hidden rounded-xl bg-card divide-y divide-border',
        bordered && 'border border-border',
        className,
      )}
      {...props}
    />
  );
}
