import type { JSX } from 'react';
import type { CurrencyCode } from '@cc/core';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import type { useEntryFx } from '../../screens/entry/useEntryFx';

export interface EntryFxRateProps {
  fx: ReturnType<typeof useEntryFx>;
  currency: CurrencyCode;
  fxWalletMinor: number | null;
  walletCurrency: CurrencyCode;
  hasArchivedWallet: boolean;
  isSaving: boolean;
  primaryMinor: number | null;
}

/** The exchange rate of a foreign entry, with notes when the bank total is released or the amount is too large. */
export function EntryFxRate({
  fx,
  currency,
  fxWalletMinor,
  walletCurrency,
  hasArchivedWallet,
  isSaving,
  primaryMinor,
}: EntryFxRateProps): JSX.Element {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <FxRateStrip
        currency={currency}
        rate={fx.rate}
        vndTotal={fxWalletMinor}
        targetCurrency={walletCurrency}
        bankTotal={fx.rateMode === 'total' && fx.lockedTotal !== null}
        disabled={hasArchivedWallet || isSaving}
        onClick={() => fx.openSheet('rate')}
      />
      <p
        data-testid="fx-lock-released"
        role="status"
        className={cn(fx.lockReleased ? 'm-0 px-1 text-sm text-muted-foreground' : 'sr-only')}
      >
        {fx.lockReleased ? t('fx.form.lockReleased') : null}
      </p>
      {primaryMinor !== null && fx.rate !== null && fxWalletMinor === null && (
        <div
          data-testid="fx-over-limit"
          role="alert"
          className="fsl-field-error px-1 text-sm text-danger"
        >
          {walletCurrency === 'VND'
            ? t('fx.form.overLimit')
            : t('fx.overLimitPair', { code: walletCurrency })}
        </div>
      )}
    </div>
  );
}
