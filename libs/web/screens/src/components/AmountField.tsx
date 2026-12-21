import { useId, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react';
import { CURRENCIES, formatMoney, type CurrencyCode } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';

const OPERATOR_SPLIT_RE = /([+\-\u2212])/;

function parseTermMinor(term: string, decimals: 0 | 2): number | null {
  if (decimals === 0) {
    if (!/^\d+$/.test(term)) return null;
    const value = Number(term);
    return Number.isSafeInteger(value) ? value : null;
  }
  const match = /^(\d+)(?:,(\d{1,2}))?$/.exec(term);
  if (!match) return null;
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = whole * 100 + frac;
  return Number.isSafeInteger(minor) ? minor : null;
}

/**
 * Evaluates an amount expression (e.g. '120000+35000' or '10,00−2,50')
 * into minor units (VND whole đồng; USD/USDT cents), or null if invalid, <= 0, or above max.
 */
export function evaluateAmountExpression(expr: string, code: CurrencyCode): number | null {
  if (!expr) return null;
  const info = CURRENCIES[code];
  const parts = expr.split(OPERATOR_SPLIT_RE);
  if (parts.length % 2 === 0) return null;

  const first = parseTermMinor(parts[0] ?? '', info.decimals);
  if (first === null) return null;

  let total = first;
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const rhs = parseTermMinor(parts[i + 1] ?? '', info.decimals);
    if (rhs === null) return null;
    total = op === '+' ? total + rhs : total - rhs;
    if (!Number.isSafeInteger(total)) return null;
  }

  if (total <= 0 || total > info.max) return null;
  return total;
}

/** Formats a minor-unit amount back into keypad/field input form. */
export function formatKeypadValue(minor: number, code: CurrencyCode): string {
  if (CURRENCIES[code].decimals === 0) return String(Math.trunc(minor));
  const abs = Math.abs(Math.trunc(minor));
  return `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** Inserts '.' thousands separators into digit runs for VND text inputs (e.g. '15000000' -> '15.000.000'). */
export function formatVndGroups(value: string): string {
  return value.replace(/\d+/g, (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
}

/** Strips characters not accepted by the keypad for the given currency (including '.' thousands separators for VND). */
export function sanitizeAmountInput(raw: string, code: CurrencyCode): string {
  const allowsDecimal = CURRENCIES[code].decimals > 0;
  return raw.replace(allowsDecimal ? /[^0-9,+\-\u2212]/g : /[^0-9+\-\u2212]/g, '');
}

export interface AmountFieldTapProps {
  onOpen: () => void;
  expanded: boolean;
  ariaLabel: string;
  buttonRef?: Ref<HTMLButtonElement>;
  valueStyle?: CSSProperties;
}

export interface AmountFieldProps {
  label: string;
  value: string;
  currency: CurrencyCode;
  tone?: 'neutral' | 'success' | 'danger';
  onChange?(next: string): void;
  onDone?(minor: number): void;
  onFocus?(): void;
  stacked?: boolean;
  required?: boolean;
  errorId?: string;
  /** Id of a note about this amount (e.g. "the wallet only has …"), read with the field. */
  describedBy?: string;
  onBlur?(): void;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  testId?: string;
  inputTestId?: string;
  /** Fixed id for the input (e.g. a form's existing `#expense-amount`); a generated one otherwise. */
  inputId?: string;
  /** Custom parser (e.g. the group form's "180k" / "1,5tr" shorthand); defaults to the keypad expression rules. */
  parseValue?(value: string): number | null;
  /** Custom input filter paired with `parseValue`; defaults to the keypad's allowed characters. */
  sanitizeValue?(raw: string): string;
  /** Turns the trailing symbol into a currency pill button (multi-currency travel groups); omitted = plain symbol. */
  onCurrencyClick?: () => void;
  /** Disables the currency pill button (e.g. while saving). */
  currencyDisabled?: boolean;
  /** Accessible name for the currency pill button; defaults to the currency name. */
  currencyLabel?: string;
  /** Highlights the currency pill as a foreign-currency override; defaults to `currency !== 'VND'`. */
  isForeign?: boolean;
  /** Renders the label and value as a single tap button for touch/keypad entry instead of a text input. */
  tap?: AmountFieldTapProps;
  /** Optional content placed on the card's top line opposite the label (e.g. wallet chip). */
  topSlot?: ReactNode;
}

/** The amount box: a text input on PC, or with `tap` a tap target that opens the docked keypad on phones. Same card either way. */
export function AmountField({
  label,
  value,
  currency,
  tone = 'neutral',
  onChange,
  onDone,
  onFocus,
  stacked,
  required,
  errorId,
  describedBy: describedByProp,
  onBlur,
  inputRef,
  disabled = false,
  testId,
  inputTestId,
  inputId: inputIdProp,
  parseValue,
  sanitizeValue,
  onCurrencyClick,
  currencyDisabled = false,
  currencyLabel,
  isForeign,
  tap,
  topSlot,
}: AmountFieldProps) {
  const t = useT();
  const generatedId = useId();
  const inputId = inputIdProp ?? generatedId;
  const fieldErrorId = `${inputId}-field-error`;
  const evaluated = parseValue ? parseValue(value) : evaluateAmountExpression(value, currency);
  const isInvalid = value.length > 0 && evaluated === null;
  const showFieldError = !tap && isInvalid && !parseValue;
  const describedBy =
    [errorId, describedByProp, showFieldError ? fieldErrorId : undefined].filter(Boolean).join(' ') ||
    undefined;
  /** Tap mode shows the worked-out amount grouped like money (`85.000`, `120,00`), without the symbol the card shows beside it. */
  const tapText =
    evaluated !== null && value.trim() !== ''
      ? formatMoney(evaluated, currency).replace(CURRENCIES[currency].symbol, '').trim()
      : value || '0';
  /** Long amounts step the type down so the number never runs under the currency pill on a 375px phone. */
  const tapSize =
    tapText.length <= 8 ? 'text-2xl' : tapText.length <= 11 ? 'text-xl' : 'text-lg';
  /** Past 13 characters the visible label gives way to the number (the button keeps its spoken name). */
  const tapHideLabel = tapText.length > 13;
  const symbol = CURRENCIES[currency].symbol;
  const isForeignChip = isForeign ?? currency !== 'VND';
  const toneClass =
    tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : 'text-foreground';

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (evaluated !== null) {
        const formatted = formatKeypadValue(evaluated, currency);
        if (formatted !== value && !parseValue) {
          onChange?.(formatted);
        }
        onDone?.(evaluated);
      }
    }
  };

  const handleBlur = () => {
    onBlur?.();
    // A custom parser (the group form's "350k") keeps what was typed; its own preview shows the value.
    if (evaluated !== null && !parseValue) {
      const formatted = formatKeypadValue(evaluated, currency);
      if (formatted !== value) {
        onChange?.(formatted);
      }
    }
  };

  const currencyControl = onCurrencyClick ? (
    <button
      type="button"
      data-testid="amount-currency-trigger"
      onClick={onCurrencyClick}
      disabled={disabled || currencyDisabled}
      aria-label={currencyLabel ?? `${currency} ${symbol}`}
      aria-haspopup="dialog"
      className={cn(
        'self-center inline-flex items-center gap-1 min-h-11 px-3 rounded-full text-base font-semibold tabular-nums shrink-0 select-none cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        isForeignChip
          ? 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
          : 'bg-muted text-foreground hover:bg-muted/80',
      )}
    >
      <span>{currency === 'VND' ? symbol : `${currency} ${symbol}`}</span>
      <Icon name="chevronDown" size={14} />
    </button>
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        'text-2xl font-bold tabular-nums shrink-0 select-none',
        value ? toneClass : 'text-muted-foreground font-medium',
      )}
    >
      {symbol}
    </span>
  );

  const tapButtonNode = tap ? (
    <button
      type="button"
      ref={tap.buttonRef}
      data-testid={testId}
      aria-label={tap.ariaLabel}
      aria-expanded={tap.expanded}
      aria-describedby={describedByProp}
      disabled={disabled}
      onClick={tap.onOpen}
      className={cn(
        'flex-1 min-w-0 flex items-center gap-3 min-h-11 text-right cursor-pointer bg-transparent border-0 p-0 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        topSlot ? 'justify-end' : 'justify-between',
      )}
    >
      {!topSlot && !tapHideLabel && (
        <span aria-hidden="true" className="text-sm font-medium text-muted-foreground shrink-0">
          {label}
        </span>
      )}
      <span
        style={tap.valueStyle}
        className={cn(
          'fsl-amount fsl-amount--xl ml-auto min-w-0 truncate font-bold tabular-nums',
          tapSize,
          `fsl-amount--${tone}`,
          value ? toneClass : 'text-muted-foreground font-medium',
        )}
      >
        {tapText}
      </span>
    </button>
  ) : null;

  const displayValue = currency === 'VND' && !sanitizeValue ? formatVndGroups(value) : value;

  const inputNode = !tap ? (
    <Input
      id={inputId}
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      required={required}
      aria-invalid={Boolean(errorId) || isInvalid || undefined}
      aria-describedby={describedBy}
      data-testid={inputTestId}
      disabled={disabled}
      value={displayValue}
      placeholder="0"
      onFocus={onFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      onChange={(e) => {
        const next = sanitizeValue ? sanitizeValue(e.target.value) : sanitizeAmountInput(e.target.value, currency);
        if (next !== value) onChange?.(next);
      }}
      className={cn(
        'h-11 min-h-11 border-0 shadow-none bg-transparent px-0 py-0 text-right text-2xl font-bold tabular-nums focus-visible:ring-0 focus-visible:border-transparent aria-invalid:ring-0 aria-invalid:border-transparent placeholder:text-muted-foreground placeholder:font-medium',
        value ? toneClass : 'text-foreground',
      )}
    />
  ) : null;

  const card = (
    <div
      data-testid={tap ? (testId ? `${testId}-box` : undefined) : testId}
      className={cn(
        'w-full rounded-xl bg-card border border-transparent px-4 py-3 flex transition-colors',
        topSlot ? 'flex-col gap-2' : 'items-center justify-between gap-3 min-h-16',
        'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
        stacked && 'max-sm:flex-col max-sm:items-stretch max-sm:gap-1',
        tap?.expanded && 'ring-[3px] ring-ring/50 border-ring',
        isInvalid &&
          'border-destructive ring-[3px] ring-destructive/20 focus-within:border-destructive focus-within:ring-destructive/20',
      )}
    >
      {topSlot && (
        <div className="flex items-center justify-between gap-2 w-full">
          {tap ? (
            !tapHideLabel && (
              <span aria-hidden="true" className="text-sm font-medium text-muted-foreground shrink-0">
                {label}
              </span>
            )
          ) : (
            <Label
              htmlFor={inputId}
              className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer"
            >
              {label}
            </Label>
          )}
          <div className="ml-auto flex items-center justify-end min-w-0">{topSlot}</div>
        </div>
      )}
      {tap ? (
        <div className={cn('flex items-center justify-between gap-3', topSlot ? 'w-full' : 'flex-1 min-w-0')}>
          {tapButtonNode}
          {currencyControl}
        </div>
      ) : (
        <>
          {!topSlot && (
            <Label
              htmlFor={inputId}
              className="text-sm font-medium text-muted-foreground shrink-0 cursor-pointer"
            >
              {label}
            </Label>
          )}
          <div className={cn('flex items-baseline justify-end gap-1', topSlot ? 'w-full' : 'flex-1 min-w-0')}>
            {inputNode}
            {currencyControl}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-1 w-full">
      {card}
      {showFieldError && (
        <p id={fieldErrorId} role="alert" className="fsl-field-error text-sm text-danger m-0 px-1">
          {t('personalEntry.amountInvalid')}
        </p>
      )}
    </div>
  );
}
