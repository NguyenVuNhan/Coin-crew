import { useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { PieChart, Trophy } from 'lucide-react';
import type { SplitMode } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '@cc/web-i18n';
import type { MessageKey } from '@cc/web-i18n/en';

interface SplitModeOption {
  readonly mode: SplitMode;
  readonly labelKey: MessageKey;
  readonly wordKey: MessageKey;
  readonly content: ReactNode;
}

const MODES: readonly SplitModeOption[] = [
  { mode: 'equal', labelKey: 'split.mode.equal', wordKey: 'split.word.equal', content: '=' },
  { mode: 'amounts', labelKey: 'split.mode.exact', wordKey: 'split.word.amounts', content: '1.23' },
  { mode: 'percent', labelKey: 'split.mode.percent', wordKey: 'split.word.percent', content: '%' },
  { mode: 'shares', labelKey: 'split.mode.shares', wordKey: 'split.word.shares', content: <PieChart className="size-5" /> },
  { mode: 'adjust', labelKey: 'split.mode.adjust', wordKey: 'split.word.adjust', content: '+/\u2212' },
];

export interface SplitModePickerProps {
  value: SplitMode;
  onChange(mode: SplitMode): void;
  variant?: 'symbols' | 'words';
  showSport?: boolean;
  sportSelected?: boolean;
  onSelectSport?: () => void;
}

export function SplitModePicker({
  value,
  onChange,
  variant = 'words',
  showSport = false,
  sportSelected = false,
  onSelectSport,
}: SplitModePickerProps): JSX.Element {
  const t = useT();
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const totalButtons = showSport ? 1 + MODES.length : MODES.length;

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      targetIndex = (index + 1) % totalButtons;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      targetIndex = (index - 1 + totalButtons) % totalButtons;
    }

    if (targetIndex !== null) {
      event.preventDefault();
      if (showSport && targetIndex === 0) {
        onSelectSport?.();
      } else {
        const modeIdx = showSport ? targetIndex - 1 : targetIndex;
        const targetOption = MODES[modeIdx];
        if (targetOption) {
          onChange(targetOption.mode);
        }
      }
      buttonRefs.current[targetIndex]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('expenseForm.split')}
      className={cn('fsl-split-picker flex bg-muted rounded-full p-1 gap-1 overflow-x-auto max-w-full')}
    >
      {showSport && (
        <button
          key="sport"
          ref={(el) => {
            buttonRefs.current[0] = el;
          }}
          type="button"
          role="radio"
          className={cn(
            'fsl-split-picker__option flex-1 shrink-0 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-full cursor-pointer select-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            variant === 'words' ? 'px-3 text-sm whitespace-nowrap' : 'min-w-0 px-2 text-base tabular-nums',
            sportSelected
              ? 'fsl-split-picker__option--active bg-card text-foreground font-semibold shadow-sm'
              : 'text-muted-foreground hover:text-foreground font-medium',
          )}
          aria-checked={Boolean(sportSelected)}
          aria-label={t('split.tab.sport')}
          title={t('split.tab.sport')}
          tabIndex={sportSelected ? 0 : -1}
          onClick={() => onSelectSport?.()}
          onKeyDown={(e) => handleKeyDown(0, e)}
        >
          <Trophy className={variant === 'words' ? 'size-4 shrink-0' : 'size-5'} aria-hidden="true" />
          {variant === 'words' && <span>{t('split.mode.sport')}</span>}
        </button>
      )}
      {MODES.map((item, index) => {
        const refIndex = showSport ? index + 1 : index;
        const selected = !sportSelected && value === item.mode;
        const label = t(item.labelKey);

        return (
          <button
            key={item.mode}
            ref={(el) => {
              buttonRefs.current[refIndex] = el;
            }}
            type="button"
            role="radio"
            className={cn(
              'fsl-split-picker__option flex-1 shrink-0 min-h-11 inline-flex items-center justify-center rounded-full cursor-pointer select-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              variant === 'words' ? 'px-3 text-sm whitespace-nowrap' : 'min-w-0 px-2 text-base tabular-nums',
              selected
                ? 'fsl-split-picker__option--active bg-card text-foreground font-semibold shadow-sm'
                : 'text-muted-foreground hover:text-foreground font-medium',
            )}
            aria-checked={selected}
            aria-label={label}
            title={label}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.mode)}
            onKeyDown={(e) => handleKeyDown(refIndex, e)}
          >
            {variant === 'words' ? <span>{label}</span> : <span aria-hidden="true">{item.content}</span>}
          </button>
        );
      })}
    </div>
  );
}
