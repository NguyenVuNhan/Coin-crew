import type { Dispatch, JSX, SetStateAction } from 'react';
import { type ContractLoanBase, formatMoney } from '@cc/core';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Icon } from '@cc/web-ui/components/icons';
import { useT } from '../../copy';

export interface BorrowLoanSheetProps {
  borrowLoanSheetOpen: boolean;
  setBorrowLoanSheetOpen: Dispatch<SetStateAction<boolean>>;
  borrowLoanId: string | null;
  setBorrowLoanId: Dispatch<SetStateAction<string | null>>;
  activeLoans: ContractLoanBase[];
}

/** Which loan the borrowed money belongs to, or none. */
export function BorrowLoanSheet({
  borrowLoanSheetOpen,
  setBorrowLoanSheetOpen,
  borrowLoanId,
  setBorrowLoanId,
  activeLoans,
}: BorrowLoanSheetProps): JSX.Element {
  const t = useT();
  return (
    <Sheet
      open={borrowLoanSheetOpen}
      onClose={() => setBorrowLoanSheetOpen(false)}
      title={t('loanManual.draw')}
    >
      <GroupedList>
        <button
          type="button"
          data-testid="borrow-loan-option-none"
          aria-current={!borrowLoanId ? 'true' : undefined}
          onClick={() => {
            setBorrowLoanId(null);
            setBorrowLoanSheetOpen(false);
          }}
          className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="text-base font-medium text-foreground">
            {t('loans.linkLoanNone')}
          </span>
          {!borrowLoanId && <Icon name="check" size={18} className="text-primary shrink-0" />}
        </button>
        {activeLoans.map((loan) => {
          const isSelected = borrowLoanId === loan.id;
          const leftToPayText = t('loans.leftToPayShort', {
            amount: formatMoney(loan.state.principalLeft, 'VND'),
          });
          return (
            <button
              key={loan.id}
              type="button"
              data-testid={`borrow-loan-option-${loan.id}`}
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => {
                setBorrowLoanId(loan.id);
                setBorrowLoanSheetOpen(false);
              }}
              className="w-full min-h-12 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="text-base font-semibold text-foreground truncate">
                  {loan.name}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums truncate">
                  {loan.lender ? `${loan.lender} · ${leftToPayText}` : leftToPayText}
                </span>
              </span>
              {isSelected && <Icon name="check" size={18} className="text-primary shrink-0" />}
            </button>
          );
        })}
      </GroupedList>
    </Sheet>
  );
}
