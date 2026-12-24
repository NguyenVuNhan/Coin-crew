import { useState, type JSX } from 'react';
import { formatVnd, type ReservationFunding, type ReservationLot, type ReservationLotSelection } from '@cc/core';
import { type Reservation } from '@cc/core-loans';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Modal } from '@cc/web-ui/components/Modal';
import { FundingLine, ReservationLotEditor, selectCashLots, selectedEarnings, selectionTotal, validSelection } from './ReservationFunding';

export interface ReserveEntryReview {
  kind: 'release' | 'transfer';
  amount: number;
  required: number;
  lots: readonly ReservationLot[];
  purposes: readonly Reservation[];
  preferredPurpose?: string | null;
  onConfirm(funding: ReservationFunding[]): void;
}

export function EntryReservationReview({ review, onClose }: {
  review: ReserveEntryReview;
  onClose(): void;
}): JSX.Element {
  const t = useT();
  const { kind, amount, required, lots, purposes } = review;
  const groups = purposes.flatMap((purpose) => {
    const applicable = lots.filter(({ location }) => location.purposeId === purpose.id);
    return applicable.length ? [{ purpose, lots: applicable }] : [];
  });
  const [selections, setSelections] = useState<Record<string, ReservationLotSelection[]>>(() => {
    const preferred = review.preferredPurpose;
    // A wallet shortcut offers its own purpose first. Fill a shortfall from other purposes only if needed.
    const ordered = preferred
      ? [...groups.filter(({ purpose }) => purpose.id === preferred), ...groups.filter(({ purpose }) => purpose.id !== preferred)]
      : groups;
    let remaining = required;
    return Object.fromEntries(ordered.map(({ purpose, lots }) => {
      const parts = selectCashLots(lots, purpose.id === preferred ? amount : remaining);
      remaining = Math.max(0, remaining - selectionTotal(parts));
      return [purpose.id, parts];
    }));
  });
  const selected = groups.map(({ purpose, lots }) => {
    const parts = selections[purpose.id] ?? [];
    return { purpose, lots, parts, amount: selectionTotal(parts), earnings: selectedEarnings(lots, parts) };
  });
  const reserved = selected.reduce((sum, group) => sum + group.amount, 0);
  const invalid = reserved > amount || selected.some(({ lots, parts }) => !validSelection(lots, parts, amount));
  const transferring = kind === 'transfer';
  const title = t(transferring ? 'reservation.carryFunding' : 'reservation.releaseFunding');

  const confirm = () => {
    if (invalid || reserved < required) return;
    review.onConfirm(selected.flatMap(({ purpose, parts, amount }) =>
      amount > 0 ? [{ reservationId: purpose.id, amount, lots: parts }] : [],
    ));
  };

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="flex flex-col gap-3">
        <dl className="m-0 flex flex-col gap-2">
          <FundingLine label={t('reservation.freshCash')} amount={Math.max(0, amount - reserved)} />
        </dl>
        {selected.map(({ purpose, lots, parts, amount, earnings }) => (
          <section key={purpose.id} aria-label={purpose.name} className="flex flex-col gap-2 border-t border-border pt-3">
            <dl className="m-0 flex flex-col gap-2">
              <FundingLine label={purpose.name} amount={amount} />
              {earnings > 0 && <FundingLine label={t('reservation.earnings')} amount={earnings} />}
              {transferring && (
                <FundingLine label={t('reservation.remainingReserved')} amount={Math.max(0, lots.reduce((sum, lot) => sum + lot.amount, 0) - amount)} />
              )}
            </dl>
            <ReservationLotEditor lots={lots} selection={parts} onChange={(next) => setSelections({ ...selections, [purpose.id]: next })} />
          </section>
        ))}
        {(invalid || reserved < required) && (
          <p role="status" className="m-0 text-sm text-warning">
            {invalid ? t('reservation.fundingLimit') : t('reservation.shortfall', { amount: formatVnd(required) })}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="button" disabled={invalid || reserved < required} onClick={confirm}>
            {t(transferring ? 'reservation.confirmTransfer' : 'reservation.confirmRelease')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
