import { useId, useState, type JSX } from 'react';
import { formatVnd, type ReservationLotSelection, type WalletDetailView } from '@cc/core';
import { type ReservationsResponse } from '@cc/core-loans';
import { useReservationMove } from '../data/reservations';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Modal } from '@cc/web-ui/components/Modal';
import { todayLocal } from '@cc/web-util/localDate';
import { AmountField, evaluateAmountExpression } from '@cc/web-shared/components/AmountField';
import { ReservationPicker } from './ReservationPicker';
import { cashLots, FundingLine, ReservationLotEditor, selectCashLots, selectionTotal, validSelection } from './ReservationFunding';

type CashAction = { kind: 'reserve' } | { kind: 'release' | 'move'; sourceId: string };

export function WalletReservations({ wallet, data }: {
  wallet: WalletDetailView;
  data: ReservationsResponse;
}): JSX.Element {
  const t = useT();
  const id = useId();
  const [action, setAction] = useState<CashAction | null>(null);
  const [purposeId, setPurposeId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [customLots, setCustomLots] = useState<ReservationLotSelection[] | null>(null);
  const move = useReservationMove();
  const totals = data.wallets.find(({ walletId }) => walletId === wallet.id);
  const free = totals?.availableMinor ?? wallet.balance;
  const today = todayLocal();
  const liquidLots = cashLots(data.lots, wallet.id, today);
  const held = new Map<string, number>();
  for (const { location, amount } of liquidLots) {
    if (location.purposeId) held.set(location.purposeId, (held.get(location.purposeId) ?? 0) + amount);
  }

  const open = (next: CashAction) => {
    move.reset();
    setPurposeId(null);
    setAmountText('');
    setCustomLots(null);
    setAction(next);
  };
  const reserving = action?.kind === 'reserve';
  const moving = action?.kind === 'move';
  const selectedId = reserving ? purposeId : action && 'sourceId' in action ? action.sourceId : null;
  const selected = data.reservations.find(({ id }) => id === selectedId);
  const amount = evaluateAmountExpression(amountText, 'VND');
  const limit = reserving ? free : selected ? (held.get(selected.id) ?? 0) : 0;
  const sourceLots = liquidLots.filter(({ location }) => location.purposeId === (reserving ? null : selectedId));
  const selection = customLots ?? selectCashLots(sourceLots, amount ?? 0);
  const used = selectionTotal(selection);
  const reusedCash = Math.min(amount ?? 0, sourceLots.reduce((sum, lot) => sum + lot.amount, 0));
  const selectionValid = validSelection(sourceLots, selection, amount ?? 0) && (reserving || used === amount);
  const canSave = action && selected && amount !== null && amount > 0 && amount <= limit &&
    selectionValid && (!moving || (purposeId !== null && purposeId !== selected.id));
  const actionTitle = reserving ? t('reservation.reserveCash') : moving ? t('reservation.movePurpose') :
    t('reservation.releaseFor', { name: selected?.name ?? '' });
  const save = () => {
    if (!canSave || !action || !selected || amount === null || move.isPending) return;
    move.mutate({
      reservationId: selected.id,
      input: {
        ...(action.kind === 'move'
          ? { kind: 'move', toReservationId: purposeId! } as const
          : { kind: action.kind }),
        walletId: wallet.id,
        revision: selected.revision,
        date: today,
        amount,
        ...(customLots !== null && { lots: customLots }),
      },
    }, { onSuccess: () => setAction(null) });
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <h2 id={id} className="sr-only">{t('reservation.reservedCash')}</h2>
      <dl className="m-0 flex flex-col gap-2 rounded-xl bg-card px-4 py-3">
        <FundingLine label={t('reservation.liquidCash')} amount={totals?.liquidMinor ?? wallet.balance} />
        <FundingLine label={t('reservation.reservedCash')} amount={totals?.reservedMinor ?? 0} />
        <FundingLine label={t('reservation.freeCash')} amount={free} />
        <FundingLine label={t('reservation.lockedDeposits')} amount={totals?.lockedMinor ?? 0} />
      </dl>

      {data.reservations.filter(({ id }) => held.has(id)).map((purpose) => (
        <div key={purpose.id} className="rounded-xl bg-card p-3">
          <dl className="m-0 px-1"><FundingLine label={purpose.name} amount={held.get(purpose.id)!} /></dl>
          {!wallet.archived && !purpose.archivedAt && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="ghost" aria-label={t('reservation.releaseFor', { name: purpose.name })} onClick={() => open({ kind: 'release', sourceId: purpose.id })}>
                {t('reservation.releaseCash')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => open({ kind: 'move', sourceId: purpose.id })}>
                {t('reservation.movePurpose')}
              </Button>
              <Button variant="ghost" href={`/entries/new?type=transfer&wallet=${encodeURIComponent(wallet.id)}&reservation=${encodeURIComponent(purpose.id)}`}>
                {t('reservation.transfer')}
              </Button>
              {wallet.kind === 'saving' && (
                <Button variant="ghost" href={`/entries/new?type=expense&wallet=${encodeURIComponent(wallet.id)}&reservation=${encodeURIComponent(purpose.id)}`}>
                  {t('reservation.reinvest')}
                </Button>
              )}
            </div>
          )}
        </div>
      ))}

      {!wallet.archived && free > 0 && (
        <Button type="button" variant="secondary" onClick={() => open({ kind: 'reserve' })}>
          {t('reservation.reserveCash')}
        </Button>
      )}

      {action !== null && (
        <Modal
          open
          onClose={() => { if (!move.isPending) setAction(null); }}
          title={actionTitle}
        >
          <div className="flex flex-col gap-3">
            {reserving || moving ? <ReservationPicker value={purposeId} onChange={setPurposeId} /> : (
              <p className="m-0 text-sm text-muted-foreground">{t('reservation.releaseBody')}</p>
            )}
            <AmountField label={`${t('personalEntry.amountBoxLabel')} (VND)`} value={amountText} onChange={setAmountText} currency="VND" />
            <p className="m-0 text-sm text-muted-foreground tabular-nums">
              {t('deposit.onlyHave', { balance: formatVnd(Math.max(0, limit)) })}
            </p>
            {amount !== null && amount > 0 && sourceLots.length > 0 && (
              <>
                {reserving && (
                  <dl className="m-0 flex flex-col gap-2">
                    <FundingLine label={t('reservation.previouslyReleased')} amount={reusedCash} />
                    <FundingLine label={t('reservation.newContribution')} amount={amount - reusedCash} />
                  </dl>
                )}
                <ReservationLotEditor lots={sourceLots} selection={selection} onChange={setCustomLots} />
                {!selectionValid && <p role="status" className="m-0 text-sm text-warning">{t('reservation.fundingLimit')}</p>}
              </>
            )}
            {move.error && <InlineError error={move.error} />}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={move.isPending} onClick={() => setAction(null)}>{t('common.cancel')}</Button>
              <Button type="button" disabled={!canSave} loading={move.isPending} onClick={save}>
                {t(reserving ? 'reservation.confirmReservation' : moving ? 'reservation.confirmMove' : 'reservation.confirmRelease')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
