import { useState, type JSX } from 'react';
import {
  formatMoney,
  type ContractLoanBase,
  type ContractLoanPaymentPart,
  type ContractLoanPaymentSource,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { cn } from '@cc/web-ui/lib/utils';

export interface EntryLoanRowProps {
  loans: ContractLoanBase[];
  selectedLoan: ContractLoanBase | null;
  part: ContractLoanPaymentPart;
  source: ContractLoanPaymentSource;
  interestEstimate: number | null;
  onSelectLoan(loanId: string | null): void;
  onPartChange(part: ContractLoanPaymentPart): void;
  onSourceChange(source: ContractLoanPaymentSource): void;
  testId?: string;
}

/**
 * Bank loan payment row shown in the expense entry form when the user has
 * active contract loans. Lets the user pick a loan, choose Trả gốc / Trả lãi,
 * see the interest reference hint (never prefilling the amount), and mark
 * payments made by someone else ("Người khác trả").
 */
export function EntryLoanRow({
  loans,
  selectedLoan,
  part,
  source,
  interestEstimate,
  onSelectLoan,
  onPartChange,
  onSourceChange,
  testId = 'entry-loan-row',
}: EntryLoanRowProps): JSX.Element | null {
  const t = useT();
  const [pickerOpen, setPickerOpen] = useState(false);

  if (loans.length === 0) return null;

  const partOptions: Array<{ value: ContractLoanPaymentPart; label: string }> = [
    { value: 'principal', label: t('loans.entryPartPrincipal') },
    { value: 'interest', label: t('loans.entryPartInterest') },
    ...(selectedLoan && selectedLoan.fees.length > 0
      ? [{ value: 'fee' as const, label: t('loans.entryPartFee') }]
      : []),
  ];

  const handleOpenPicker = () => {
    if (loans.length === 1 && !selectedLoan) {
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

  const hintText =
    part === 'interest' && interestEstimate !== null
      ? t('loans.entryHintInterest', { amount: formatMoney(interestEstimate, 'VND') })
      : part === 'principal'
        ? t('loans.entryHintPrincipal')
        : null;

  return (
    <>
      <div
        data-testid={testId}
        className="rounded-xl bg-card divide-y divide-border overflow-hidden"
      >
        <div className="w-full min-h-11 px-4 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={loans.length <= 1}
            onClick={() => {
              if (loans.length > 1) setPickerOpen(true);
            }}
            className={cn(
              'flex items-center gap-2.5 min-w-0 flex-1 bg-transparent border-0 p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg',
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
            type="button"
            aria-label={t('loans.entryClearLoan')}
            onClick={() => onSelectLoan(null)}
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
          <div
            role="radiogroup"
            aria-label={t('loans.entrySection')}
            data-testid="entry-loan-part"
            className="flex bg-muted rounded-full p-1 gap-1"
          >
            {partOptions.map((opt) => {
              const active = part === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onPartChange(opt.value)}
                  className={cn(
                    'flex-1 min-h-11 rounded-full px-3 text-sm transition-colors border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-card text-foreground shadow-sm font-semibold'
                      : 'bg-transparent text-muted-foreground font-medium hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {hintText && (
            <p
              data-testid="entry-loan-hint"
              className="m-0 text-xs text-muted-foreground tabular-nums"
            >
              {hintText}
            </p>
          )}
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
