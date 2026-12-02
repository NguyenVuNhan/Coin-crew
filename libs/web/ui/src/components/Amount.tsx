import type { CSSProperties } from 'react';
import { formatMoney, formatMoneyCode, type CurrencyCode } from '@cc/core';
import { cn } from '../lib/utils';

export interface AmountProps {
  value: number;
  currency?: CurrencyCode;
  approximate?: boolean;
  /** `'code'` names a foreign currency by its ISO code (`61,67 CNY`); VND always reads `₫`. */
  currencyDisplay?: 'symbol' | 'code';
  tone?: 'auto' | 'neutral' | 'success' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  style?: CSSProperties;
}

const TONE_CLASSES: Record<'neutral' | 'success' | 'danger', string> = {
  neutral: 'text-foreground',
  success: 'text-success',
  danger: 'text-danger',
};

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg' | 'xl', string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-lg',
  xl: 'text-2xl font-bold',
};

export function Amount({
  value,
  currency = 'VND',
  approximate = false,
  currencyDisplay = 'symbol',
  tone = 'neutral',
  size = 'md',
  className = '',
  style,
}: AmountProps) {
  let resolvedTone: 'neutral' | 'success' | 'danger' = 'neutral';
  if (tone === 'auto') {
    if (value > 0) {
      resolvedTone = 'success';
    } else if (value < 0) {
      resolvedTone = 'danger';
    } else {
      resolvedTone = 'neutral';
    }
  } else {
    resolvedTone = tone;
  }

  const text = currencyDisplay === 'code' ? formatMoneyCode(value, currency) : formatMoney(value, currency);

  return (
    <span
      className={cn(
        'fsl-amount',
        `fsl-amount--${resolvedTone}`,
        `fsl-amount--${size}`,
        'inline-block whitespace-nowrap tabular-nums font-semibold',
        TONE_CLASSES[resolvedTone],
        SIZE_CLASSES[size],
        className,
      )}
      style={style}
    >
      {approximate ? `≈ ${text}` : text}
    </span>
  );
}
