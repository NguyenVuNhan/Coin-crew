import type { Dispatch, JSX, SetStateAction } from 'react';
import type { WalletDetailView } from '@cc/core';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface EntryWalletRowProps {
  walletSheetTarget: 'other' | 'single' | null;
  selectedWallet: WalletDetailView | undefined;
  hasArchivedWallet: boolean;
  setWalletSheetTarget: Dispatch<SetStateAction<'other' | 'single' | null>>;
  someoneElsePaid: boolean;
}

/** The wallet this entry uses; opens the wallet picker. */
export function EntryWalletRow({
  walletSheetTarget,
  selectedWallet,
  hasArchivedWallet,
  setWalletSheetTarget,
  someoneElsePaid,
}: EntryWalletRowProps): JSX.Element {
  const t = useT();
  return (
    <button
      type="button"
      data-testid="entry-wallet-row"
      data-keypad-keep-open="true"
      aria-haspopup="dialog"
      aria-expanded={walletSheetTarget === 'single'}
      aria-label={
        selectedWallet
          ? t('personalEntry.walletChip', {
              name: selectedWallet.name,
              currency: selectedWallet.currency,
            })
          : t('personalEntry.pickWallet')
      }
      disabled={hasArchivedWallet}
      onClick={() => setWalletSheetTarget('single')}
      className={cn(
        'inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full bg-muted text-foreground text-sm font-semibold min-w-0 shrink max-w-36 sm:max-w-44 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border-0',
        hasArchivedWallet
          ? 'opacity-60 cursor-default'
          : 'cursor-pointer hover:bg-muted/80',
      )}
    >
      <WalletIcon icon={selectedWallet?.icon} size="xs" />
      <span
        className={cn(
          'min-w-0 truncate',
          (!selectedWallet || someoneElsePaid) && 'text-muted-foreground',
        )}
      >
        {someoneElsePaid
          ? t('entry.notFromWallet')
          : selectedWallet
            ? selectedWallet.name
            : t('personalEntry.pickWallet')}
      </span>
      {selectedWallet && selectedWallet.currency !== 'VND' && (
        <span
          data-testid="entry-wallet-currency"
          className="text-xs text-muted-foreground shrink-0"
        >
          {selectedWallet.currency}
        </span>
      )}
      {!hasArchivedWallet && (
        <Icon name="chevronDown" size={14} className="text-muted-foreground shrink-0" />
      )}
    </button>
  );
}
