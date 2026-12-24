import type { Dispatch, JSX, SetStateAction } from 'react';
import type { WalletDetailView } from '@cc/core';
import { WalletPickerSheet } from '@cc/web-shared/components/WalletPickerSheet';

export interface EntryWalletSheetProps {
  walletSheetTarget: 'other' | 'single' | null;
  setWalletSheetTarget: Dispatch<SetStateAction<'other' | 'single' | null>>;
  activeWallets: WalletDetailView[];
  isLoanDisburseTransfer: boolean;
  otherWallet: WalletDetailView | undefined;
  selectedWallet: WalletDetailView | undefined;
  handleWalletPick: (pickedId: string, target?: 'other' | 'single' | null) => void;
  canOfferToLoans: boolean;
  transferPickerLoans: { id: string; name: string; lender: string; principalLeft: number }[];
  canOfferFromLoans: boolean;
  handlePickLoanFromTransfer: (loanId: string) => void;
  handlePickFromLoanTransfer: (loanId: string) => void;
  handleNewLoanFromTransfer: () => void;
}

/** The wallet picker, with loans to choose when moving money. */
export function EntryWalletSheet({
  walletSheetTarget,
  setWalletSheetTarget,
  activeWallets,
  isLoanDisburseTransfer,
  otherWallet,
  selectedWallet,
  handleWalletPick,
  canOfferToLoans,
  transferPickerLoans,
  canOfferFromLoans,
  handlePickLoanFromTransfer,
  handlePickFromLoanTransfer,
  handleNewLoanFromTransfer,
}: EntryWalletSheetProps): JSX.Element {
  return (
    <WalletPickerSheet
      open={walletSheetTarget !== null}
      onClose={() => setWalletSheetTarget(null)}
      wallets={activeWallets}
      selectedId={
        walletSheetTarget === 'other'
          ? isLoanDisburseTransfer
            ? null
            : (otherWallet?.id ?? null)
          : (selectedWallet?.id ?? null)
      }
      onPick={handleWalletPick}
      loans={
        canOfferToLoans
          ? transferPickerLoans
          : canOfferFromLoans
            ? transferPickerLoans
            : undefined
      }
      onPickLoan={
        canOfferToLoans
          ? handlePickLoanFromTransfer
          : canOfferFromLoans
            ? handlePickFromLoanTransfer
            : undefined
      }
      onNewLoan={canOfferFromLoans ? handleNewLoanFromTransfer : undefined}
    />
  );
}
