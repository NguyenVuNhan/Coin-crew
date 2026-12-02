import { useId } from 'react';
import type { TripView } from '@cc/core';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { useT } from '@cc/web-i18n';
import { useTripAction } from '../lib/useTripAction';

/** Admin switch letting a travel group enter expenses in foreign currencies (settled in VND). */
export function MultiCurrencySwitch({ view }: { view: TripView }) {
  const t = useT();
  const switchId = useId();
  const explainId = useId();
  const { busy, error, run } = useTripAction(view.trip.id);
  const on = Boolean(view.trip.multiCurrency);
  // Foreign expenses already in the group: the server's fx context lists their currencies.
  const hasForeign =
    Object.keys(view.fxContext?.rates ?? {}).length > 0 || view.expenses.some((e) => Boolean(e.meta?.fx));
  return (
    <div className="fsl-multi-currency flex flex-col gap-1 p-4 bg-card rounded-xl border border-border">
      <div className="flex items-center justify-between gap-3 min-h-11">
        <Label htmlFor={switchId} className="fsl-multi-currency__label font-semibold text-foreground text-base leading-snug flex-1">
          {t('multiCurrency.title')}
        </Label>
        <Switch
          id={switchId}
          checked={on}
          onCheckedChange={() => run('', { multiCurrency: !on }, 'PATCH')}
          disabled={busy}
          aria-describedby={explainId}
          className="fsl-multi-currency__switch"
        />
      </div>
      <p id={explainId} className="fsl-multi-currency__explain m-0 text-sm text-muted-foreground">
        {t('multiCurrency.explain')}
      </p>
      {!on && hasForeign ? (
        <p data-testid="multi-currency-off-hint" className="fsl-multi-currency__off-hint m-0 text-sm text-muted-foreground">
          {t('multiCurrency.turnedOffHint')}
        </p>
      ) : null}
      {error ? <InlineError error={error} /> : null}
    </div>
  );
}
