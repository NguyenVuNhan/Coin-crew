import { useId, type JSX } from 'react';
import { formatVnd, type ReservationLot, type ReservationLotSelection } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { formatDayMonthYear } from '@cc/web-util/localDate';

export function cashLots(lots: readonly ReservationLot[] | undefined, walletId: string | undefined, date: string) {
  return (lots ?? []).filter(({ location, originDate }) =>
    location.walletId === walletId && !location.depositId && !location.detachedDepositHoldingId && originDate <= date,
  );
}

export function selectCashLots(lots: readonly ReservationLot[], total: number): ReservationLotSelection[] {
  let remaining = total;
  return lots.flatMap((lot) => {
    const amount = Math.min(remaining, lot.amount);
    if (amount <= 0) return [];
    remaining -= amount;
    return [{ lotId: lot.id, amount }];
  });
}

export function selectionTotal(selection: readonly ReservationLotSelection[]) {
  return selection.reduce((sum, { amount }) => sum + amount, 0);
}

export function selectedEarnings(lots: readonly ReservationLot[], selection: readonly ReservationLotSelection[]) {
  return selectionTotal(selection.filter(({ lotId }) => lots.some((lot) => lot.id === lotId && lot.kind === 'earnings')));
}

export function validSelection(lots: readonly ReservationLot[], selection: readonly ReservationLotSelection[], total: number) {
  return selectionTotal(selection) <= total && selection.length <= 50 &&
    selection.every(({ lotId, amount }) => lots.some((lot) => lot.id === lotId && amount > 0 && amount <= lot.amount));
}

export function FundingLine({ label, amount }: { label: string; amount: number }): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 text-right tabular-nums font-semibold">{formatVnd(amount)}</dd>
    </div>
  );
}

export function ReservationLotEditor({ lots, selection, onChange }: {
  lots: readonly ReservationLot[];
  selection: readonly ReservationLotSelection[];
  onChange(value: ReservationLotSelection[]): void;
}): JSX.Element {
  const t = useT();
  const id = useId();
  return (
    <details className="rounded-xl border border-border px-3">
      <summary className="min-h-11 py-3 cursor-pointer text-sm font-semibold rounded-md focus-visible:ring-2 focus-visible:ring-ring">
        {t('reservation.editLots')}
      </summary>
      <div className="flex flex-col gap-3 pb-3">
        {lots.map((lot, index) => {
          const source = t(lot.kind === 'earnings' ? 'reservation.interestLot' : 'reservation.principalLot', {
            date: formatDayMonthYear(lot.originDate),
          });
          const value = selection.find((part) => part.lotId === lot.id)?.amount;
          const inputId = `${id}-${index}`;
          return (
            <div key={lot.id} className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,35%)] items-center gap-2">
              <Label htmlFor={inputId} className="text-sm font-normal break-words">
                {t('reservation.lotAvailable', { source, amount: formatVnd(lot.amount) })}
              </Label>
              <Input
                id={inputId}
                inputMode="numeric"
                className="min-h-11 text-right tabular-nums"
                value={value ?? ''}
                onChange={(event) => {
                  const raw = event.target.value;
                  if (!/^\d*$/.test(raw)) return;
                  const amount = Number(raw);
                  if (!Number.isSafeInteger(amount)) return;
                  const rest = selection.filter((part) => part.lotId !== lot.id);
                  onChange(amount > 0 ? [...rest, { lotId: lot.id, amount }] : rest);
                }}
              />
            </div>
          );
        })}
      </div>
    </details>
  );
}
