import type { ComponentProps, JSX } from 'react';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { cn } from '../lib/utils';
import { RadioGroup } from './ui/radio-group';

/** Pick exactly one, where the whole tile or row is the choice. Same root as shadcn `RadioGroup`. */
export const ChoiceGroup = RadioGroup;

/**
 * One choice in a `ChoiceGroup`: a bare 44px radio that you fill and style (`data-checked:` for the picked look).
 * Arrow keys, focus and `aria-checked` come from Radix. For a plain dot beside a label use `RadioGroupItem`.
 */
export function ChoiceItem({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>): JSX.Element {
  return (
    <RadioGroupPrimitive.Item
      data-slot="choice-item"
      className={cn(
        'min-h-11 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
