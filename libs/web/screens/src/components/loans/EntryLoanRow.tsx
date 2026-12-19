import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import {
  formatMoney,
  type ContractLoanBase,
  type ContractLoanPaymentSource,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { cn } from '@cc/web-ui/lib/utils';

export type LoanPayKind = 'installment' | 'prepay' | 'interest' | 'fee';

/** Splits an installment payment into interest (up to estimate) and principal (the rest). */
export function computeLoanInstallmentSplit(
  amount: number,
  interestEstimate: number | null,
): { interest: number; principal: number } {
  const safeAmount = Math.max(0, amount);
  const interest = Math.min(safeAmount, Math.max(0, interestEstimate ?? 0));
  const principal = Math.max(0, safeAmount - interest);
  return { interest, principal };
}

export interface EntryLoanRowProps {
  loans: ContractLoanBase[];
  selectedLoan: ContractLoanBase | null;
  kind: LoanPayKind;
  source: ContractLoanPaymentSource;
  /** Current payment amount in minor units (VND) for split and remaining-balance preview. */
  amount?: number;
  interestEstimate: number | null;
  onSelectLoan(loanId: string | null): void;
  onKindChange(kind: LoanPayKind): void;
  onSourceChange(source: ContractLoanPaymentSource): void;
  testId?: string;
}

/**
 * Bank loan payment row shown in the expense entry form when the user has
 * active contract loans. Lets the user pick a loan, choose Loại (installment /
 * prepay / interest / fee), see the installment split and remaining balance,
 * and mark payments made by someone else ("Người khác trả").
 */
export function EntryLoanRow({
  loans,
  selectedLoan,
  kind,
  source,
  amount = 0,
  interestEstimate,
  onSelectLoan,
  onKindChange,
  onSourceChange,
  testId = 'entry-loan-row',
}: EntryLoanRowProps): JSX.Element | null {
  const t = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const kindButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const loanHeaderButtonRef = useRef<HTMLButtonElement>(null);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<'panel' | 'add' | null>(null);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    if (target === 'panel' && selectedLoan) {
      pendingFocusRef.current = null;
      const firstControl =
        loanHeaderButtonRef.current && !loanHeaderButtonRef.current.disabled
          ? loanHeaderButtonRef.current
          : clearButtonRef.current;
      firstControl?.focus();
    } else if (target === 'add' && !selectedLoan) {
      pendingFocusRef.current = null;
      addButtonRef.current?.focus();
    }
  }, [selectedLoan]);

  if (loans.length === 0) return null;

  const kindOptions: Array<{ value: LoanPayKind; label: string }> = [
    { value: 'installment', label: t('loans.kindInstallment') },
    { value: 'prepay', label: t('loans.kindPrepay') },
    { value: 'interest', label: t('loans.entryPartInterest') },
    ...(selectedLoan && selectedLoan.fees.length > 0
      ? [{ value: 'fee' as const, label: t('loans.entryPartFee') }]
      : []),
  ];

  const activeKindIdx = Math.max(
    0,
    kindOptions.findIndex((o) => o.value === kind),
  );

  const handleKindKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % kindOptions.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + kindOptions.length) % kindOptions.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = kindOptions.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextOpt = kindOptions[nextIdx];
    if (!nextOpt) return;
    onKindChange(nextOpt.value);
    kindButtonRefs.current[nextIdx]?.focus();
  };

  const handleOpenPicker = () => {
    if (loans.length === 1 && !selectedLoan) {
      pendingFocusRef.current = 'panel';
      onSelectLoan(loans[0]!.id);
      return;
    }
    setPickerOpen(true);
  };

  const pickerSheet = (
    <Sheet
      open={pickerOpen}
      onClose={() => setPickerOpen(false)}
      title={t('loans.entrySection')}
    >
      <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
        {loans.map((loan) => {
          const isSelected = selectedLoan?.id === loan.id;
          return (
            <button
              key={loan.id}
              type="button"
              data-testid={`entry-loan-option-${loan.id}`}
              onClick={() => {
                onSelectLoan(loan.id);
                setPickerOpen(false);
              }}
              className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="text-base font-semibold text-foreground truncate">
                  {loan.name}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatMoney(loan.state.principalLeft, 'VND')}
                </span>
              </span>
              {isSelected && <Icon name="check" size={18} className="text-primary shrink-0" />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );

  if (!selectedLoan) {
    return (
      <>
        <div className="rounded-xl bg-card overflow-hidden">
          <button
            ref={addButtonRef}
            type="button"
            data-testid={testId}
            onClick={handleOpenPicker}
            className="w-full min-h-11 px-4 py-2.5 flex items-center justify-between gap-3 bg-card text-left text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset border-0 cursor-pointer transition-colors motion-reduce:transition-none"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon name="house" size={18} className="shrink-0" />
              <span className="text-sm font-semibold truncate">
                {t('loans.entrySection')}
              </span>
            </span>
            <Icon name="plus" size={18} className="shrink-0" />
          </button>
        </div>
        {pickerSheet}
      </>
    );
  }

  const safeAmount = Math.max(0, amount);
  const installmentSplit = computeLoanInstallmentSplit(safeAmount, interestEstimate);
  const principalPart =
    kind === 'prepay'
      ? safeAmount
      : kind === 'installment'
        ? installmentSplit.principal
        : 0;
  const remainingAfter = Math.max(0, selectedLoan.state.principalLeft - principalPart);

  const interestHint =
    kind === 'interest' && interestEstimate !== null
      ? t('loans.entryHintInterest', { amount: formatMoney(interestEstimate, 'VND') })
      : null;

  return (
    <>
      <div
        data-testid={testId}
        className="rounded-xl bg-card divide-y divide-border overflow-hidden"
      >
        <div className="w-full min-h-11 px-4 py-1 flex items-center justify-between gap-2">
          <button
            ref={loanHeaderButtonRef}
            type="button"
            disabled={loans.length <= 1}
            onClick={() => {
              if (loans.length > 1) setPickerOpen(true);
            }}
            className={cn(
              'flex items-center gap-2.5 min-h-11 py-1.5 min-w-0 flex-1 bg-transparent border-0 p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg',
              loans.length > 1 ? 'cursor-pointer' : 'cursor-default',
            )}
          >
            <span
              aria-hidden="true"
              className="size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name="house" size={16} />
            </span>
            <span className="min-w-0 flex flex-col">
              <span className="text-xs font-medium text-muted-foreground">
                {t('loans.entrySection')}
              </span>
              <span className="text-sm font-semibold text-foreground truncate">
                {selectedLoan.name}
              </span>
            </span>
            {loans.length > 1 && (
              <Icon name="chevronDown" size={16} className="text-muted-foreground shrink-0" />
            )}
          </button>
          <button
            ref={clearButtonRef}
            type="button"
            aria-label={t('loans.entryClearLoan')}
            onClick={() => {
              pendingFocusRef.current = 'add';
              onSelectLoan(null);
            }}
            className="size-11 -mr-1.5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer border-0 bg-transparent transition-colors motion-reduce:transition-none"
          >
            <span
              aria-hidden="true"
              className="size-8 rounded-full bg-muted grid place-items-center"
            >
              <Icon name="x" size={16} />
            </span>
          </button>
        </div>

        <div className="px-4 py-3 flex flex-col gap-2">
          <span id="entry-loan-kind-label" className="text-xs font-medium text-muted-foreground">
            {t('loans.kindLabel')}
          </span>
          <div
            role="radiogroup"
            aria-labelledby="entry-loan-kind-label"
            data-testid="entry-loan-kind"
            className="flex flex-nowrap gap-2 overflow-x-auto"
          >
            {kindOptions.map((opt, idx) => {
              const active = opt.value === kind;
              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    kindButtonRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={idx === activeKindIdx ? 0 : -1}
                  data-testid={`entry-loan-kind-${opt.value}`}
                  onClick={() => onKindChange(opt.value)}
                  onKeyDown={(e) => handleKindKeyDown(e, idx)}
                  className={cn(
                    'shrink-0 whitespace-nowrap min-h-11 rounded-full px-3.5 text-sm font-semibold transition-colors motion-reduce:transition-none border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-secondary text-secondary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {kind === 'installment' && (
            <p
              data-testid="entry-loan-split"
              className="m-0 text-xs text-muted-foreground tabular-nums"
            >
              {t('loans.installmentSplit', {
                interest: formatMoney(installmentSplit.interest, 'VND'),
                principal: formatMoney(installmentSplit.principal, 'VND'),
              })}
            </p>
          )}
          {interestHint && (
            <p
              data-testid="entry-loan-hint"
              className="m-0 text-xs text-muted-foreground tabular-nums"
            >
              {interestHint}
            </p>
          )}
          <p
            data-testid="entry-loan-remaining"
            className="m-0 text-xs text-muted-foreground tabular-nums"
          >
            {t('loans.remainingAfter', { amount: formatMoney(remainingAfter, 'VND') })}
          </p>
        </div>

        <div className="w-full min-h-11 flex items-center justify-between gap-3">
          <Label
            htmlFor="entry-loan-other-payer"
            className="flex-1 min-h-11 pl-4 py-3 flex items-center text-sm font-medium text-foreground cursor-pointer"
          >
            {t('loans.otherPayerBadge')}
          </Label>
          <div className="pr-4 flex items-center">
            <Switch
              id="entry-loan-other-payer"
              data-testid="entry-loan-other-payer"
              checked={source === 'other'}
              onCheckedChange={(checked) => onSourceChange(checked ? 'other' : 'wallet')}
              aria-label={t('loans.otherPayerBadge')}
            />
          </div>
        </div>
      </div>
      {pickerSheet}
    </>
  );
}
