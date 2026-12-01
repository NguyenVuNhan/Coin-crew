import type { JSX } from 'react';
import type { WalletDetailView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';
import { WalletIcon } from './WalletIcon';

export interface WalletPickerSheetProps {
  open: boolean;
  onClose(): void;
  /** Wallets to offer; callers filter (active only, VND only, not yet used…). */
  wallets: WalletDetailView[];
  selectedId: string | null;
  onPick(walletId: string): void;
  /** Sheet title; defaults to "Chọn ví". */
  title?: string;
}

/** Bottom sheet listing wallets (icon, name, currency, balance, check on the selected one). */
export function WalletPickerSheet({
  open,
  onClose,
  wallets,
  selectedId,
  onPick,
  title,
}: WalletPickerSheetProps): JSX.Element {
  const t = useT();
  return (
    <Sheet open={open} onClose={onClose} title={title ?? t('personalEntry.pickWallet')}>
      <div data-testid="wallet-picker-list" className="flex flex-col divide-y divide-border">
        {wallets.map((w) => {
          const isSelected = w.id === selectedId;
          return (
            <button
              key={w.id}
              type="button"
              data-testid={`wallet-option-${w.id}`}
              aria-pressed={isSelected}
              onClick={() => onPick(w.id)}
              className={cn(
                'min-h-11 px-2 py-3 flex items-center justify-between gap-3 border-x-0 border-t-0 text-left cursor-pointer rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isSelected ? 'bg-accent' : 'bg-transparent hover:bg-muted',
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <WalletIcon icon={w.icon} size="sm" />
                <div className="flex flex-col min-w-0">
                  <span className="text-base font-medium text-foreground truncate">{w.name}</span>
                  <span className="text-xs text-muted-foreground">{w.currency}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Amount value={w.balance} currency={w.currency} size="sm" tone="neutral" />
                {isSelected && <Icon name="check" size={18} className="text-primary" />}
              </div>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
