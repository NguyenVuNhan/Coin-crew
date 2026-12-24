import { useEffect, useState, type JSX } from 'react';
import { BANKS, formatMoney, type WalletDetailView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useCreditCheck,
  useDismissCreditCheck,
  useFixCreditCheck,
} from '@cc/web-data-access/captureKeys';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Card } from '@cc/web-ui/components/ui/card';

export interface CreditCheckPromptProps {
  wallet: WalletDetailView;
}

export function CreditCheckPrompt({ wallet }: CreditCheckPromptProps): JSX.Element | null {
  const t = useT();
  const checkQuery = useCreditCheck(wallet.id);
  const fix = useFixCreditCheck();
  const dismiss = useDismissCreditCheck();
  const [fixedSnackbar, setFixedSnackbar] = useState(false);

  useEffect(() => {
    if (!fixedSnackbar) return undefined;
    const timer = setTimeout(() => setFixedSnackbar(false), 4000);
    return () => clearTimeout(timer);
  }, [fixedSnackbar]);

  const data = checkQuery.data;
  const visible =
    Boolean(data?.show) && data?.reported !== null && data?.computed !== null;

  if (!visible && !fixedSnackbar) {
    return null;
  }

  const bankLabel = wallet.linkedBankCode
    ? (BANKS.find(
        (b) => b.code.toUpperCase() === wallet.linkedBankCode!.toUpperCase(),
      )?.shortName ?? wallet.linkedBankCode)
    : wallet.name;
  const isPending = fix.isPending || dismiss.isPending;

  return (
    <>
      {visible && data && data.reported !== null && data.computed !== null && (
        <Card
          data-testid="credit-check-prompt"
          className="fsl-credit-check rounded-xl bg-warning-soft/50 border border-warning-border shadow-none ring-0 p-4 flex flex-col gap-3"
        >
          <p className="m-0 text-sm font-semibold text-foreground tabular-nums">
            {t('creditCheck.message', {
              bank: bankLabel,
              reported: formatMoney(data.reported, wallet.currency),
              computed: formatMoney(data.computed, wallet.currency),
            })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              data-testid="credit-check-fix"
              loading={fix.isPending}
              disabled={isPending}
              onClick={() =>
                fix.mutate(wallet.id, {
                  onSuccess: () => setFixedSnackbar(true),
                })
              }
            >
              {t('creditCheck.fix')}
            </Button>
            <Button
              variant="ghost"
              className="border border-border"
              data-testid="credit-check-dismiss"
              loading={dismiss.isPending}
              disabled={isPending}
              onClick={() => dismiss.mutate(wallet.id)}
            >
              {t('creditCheck.dismiss')}
            </Button>
          </div>
          {(fix.error || dismiss.error) && (
            <InlineError error={fix.error ?? dismiss.error} />
          )}
        </Card>
      )}
      {fixedSnackbar && <Snackbar message={t('creditCheck.fixed')} />}
    </>
  );
}
