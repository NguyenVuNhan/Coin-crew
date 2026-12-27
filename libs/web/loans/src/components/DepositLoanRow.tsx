import { useRef, useState, type JSX } from 'react';
import { loanDepositDeadline } from '@cc/core-loans';
import { useLoanReadiness, useLoans } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { ChoiceGroup, ChoiceItem } from '@cc/web-ui/components/ChoiceGroup';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { useT } from '../copy';
import { depositAlreadyEnded } from './DepositFields';

export interface DepositLoanRowProps {
  value: string | null;
  onChange(loanId: string | null): void;
  walletId: string;
  startDate: string;
  endDate: string | null;
  ownCashUsed: number;
  replacesDepositId?: string;
}

export function DepositLoanRow({
  value,
  onChange,
  walletId,
  startDate,
  endDate,
  ownCashUsed,
  replacesDepositId,
}: DepositLoanRowProps): JSX.Element | null {
  const t = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const loans = useLoans();
  const allLoans = loans.data?.loans ?? [];
  const activeLoans = allLoans.filter((item) => !item.archivedAt);
  const selectedLoan = value ? allLoans.find((item) => item.id === value) ?? null : null;
  const activeSelected = Boolean(selectedLoan && !selectedLoan.archivedAt);

  const today = todayLocal();
  const alreadyEnded = depositAlreadyEnded(endDate, today);
  const readiness = useLoanReadiness(
    activeSelected && !alreadyEnded ? value : null,
    { startDate },
  );

  if (value === null && activeLoans.length === 0) return null;

  const canSwitchLoan =
    activeLoans.length > 1 || (activeLoans.length === 1 && activeLoans[0]!.id !== value);
  const loanLabel = selectedLoan?.name ?? t('depositLoan.label');

  const deadline =
    !alreadyEnded &&
    activeSelected &&
    !loans.isPending &&
    !loans.isError &&
    !readiness.isPending &&
    !readiness.isError &&
    readiness.data
      ? loanDepositDeadline({
          overview: readiness.data,
          today,
          startDate,
          walletId,
          ownCashUsed,
          replacesDepositId,
        })
      : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-xl bg-card">
        {value === null ? (
          <button
            ref={triggerRef}
            type="button"
            data-testid="deposit-loan-row"
            aria-haspopup={activeLoans.length > 1 ? 'dialog' : undefined}
            aria-expanded={activeLoans.length > 1 ? pickerOpen : undefined}
            onClick={() => {
              if (activeLoans.length === 1) onChange(activeLoans[0]!.id);
              else setPickerOpen(true);
            }}
            className="flex w-full min-h-11 items-center justify-between gap-3 rounded-xl border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none cursor-pointer"
          >
            <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
              <Icon name="house" size={18} className="text-muted-foreground shrink-0" />
              <span className="break-words">{t('depositLoan.label')}</span>
            </span>
            <span className="flex min-w-0 shrink-0 items-center gap-1 text-base font-medium text-muted-foreground">
              <span className="truncate">{t('depositLoan.none')}</span>
              <Icon name="chevronRight" size={18} className="shrink-0" />
            </span>
          </button>
        ) : (
          <>
            <div className="flex min-h-11 items-center justify-between gap-2 px-4 py-2">
              {canSwitchLoan ? (
                <button
                  ref={triggerRef}
                  type="button"
                  data-testid="deposit-loan-row"
                  aria-haspopup="dialog"
                  aria-expanded={pickerOpen}
                  onClick={() => setPickerOpen(true)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border-0 bg-transparent px-0 text-left text-sm font-semibold text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon name="house" size={16} />
                  </span>
                  <span className="min-w-0 flex-1 break-words">{loanLabel}</span>
                  <Icon name="chevronDown" size={18} className="shrink-0 text-muted-foreground" />
                </button>
              ) : (
                <div
                  data-testid="deposit-loan-row"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-sm font-semibold text-foreground"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon name="house" size={16} />
                  </span>
                  <span className="min-w-0 flex-1 break-words">{loanLabel}</span>
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                data-testid="deposit-loan-remove"
                aria-label={t('depositLoan.remove', { name: loanLabel })}
                onClick={() => onChange(null)}
                className="size-11 shrink-0 px-0"
              >
                <Icon name="x" size={18} />
              </Button>
            </div>
            <div className="border-t border-border px-4 py-3">
              <p className="m-0 text-xs text-muted-foreground">{t('depositLoan.hint')}</p>
            </div>
          </>
        )}
      </div>

      {deadline && endDate && endDate > deadline && (
        <p role="status" data-testid="deposit-loan-warning" className="m-0 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-foreground">
          {t('depositLoan.endsAfterBill', { date: formatDayMonthYear(deadline) })}
        </p>
      )}

      {pickerOpen && (
        <Sheet
          open
          onClose={() => setPickerOpen(false)}
          title={t('depositLoan.pick')}
          finalFocusRef={triggerRef}
        >
          <ChoiceGroup
            value={value ?? ''}
            onValueChange={(next) => {
              onChange(next === '' ? null : next);
              setPickerOpen(false);
            }}
            aria-label={t('depositLoan.pick')}
            className="gap-0"
          >
            <GroupedList bordered>
              <ChoiceItem
                value=""
                data-testid="deposit-loan-option-none"
                onClick={() => {
                  if (value === null) setPickerOpen(false);
                }}
                className={cn(
                  'flex min-h-11 w-full items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left text-sm text-foreground transition-colors hover:bg-accent motion-reduce:transition-none',
                  value === null ? 'font-semibold bg-secondary/40' : 'font-medium text-muted-foreground',
                )}
              >
                <span className="min-w-0 break-words">{t('depositLoan.none')}</span>
                {value === null && <Icon name="check" size={18} className="shrink-0 text-primary" />}
              </ChoiceItem>
              {activeLoans.map((item) => {
                const selected = item.id === value;
                return (
                  <ChoiceItem
                    key={item.id}
                    value={item.id}
                    data-testid={`deposit-loan-option-${item.id}`}
                    onClick={() => {
                      if (selected) setPickerOpen(false);
                    }}
                    className={cn(
                      'flex min-h-11 w-full items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-accent motion-reduce:transition-none',
                      selected && 'bg-secondary/40',
                    )}
                  >
                    <span className="min-w-0 break-words">{item.name}</span>
                    {selected && <Icon name="check" size={18} className="shrink-0 text-primary" />}
                  </ChoiceItem>
                );
              })}
            </GroupedList>
          </ChoiceGroup>
        </Sheet>
      )}
    </div>
  );
}
