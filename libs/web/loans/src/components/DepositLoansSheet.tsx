import { useId, useMemo, useState, type JSX, type RefObject } from 'react';
import { formatMoney } from '@cc/core';
import {
  loanMissing,
  MAX_SAVING_LOANS,
  previewSaving,
  type LoanSavingsPlan,
} from '@cc/core-loans';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { Button } from '@cc/web-ui/components/Button';
import { ChoiceGroup, ChoiceItem } from '@cc/web-ui/components/ChoiceGroup';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../copy';
import {
  loansAddUp,
  NO_LOANS,
  parseLoanAmount,
  type DepositLoans,
} from './depositLoans';

export interface DepositLoansSheetProps {
  open: boolean;
  onClose(): void;
  value: DepositLoans;
  onApply(next: DepositLoans): void;
  activeLoans: readonly { id: string; name: string }[];
  archivedLoanIds: ReadonlySet<string>;
  amount: number;
  walletId: string;
  endDate: string | null;
  ownCashUsed: number;
  replacesDepositId?: string;
  plan: LoanSavingsPlan | undefined;
  planLoading: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

function initDraft(value: DepositLoans, archivedLoanIds: ReadonlySet<string>): DepositLoans {
  const loans = value.loans
    .filter((loan) => !archivedLoanIds.has(loan.loanId))
    .map((loan) => ({ loanId: loan.loanId, amountText: loan.amountText }));
  if (loans.length < 2) {
    return {
      mode: 'auto',
      loans: loans.map((loan) => ({ loanId: loan.loanId, amountText: '' })),
    };
  }
  return { mode: value.mode, loans };
}

function normalizeDraft(draft: DepositLoans): DepositLoans {
  if (draft.loans.length === 0) return NO_LOANS;
  if (draft.loans.length === 1) {
    return { mode: 'auto', loans: [{ loanId: draft.loans[0]!.loanId, amountText: '' }] };
  }
  if (draft.mode === 'auto') {
    return {
      mode: 'auto',
      loans: draft.loans.map((loan) => ({ loanId: loan.loanId, amountText: '' })),
    };
  }
  return {
    mode: 'typed',
    loans: draft.loans.map((loan) => {
      const parsed = parseLoanAmount(loan.amountText);
      return {
        loanId: loan.loanId,
        amountText: parsed !== null ? String(parsed) : loan.amountText.trim(),
      };
    }),
  };
}

export function DepositLoansSheet({
  open,
  onClose,
  value,
  onApply,
  activeLoans,
  archivedLoanIds,
  amount,
  walletId,
  endDate,
  ownCashUsed,
  replacesDepositId,
  plan,
  planLoading,
  triggerRef,
}: DepositLoansSheetProps): JSX.Element {
  const t = useT();
  const baseId = useId();
  const howId = `${baseId}-how`;
  const sumId = `${baseId}-sum`;

  const [prevOpen, setPrevOpen] = useState(open);
  const [draft, setDraft] = useState<DepositLoans>(() => initDraft(value, archivedLoanIds));

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(initDraft(value, archivedLoanIds));
    }
  }

  const loanNameById = useMemo(
    () => new Map(activeLoans.map((loan) => [loan.id, loan.name])),
    [activeLoans],
  );

  const missingByLoan = useMemo(() => {
    if (!plan) return null;
    const planWithoutEdited: LoanSavingsPlan = replacesDepositId
      ? { ...plan, savings: plan.savings.filter((saving) => saving.id !== replacesDepositId) }
      : plan;
    const map = new Map<string, number | null>();
    for (const loan of activeLoans) {
      map.set(loan.id, loanMissing(planWithoutEdited, loan.id));
    }
    return map;
  }, [plan, replacesDepositId, activeLoans]);

  const tickedSet = useMemo(() => new Set(draft.loans.map((loan) => loan.loanId)), [draft.loans]);
  const atLimit = draft.loans.length >= MAX_SAVING_LOANS;
  const cleanAmount = Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
  const showHow = draft.loans.length >= 2;
  const showTyped = showHow && draft.mode === 'typed';

  const handleToggle = (loanId: string, checked: boolean) => {
    setDraft((prev) => {
      if (checked) {
        if (prev.loans.some((loan) => loan.loanId === loanId) || prev.loans.length >= MAX_SAVING_LOANS) {
          return prev;
        }
        return {
          ...prev,
          loans: [...prev.loans, { loanId, amountText: '' }],
        };
      }
      const remaining = prev.loans.filter((loan) => loan.loanId !== loanId);
      if (remaining.length < 2) {
        return {
          mode: 'auto',
          loans: remaining.map((loan) => ({ loanId: loan.loanId, amountText: '' })),
        };
      }
      return { ...prev, loans: remaining };
    });
  };

  const handleModeChange = (nextMode: string) => {
    if (nextMode !== 'auto' && nextMode !== 'typed') return;
    if (nextMode === draft.mode) return;
    if (nextMode === 'auto') {
      setDraft((prev) => ({
        mode: 'auto',
        loans: prev.loans.map((loan) => ({ loanId: loan.loanId, amountText: '' })),
      }));
      return;
    }
    if (cleanAmount <= 0) return;
    const cleanOwnCash = Number.isSafeInteger(ownCashUsed) && ownCashUsed > 0 ? ownCashUsed : 0;
    const autoShares = plan
      ? previewSaving(plan, {
          amount: cleanAmount,
          endDate,
          walletId,
          links: draft.loans.map((loan) => ({ loanId: loan.loanId, typedAmount: null })),
          ownCashUsed: cleanOwnCash,
          replacesDepositId,
        }).shares
      : null;
    const shareByLoan = new Map(autoShares?.map((share) => [share.loanId, share.amount]) ?? []);
    setDraft((prev) => ({
      mode: 'typed',
      loans: prev.loans.map((loan) => {
        const share = shareByLoan.get(loan.loanId);
        return {
          loanId: loan.loanId,
          amountText: share !== undefined && share > 0 ? String(share) : '',
        };
      }),
    }));
  };

  const handleAmountChange = (loanId: string, nextText: string) => {
    setDraft((prev) => ({
      ...prev,
      loans: prev.loans.map((loan) =>
        loan.loanId === loanId ? { ...loan, amountText: nextText } : loan,
      ),
    }));
  };

  let typedProblem: string | null = null;
  if (showTyped) {
    if (cleanAmount <= 0) {
      typedProblem = t('depositLoans.amountFirst');
    } else {
      let sum = 0n;
      let zeroLoanId: string | null = null;
      for (const item of draft.loans) {
        const parsed = parseLoanAmount(item.amountText);
        if (parsed === null || parsed < 1) {
          if (zeroLoanId === null) zeroLoanId = item.loanId;
        } else {
          sum += BigInt(parsed);
        }
      }
      if (zeroLoanId !== null) {
        const name = loanNameById.get(zeroLoanId) ?? t('depositLoan.label');
        typedProblem = t('depositLoans.zero', { name });
      } else {
        const diff = BigInt(cleanAmount) - sum;
        if (diff > 0n) {
          typedProblem = t('depositLoans.left', { amount: formatMoney(Number(diff), 'VND') });
        } else if (diff < 0n) {
          typedProblem = t('depositLoans.over', { amount: formatMoney(Number(-diff), 'VND') });
        }
      }
    }
  }

  const canDone = loansAddUp(draft, cleanAmount);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('depositLoans.pick')}
      finalFocusRef={triggerRef}
      footer={
        <div className="flex flex-col gap-2">
          {showTyped && (
            <p
              id={sumId}
              role="status"
              data-testid="deposit-loans-sum"
              className={cn(
                'm-0 text-sm tabular-nums',
                typedProblem ? 'text-danger' : 'sr-only',
              )}
            >
              {typedProblem ?? ''}
            </p>
          )}
          <Button
            type="button"
            variant="primary"
            block
            data-testid="deposit-loans-done"
            disabled={!canDone}
            aria-describedby={showTyped && typedProblem ? sumId : undefined}
            onClick={() => {
              if (!canDone) return;
              onApply(normalizeDraft(draft));
              onClose();
            }}
          >
            {t('depositLoans.done')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 pb-1">
        <div className="flex flex-col gap-2">
          <GroupedList bordered>
            {activeLoans.map((loan) => {
              const checkboxId = `${baseId}-loan-${loan.id}`;
              const checked = tickedSet.has(loan.id);
              const disabled = atLimit && !checked;
              let needText: string | null = null;
              if (missingByLoan) {
                const missing = missingByLoan.get(loan.id) ?? null;
                if (missing === null) needText = t('depositLoans.noBill');
                else if (missing === 0) needText = t('depositLoans.enough');
                else needText = t('depositLoans.missing', { amount: formatMoney(missing, 'VND') });
              }
              const checkboxLabel = needText ? `${loan.name}, ${needText}` : loan.name;
              return (
                <Label
                  key={loan.id}
                  htmlFor={checkboxId}
                  data-testid={`deposit-loan-option-${loan.id}`}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-3 px-4 py-3 font-normal transition-colors motion-reduce:transition-none',
                    disabled
                      ? 'cursor-not-allowed opacity-50'
                      : 'cursor-pointer hover:bg-accent',
                  )}
                >
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={disabled}
                    aria-label={checkboxLabel}
                    onCheckedChange={(next) => handleToggle(loan.id, next === true)}
                  />
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="min-w-0 break-words text-sm font-semibold text-foreground">
                      {loan.name}
                    </span>
                    {planLoading && !missingByLoan ? (
                      <Skeleton width={72} height={14} radius="sm" className="ml-auto shrink-0" />
                    ) : needText ? (
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                        {needText}
                      </span>
                    ) : null}
                  </span>
                </Label>
              );
            })}
          </GroupedList>
          {atLimit && (
            <p role="status" className="m-0 text-xs text-muted-foreground">
              {t('depositLoans.limit', { count: MAX_SAVING_LOANS })}
            </p>
          )}
        </div>

        {showHow && (
          <div className="flex flex-col gap-2">
            <span id={howId} className="text-sm font-medium text-muted-foreground">
              {t('depositLoans.how')}
            </span>
            <ChoiceGroup
              value={draft.mode}
              onValueChange={handleModeChange}
              aria-labelledby={howId}
              className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2"
            >
              <ChoiceItem
                value="auto"
                data-testid="deposit-loans-mode-auto"
                className={cn(
                  'rounded-full px-4 py-2 text-center text-sm font-semibold transition-colors motion-reduce:transition-none',
                  draft.mode === 'auto'
                    ? 'bg-secondary text-secondary-foreground'
                    : 'bg-muted text-foreground hover:bg-accent',
                )}
              >
                {t('depositLoans.auto')}
              </ChoiceItem>
              <ChoiceItem
                value="typed"
                data-testid="deposit-loans-mode-typed"
                disabled={cleanAmount <= 0}
                className={cn(
                  'rounded-full px-4 py-2 text-center text-sm font-semibold transition-colors motion-reduce:transition-none',
                  draft.mode === 'typed'
                    ? 'bg-secondary text-secondary-foreground'
                    : 'bg-muted text-foreground hover:bg-accent',
                )}
              >
                {t('depositLoans.typed')}
              </ChoiceItem>
            </ChoiceGroup>
            {cleanAmount <= 0 && (
              <p className="m-0 text-xs text-muted-foreground">{t('depositLoans.amountFirst')}</p>
            )}
          </div>
        )}

        {showTyped && (
          <div className="flex flex-col gap-2">
            {draft.loans.map((item) => {
              const name = loanNameById.get(item.loanId) ?? t('depositLoan.label');
              return (
                <div
                  key={item.loanId}
                  className="rounded-xl border border-border overflow-hidden"
                >
                  <AmountField
                    label={t('depositLoans.amountFor', { name })}
                    value={item.amountText}
                    currency="VND"
                    stacked
                    inputTestId={`deposit-loans-amount-${item.loanId}`}
                    onChange={(next) => handleAmountChange(item.loanId, next)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
