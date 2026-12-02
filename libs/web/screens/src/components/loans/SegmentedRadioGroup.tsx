import { useRef, type JSX, type KeyboardEvent } from 'react';
import { cn } from '@cc/web-ui/lib/utils';

export interface SegmentedRadioOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedRadioGroupProps<T extends string> {
  options: ReadonlyArray<SegmentedRadioOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  testId?: string;
  className?: string;
  optionClassName?: string;
}

/**
 * Accessible segmented radiogroup with roving tabindex and arrow-key navigation
 * (ArrowLeft/ArrowUp/ArrowRight/ArrowDown/Home/End).
 */
export function SegmentedRadioGroup<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  testId,
  className,
  optionClassName,
}: SegmentedRadioGroupProps<T>): JSX.Element {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + options.length) % options.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = options.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextOpt = options[nextIdx];
    if (!nextOpt) return;
    onChange(nextOpt.value);
    buttonRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-testid={testId}
      className={cn('flex bg-muted rounded-full p-1 gap-1', className)}
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={idx === activeIdx ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'flex-1 min-h-11 rounded-full px-2 text-xs font-semibold transition-colors border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'bg-card text-foreground shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground',
              optionClassName,
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
