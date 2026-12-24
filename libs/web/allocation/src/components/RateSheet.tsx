import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';
import {
  CURRENCIES,
  formatMoney,
  formatVnd,
  parseVnd,
  type CurrencyCode,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useSetWalletRate } from '@cc/web-data-access/allocation';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';

export interface RateSheetWallet {
  walletId: string;
  name: string;
  currency: CurrencyCode;
  balance: number;
}

export interface RateSheetProps {
  open: boolean;
  wallet: RateSheetWallet | null;
  onClose: () => void;
}

export function RateSheet({ open, wallet, onClose }: RateSheetProps): JSX.Element {
  const t = useT();
  const setRate = useSetWalletRate();
  const [vndText, setVndText] = useState('');

  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setVndText('');
      setRate.reset();
    }
    prevOpenRef.current = open;
  }, [open, setRate]);

  const parsedVnd = vndText.trim() !== '' ? parseVnd(vndText.trim()) : null;
  const decimals = wallet ? CURRENCIES[wallet.currency].decimals : 0;
  const units = wallet ? wallet.balance / 10 ** decimals : 0;
  const impliedRate =
    wallet && parsedVnd !== null && units > 0
      ? Math.round(parsedVnd / units)
      : null;

  const canSave = wallet !== null && parsedVnd !== null && parsedVnd > 0 && !setRate.isPending;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!wallet || parsedVnd === null || parsedVnd <= 0) return;
    setRate.mutate(
      { walletId: wallet.walletId, vndAmount: parsedVnd },
      {
        onSuccess: () => {
          onClose();
        },
      },
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={wallet ? t('alloc.rateTitle', { wallet: wallet.name }) : ''}
    >
      <form
        data-testid="rate-sheet"
        onSubmit={handleSubmit}
        className="flex flex-col gap-3"
      >
        {wallet && (
          <p className="m-0 text-sm text-muted-foreground tabular-nums">
            {t('alloc.ratePrompt', {
              amount: formatMoney(wallet.balance, wallet.currency),
            })}
          </p>
        )}

        <Input
          type="text"
          inputMode="decimal"
          value={vndText}
          onChange={(e) => setVndText(e.target.value)}
          placeholder={t('alloc.freePlaceholder')}
          aria-label={wallet ? t('alloc.rateTitle', { wallet: wallet.name }) : t('alloc.rateSave')}
          className="min-h-11 rounded-xl text-base tabular-nums text-right font-semibold"
        />

        {wallet && impliedRate !== null && (
          <p className="m-0 text-xs text-muted-foreground tabular-nums">
            {t('alloc.rateImplied', {
              currency: wallet.currency,
              rate: formatVnd(impliedRate),
            })}
          </p>
        )}

        {setRate.error && <InlineError error={setRate.error} />}

        <Button
          type="submit"
          variant="primary"
          block
          disabled={!canSave}
          loading={setRate.isPending}
        >
          {t('alloc.rateSave')}
        </Button>
      </form>
    </Sheet>
  );
}
