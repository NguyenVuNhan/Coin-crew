import { useLayoutEffect, useRef, type JSX } from 'react';
import { formatMoney, parseVnd, type AllocPlanLoanMode } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { formatLoanMonthYear } from '../loans/LoansSection';

export function formatVndGroupedInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function parseLoanFixedAmount(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '0') return 0;
  return parseVnd(trimmed);
}

export interface AllocPlanLoanRowProps {
  loanId: string;
  name: string;
  mode: AllocPlanLoanMode;
  value: string;
  invalid?: boolean;
  projectedEnd: string | null;
  /** The loan's yearly minimum principal (spec §18.3); shown in the meta when > 0. */
  minPrincipalPerYear?: number;
  onChange: (next: string) => void;
  onRemove: () => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}

export function AllocPlanLoanRow({
  loanId,
  name,
  mode,
  value,
  invalid = false,
  projectedEnd,
  minPrincipalPerYear = 0,
  onChange,
  onRemove,
  inputRef,
}: AllocPlanLoanRowProps): JSX.Element {
  const t = useT();
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const inputRefCb = useRef(inputRef);
  inputRefCb.current = inputRef;

  useLayoutEffect(() => {
    if (mode !== 'fixed') return;
    inputRefCb.current?.(amountInputRef.current);
    return () => inputRefCb.current?.(null);
  }, [mode, loanId]);

  const displayName = name.trim() || t('alloc.loanSummary.unknownLoan');

  const baseMeta =
    mode === 'percent'
      ? t('alloc.loanPctNote')
      : projectedEnd
        ? t('alloc.loanLineMeta', { end: formatLoanMonthYear(projectedEnd) })
        : t('alloc.loanLineMetaNone');
  const minPrincipalLine =
    minPrincipalPerYear > 0
      ? t('alloc.loanMinPrincipal', { amount: formatMoney(minPrincipalPerYear, 'VND') })
      : null;

  const errorId = invalid ? `alloc-loan-error-${loanId}` : undefined;
  const error = invalid && (
    <p id={errorId} className="m-0 pl-12 text-xs text-destructive">
      {t(mode === 'fixed' ? 'alloc.fixLoanAmount' : 'alloc.fixLoanPercent', { name: displayName })}
    </p>
  );

  const removeButton = (
    <button
      type="button"
      data-testid={`alloc-plan-loan-remove-${loanId}`}
      aria-label={`${t('transactions.delete')} ${displayName}`}
      onClick={onRemove}
      className="inline-flex items-center justify-center size-11 rounded-full text-muted-foreground hover:bg-muted bg-transparent border-0 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon name="x" size={16} />
    </button>
  );

  if (mode === 'fixed') {
    const perPaydayLabel = t('alloc.loanPerPayday');
    return (
      <div
        data-testid={`alloc-plan-loan-${loanId}`}
        className="flex flex-col gap-1.5 px-4 py-2.5"
      >
        <div className="flex items-center gap-3 min-h-11">
          <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
            <Icon name="house" size={18} />
          </span>
          <div className="flex-1 min-w-0 flex flex-col justify-center">
            <span className="font-semibold text-sm text-foreground truncate">{displayName}</span>
            <span className="text-xs text-muted-foreground truncate">{baseMeta}</span>
          </div>
          {removeButton}
        </div>
        <div className="pl-12 flex items-center justify-between gap-3 min-h-11">
          <span className="text-sm text-muted-foreground">{perPaydayLabel}</span>
          <div className="relative flex items-center w-40 shrink-0">
            <Input
              ref={amountInputRef}
              aria-invalid={invalid}
              aria-describedby={errorId}
              data-testid={`alloc-plan-loan-amount-${loanId}`}
              type="text"
              inputMode="numeric"
              aria-label={`${displayName} · ${perPaydayLabel}`}
              placeholder="0"
              value={value}
              onChange={(e) => onChange(formatVndGroupedInput(e.target.value))}
              className="w-40 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right pr-7"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 text-sm font-semibold text-muted-foreground"
            >
              ₫
            </span>
          </div>
        </div>
        {error}
        {minPrincipalLine && (
          <div
            data-testid={`alloc-plan-loan-min-${loanId}`}
            className="pl-12 text-xs text-muted-foreground tabular-nums"
          >
            {minPrincipalLine}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={`alloc-plan-loan-${loanId}`}
      className="flex flex-col gap-1 px-4 py-2.5"
    >
      <div className="flex items-center gap-3 min-h-11">
        <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
          <Icon name="house" size={18} />
        </span>
        <div className="flex-1 min-w-0 flex flex-col justify-center">
          <span className="font-semibold text-sm text-foreground truncate">{displayName}</span>
          <span className="text-xs text-muted-foreground truncate">{baseMeta}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Input
            ref={inputRef}
            aria-invalid={invalid}
            aria-describedby={errorId ?? 'alloc-target-total'}
            data-testid={`alloc-plan-loan-pct-${loanId}`}
            type="text"
            inputMode="decimal"
            aria-label={t('alloc.loanPctLabel', { name: displayName })}
            placeholder="0"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-20 min-h-11 rounded-xl text-base font-semibold tabular-nums text-right px-3"
          />
          <span className="text-sm text-muted-foreground">%</span>
          {removeButton}
        </div>
      </div>
      {error}
      {minPrincipalLine && (
        <div
          data-testid={`alloc-plan-loan-min-${loanId}`}
          className="pl-12 text-xs text-muted-foreground tabular-nums"
        >
          {minPrincipalLine}
        </div>
      )}
    </div>
  );
}
