import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import type { ContractLoanBase } from '@cc/core';
import { Icon } from '@cc/web-ui/components/icons';
import { useT } from '../../copy';

export interface TransferLoanSourceProps {
  setWalletSheetTarget: Dispatch<SetStateAction<'other' | 'single' | null>>;
  transferFromLoan: ContractLoanBase;
  focusOtherWalletRowRef: RefObject<boolean>;
  setTransferFromLoanId: Dispatch<SetStateAction<string | null>>;
}

/** The loan a transfer comes from, in place of a wallet. */
export function TransferLoanSource({
  setWalletSheetTarget,
  transferFromLoan,
  focusOtherWalletRowRef,
  setTransferFromLoanId,
}: TransferLoanSourceProps): JSX.Element {
  const t = useT();
  return (
    <div
      data-testid="entry-transfer-loan-from"
      className="w-full min-h-11 flex items-center"
    >
      <button
        type="button"
        onClick={() => setWalletSheetTarget('other')}
        className="flex-1 min-w-0 min-h-11 pl-4 pr-2 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-sm font-medium text-muted-foreground shrink-0">
          {t('personalEntry.fromWallet')}
        </span>
        <span className="flex items-center gap-2 min-w-0 text-base font-medium text-foreground">
          <Icon name="house" size={18} className="text-primary shrink-0" />
          <span className="truncate">{transferFromLoan.name}</span>
          <Icon
            name="chevronRight"
            size={18}
            className="text-muted-foreground shrink-0"
          />
        </span>
      </button>
      <button
        type="button"
        aria-label={t('loans.entryClearLoan')}
        data-testid="entry-transfer-loan-from-clear"
        onClick={() => {
          focusOtherWalletRowRef.current = true;
          setTransferFromLoanId(null);
        }}
        className="size-11 mr-1.5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer border-0 bg-transparent"
      >
        <span
          aria-hidden="true"
          className="size-8 rounded-full bg-muted grid place-items-center"
        >
          <Icon name="x" size={16} />
        </span>
      </button>
    </div>
  );
}
