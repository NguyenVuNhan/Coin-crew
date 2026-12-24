import { useState, type JSX } from 'react';
import { formatMoney, type WalletDetailView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';
import { WalletIcon } from '@cc/web-shared/components/WalletIcon';

export interface CashWalletRowProps {
  direction: 'from' | 'to';
  ownWallet: WalletDetailView;
  ownCash: number;
  wallets: { wallet: WalletDetailView; available: number }[];
  value: string | null;
  onPick(value: string | null): void;
  /** Shown when the starting payer moved off own cash. */
  reason: string | null;
  /** Saved wallet when editing an entry whose payer is now archived. */
  savedWallet?: WalletDetailView | null;
  /** Unreserved shortfall warning text (does not block saving). */
  shortfall?: string | null;
  /** The payer can't cover it, so saving is off; the reason is shown next to Save. */
  blocked?: boolean;
}

/** Row + bottom-sheet picker for choosing which wallet pays for or receives cash from a trade/deposit. */
export function CashWalletRow({
  direction,
  ownWallet,
  ownCash,
  wallets,
  value,
  onPick,
  reason,
  savedWallet,
  shortfall,
  blocked = false,
}: CashWalletRowProps): JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);

  const label =
    direction === 'from' ? t('personalEntry.paidFrom') : t('personalEntry.moneyGoesTo');

  const selectedEntry = value !== null ? wallets.find((w) => w.wallet.id === value) : undefined;
  const fallbackWallet =
    value !== null && !selectedEntry && savedWallet?.id === value ? savedWallet : null;

  const displayWallet = selectedEntry?.wallet ?? fallbackWallet ?? ownWallet;
  const displayName =
    value === null
      ? t('personalEntry.cashInWallet', { wallet: ownWallet.name })
      : displayWallet.name;
  const displayAvailable =
    value === null
      ? ownCash
      : selectedEntry
        ? selectedEntry.available
        : fallbackWallet
          ? fallbackWallet.balance
          : ownCash;

  const handleChoose = (next: string | null) => {
    onPick(next);
    setOpen(false);
  };

  return (
    <div>
      <button
        type="button"
        data-testid="entry-cash-wallet-row"
        onClick={() => setOpen(true)}
        className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-transparent border-0 text-left cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-sm font-medium text-muted-foreground shrink-0">{label}</span>
        <span className="flex items-center gap-2 min-w-0">
          <WalletIcon icon={displayWallet.icon} size="xs" />
          <span className="flex flex-col items-end min-w-0">
            <span className="text-base font-medium text-foreground truncate max-w-full">
              {displayName}
            </span>
            {direction === 'from' && (
              <span
                className={cn('text-xs tabular-nums', blocked ? 'text-danger' : 'text-muted-foreground')}
              >
                {t('personalEntry.cashLeft', {
                  amount: formatMoney(displayAvailable, displayWallet.currency),
                })}
              </span>
            )}
          </span>
          <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
        </span>
      </button>

      {reason && (
        <p
          data-testid="entry-cash-wallet-reason"
          className="m-0 px-4 pb-2.5 text-sm text-muted-foreground tabular-nums"
        >
          {reason}
        </p>
      )}
      {!blocked && shortfall && (
        <p
          data-testid="entry-cash-wallet-shortfall"
          className="m-0 px-4 pb-2.5 text-sm text-warning tabular-nums"
        >
          {shortfall}
        </p>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <div data-testid="cash-wallet-picker-list" className="flex flex-col divide-y divide-border">
          <button
            type="button"
            data-testid="cash-wallet-option-own"
            aria-current={value === null ? 'true' : undefined}
            onClick={() => handleChoose(null)}
            className={cn(
              'min-h-11 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              value === null ? 'bg-accent' : 'bg-transparent hover:bg-muted',
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <WalletIcon icon={ownWallet.icon} size="sm" />
              <div className="flex flex-col min-w-0">
                <span className="text-base font-medium text-foreground truncate">
                  {t('personalEntry.cashInWallet', { wallet: ownWallet.name })}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('personalEntry.cashLeft', { amount: formatMoney(ownCash, ownWallet.currency) })}
                </span>
              </div>
            </div>
            {value === null && <Icon name="check" size={18} className="text-primary shrink-0" />}
          </button>

          {wallets.map(({ wallet: w, available }) => {
            const isSelected = value === w.id;
            return (
              <button
                key={w.id}
                type="button"
                data-testid={`cash-wallet-option-${w.id}`}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => handleChoose(w.id)}
                className={cn(
                  'min-h-11 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected ? 'bg-accent' : 'bg-transparent hover:bg-muted',
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <WalletIcon icon={w.icon} size="sm" />
                  <div className="flex flex-col min-w-0">
                    <span className="text-base font-medium text-foreground truncate">{w.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {t('personalEntry.cashLeft', { amount: formatMoney(available, w.currency) })}
                    </span>
                  </div>
                </div>
                {isSelected && <Icon name="check" size={18} className="text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}
