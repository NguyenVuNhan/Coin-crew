import type { JSX, RefObject } from 'react';
import { formatMoney } from '@cc/core';
import { splitByShares, type SavingShare } from '@cc/core-loans';
import { Button } from '@cc/web-ui/components/Button';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Icon } from '@cc/web-ui/components/icons';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { cn } from '@cc/web-ui/lib/utils';
import { formatDayMonthYear } from '@cc/web-util/localDate';
import { useT } from '../copy';
import { shareColorClass, type DepositLoans } from './depositLoans';

export interface DepositLoansCardProps {
  value: DepositLoans;
  amount: number;
  loanNames: ReadonlyMap<string, string>;
  shares: readonly SavingShare[] | null;
  returnAmount?: number;
  loading: boolean;
  error: boolean;
  pickerOpen: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onEdit(): void;
  onRemoveAll(): void;
}

export function DepositLoansCard({
  value,
  amount,
  loanNames,
  shares,
  returnAmount,
  loading,
  error,
  pickerOpen,
  triggerRef,
  onEdit,
  onRemoveAll,
}: DepositLoansCardProps): JSX.Element {
  const t = useT();
  const showShares = amount > 0;
  const shareByLoan = new Map(shares?.map((share) => [share.loanId, share]) ?? []);

  let shareSum = 0n;
  if (shares) {
    for (const loan of value.loans) {
      const share = shareByLoan.get(loan.loanId);
      if (share && share.amount > 0) shareSum += BigInt(share.amount);
    }
  }
  const returns = returnAmount !== undefined && Number.isSafeInteger(returnAmount) &&
    returnAmount >= amount && showShares && shareSum === BigInt(amount)
    ? splitByShares(returnAmount, value.loans.map(l => shareByLoan.get(l.loanId)?.amount ?? 0), amount)
    : null;
  const barWhole = Math.max(amount > 0 ? amount : 0, Number(shareSum));
  const showBar = showShares && (loading || (!error && shares !== null && shareSum > 0n && barWhole > 0));

  return (
    <GroupedList data-testid="deposit-loans-card">
      <div className="flex flex-col">
        <div className="flex min-h-11 items-center justify-between gap-2 px-4 py-2">
          <button
            ref={triggerRef}
            type="button"
            data-testid="deposit-loan-row"
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            onClick={onEdit}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border-0 bg-transparent px-0 text-left text-sm font-semibold text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
              <Icon name="house" size={16} />
            </span>
            <span className="min-w-0 flex-1 break-words">
              {t('depositLoans.title', { count: value.loans.length })}
            </span>
            <span className="sr-only"> {t('depositLoans.edit')}</span>
            <Icon name="edit" size={16} className="shrink-0 text-muted-foreground" />
          </button>
          <Button
            type="button"
            variant="ghost"
            data-testid="deposit-loan-remove"
            aria-label={t('depositLoans.removeAll')}
            onClick={onRemoveAll}
            className="size-11 shrink-0 px-0"
          >
            <Icon name="x" size={18} />
          </Button>
        </div>
        {showBar && (
          <div className="px-4 pb-3" aria-hidden="true">
            {loading ? (
              <Skeleton width="100%" height={8} radius="pill" />
            ) : (
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                {value.loans.map((loan, index) => {
                  const share = shareByLoan.get(loan.loanId);
                  if (!share || share.amount <= 0) return null;
                  return (
                    <div
                      key={loan.loanId}
                      className={cn('h-full', shareColorClass(index))}
                      style={{ width: `${(share.amount / barWhole) * 100}%` }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {value.loans.map((loan, index) => {
        const name = loanNames.get(loan.loanId) ?? t('depositLoan.label');
        const share = shareByLoan.get(loan.loanId);
        const subtitle = returns
          ? t('deposit.loanReturn', { amount: formatMoney(returns[index]!, 'VND') })
          : showShares && !loading && !error && share
            ? share.billDate
              ? t('depositLoans.bill', { date: formatDayMonthYear(share.billDate) })
              : t('depositLoans.rest')
            : null;
        return (
          <div
            key={loan.loanId}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-3"
          >
            <div className="flex min-w-[min(100%,8rem)] flex-1 items-start gap-2.5">
              <span
                aria-hidden="true"
                className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', shareColorClass(index))}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 break-words text-sm font-semibold text-foreground">{name}</p>
                {subtitle && (
                  <p className="m-0 break-words text-xs text-muted-foreground">{subtitle}</p>
                )}
              </div>
            </div>
            {showShares &&
              (loading ? (
                <Skeleton width={88} height={18} radius="sm" className="ml-auto shrink-0" />
              ) : !error && share ? (
                <span
                  data-testid={`deposit-loans-share-${loan.loanId}`}
                  className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-foreground"
                >
                  {formatMoney(share.amount, 'VND')}
                </span>
              ) : null)}
          </div>
        );
      })}

      <div className="px-4 py-3">
        <p className="m-0 text-xs text-muted-foreground">
          {error
            ? t('depositLoans.previewError')
            : value.mode === 'typed'
              ? t('depositLoans.typedHint')
              : t('depositLoans.autoHint')}
        </p>
      </div>
    </GroupedList>
  );
}
