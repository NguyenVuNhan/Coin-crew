import type { JSX } from 'react';
import { formatMoney, type WalletDetailView } from '@cc/core';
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
  /** Contract loans shown in their own "Khoản vay" section under the wallets. */
  loans?: Array<{ id: string; name: string; lender?: string | null; principalLeft: number }>;
  onPickLoan?(loanId: string): void;
  /** Shows a "Khoản vay mới…" row at the end of the loans section. */
  onNewLoan?(): void;
  /** Adds a first row for "not in a wallet" (e.g. a group expense paid by card). */
  noneOption?: { label: string; hint?: string; selected: boolean; onPick(): void; testId?: string };
}

/** Bottom sheet listing wallets (icon, name, currency, balance, check on the selected one). */
export function WalletPickerSheet({
  open,
  onClose,
  wallets,
  selectedId,
  onPick,
  title,
  loans,
  onPickLoan,
  onNewLoan,
  noneOption,
}: WalletPickerSheetProps): JSX.Element {
  const t = useT();
  const hasLoansSection = Boolean((loans && loans.length > 0) || onNewLoan);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title ?? (hasLoansSection ? t('loans.pickWalletOrLoan') : t('personalEntry.pickWallet'))}
    >
      <div data-testid="wallet-picker-list" className="flex flex-col divide-y divide-border">
        {noneOption && (
          <button
            type="button"
            data-testid={noneOption.testId ?? 'wallet-option-none'}
            aria-current={noneOption.selected ? 'true' : undefined}
            onClick={noneOption.onPick}
            className={cn(
              'min-h-11 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              noneOption.selected ? 'bg-accent' : 'bg-transparent hover:bg-muted',
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="size-9 shrink-0 rounded-xl bg-muted text-muted-foreground inline-flex items-center justify-center"
                aria-hidden="true"
              >
                <Icon name="wallet" size={18} />
              </span>
              <div className="flex flex-col min-w-0">
                <span className="text-base font-medium text-foreground">{noneOption.label}</span>
                {noneOption.hint && (
                  <span className="text-xs text-muted-foreground">{noneOption.hint}</span>
                )}
              </div>
            </div>
            {noneOption.selected && (
              <Icon name="check" size={18} className="text-primary shrink-0" />
            )}
          </button>
        )}
        {wallets.map((w) => {
          const isSelected = w.id === selectedId;
          return (
            <button
              key={w.id}
              type="button"
              data-testid={`wallet-option-${w.id}`}
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => onPick(w.id)}
              className={cn(
                'min-h-11 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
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

      {hasLoansSection && (
        <div className="mt-4">
          <p className="m-0 mb-1 px-2 text-xs font-semibold text-muted-foreground">
            {t('loans.pickerSection')}
          </p>
          <div data-testid="wallet-picker-loans" className="flex flex-col divide-y divide-border">
            {loans?.map((loan) => (
              <button
                key={loan.id}
                type="button"
                data-testid={`loan-option-${loan.id}`}
                onClick={() => onPickLoan?.(loan.id)}
                className="min-h-12 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl bg-transparent hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    aria-hidden="true"
                    className="grid place-items-center shrink-0 size-9 rounded-xl bg-secondary text-secondary-foreground"
                  >
                    <Icon name="house" size={18} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-base font-medium text-foreground truncate">
                      {loan.name}
                    </span>
                    {loan.lender && (
                      <span className="text-xs text-muted-foreground truncate">
                        {loan.lender}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-sm text-muted-foreground tabular-nums shrink-0">
                  {t('loans.leftToPayShort', { amount: formatMoney(loan.principalLeft, 'VND') })}
                </span>
              </button>
            ))}
            {onNewLoan && (
              <button
                type="button"
                data-testid="loan-option-new"
                onClick={onNewLoan}
                className="min-h-12 px-2 py-3 flex items-center justify-between gap-3 border-0 text-left cursor-pointer rounded-xl bg-transparent hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    aria-hidden="true"
                    className="grid place-items-center shrink-0 size-9 rounded-xl bg-muted text-primary"
                  >
                    <Icon name="plus" size={18} />
                  </div>
                  <span className="text-base font-medium text-primary truncate">
                    {t('loans.pickerNew')}
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
