import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

// Radix reserves '' for the placeholder. Optional fields also need a selectable blank
// (e.g. "Leave for later"). Escape leading underscores so user-entered names round-trip.
const encode = (value: string) => value === '' || value.startsWith('_') ? '_' + value : value;

type Props = Pick<ComponentProps<typeof SelectTrigger>, 'id' | 'className' | 'aria-label'> & {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  required?: boolean;
  placeholder?: string;
  triggerLabel?: string;
};

export function FormSelect({ value, onValueChange, children, required, placeholder, triggerLabel, className, ...props }: Props) {
  return (
    <Select required={required} value={required && !value ? '' : encode(value)}
      onValueChange={(next) => onValueChange(next.replace(/^_/, ''))}>
      <SelectTrigger {...props} className={cn('min-h-11 w-full min-w-0 rounded-xl bg-card text-base text-foreground [&_[data-slot=select-value]]:truncate', className)}>
        <SelectValue placeholder={placeholder}>{triggerLabel}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-w-[calc(100vw-2rem)]">
        {children}
      </SelectContent>
    </Select>
  );
}

export function FormSelectOption({ value, children, disabled }: Pick<ComponentProps<typeof SelectItem>, 'value' | 'children' | 'disabled'>) {
  return (
    <SelectItem value={encode(value)} disabled={disabled} className="min-h-11 text-base wrap-anywhere">
      {children}
    </SelectItem>
  );
}
