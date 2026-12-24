import { useId, useLayoutEffect, useRef, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ReservationsResponse } from '@cc/core-loans';
import { RESERVATIONS_KEY } from '@cc/web-data-access/financialKeys';
import { useCreateReservation, useReservations } from '../data/reservations';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';

export interface ReservationPickerProps {
  value: string | null;
  onChange(value: string | null): void;
}

export function ReservationPicker({ value, onChange }: ReservationPickerProps): JSX.Element {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useReservations();
  const create = useCreateReservation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const selectionVersion = useRef(0);
  useLayoutEffect(() => {
    // A controlled value change also supersedes an earlier create intent.
    selectionVersion.current += 1;
  }, [value]);
  const purposes = query.data?.reservations ?? [];
  const selected = purposes.find((purpose) => purpose.id === value);
  const close = () => {
    selectionVersion.current += 1;
    setOpen(false);
    setName(null);
    document.getElementById(id)?.focus();
  };
  const select = (next: string | null) => {
    close();
    onChange(next);
  };

  const savePurpose = () => {
    if (!name?.trim() || create.isPending) return;
    const requestedAt = selectionVersion.current;
    create.mutate({ name: name.trim() }, {
      onSuccess: ({ reservation }) => {
        queryClient.setQueryData<ReservationsResponse>([...RESERVATIONS_KEY, { owner: reservation.userId }], (data) => {
          if (data?.reservations.some(({ id }) => id === reservation.id)) return data;
          return { wallets: data?.wallets ?? [], lots: data?.lots ?? [], reservations: [...(data?.reservations ?? []), reservation] };
        });
        if (selectionVersion.current === requestedAt) select(reservation.id);
      },
    });
  };

  return (
    <div className="rounded-xl bg-card">
      <button
        id={id}
        data-testid="reservation-picker"
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 text-left text-sm font-semibold hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span>{t('reservation.reserveFor')}</span>
        <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <span className="break-words min-w-0">{selected?.name ?? t('reservation.none')}</span>
          <Icon name="chevronDown" size={16} className="shrink-0" />
        </span>
      </button>
      <div
        id={`${id}-options`}
        hidden={!open}
        className="border-t border-border px-2 pb-2"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open) return;
          event.stopPropagation();
          close();
        }}
      >
        <Button type="button" variant="ghost" block aria-pressed={value === null} onClick={() => select(null)}>
          {t('reservation.none')}
        </Button>
        {purposes.filter((purpose) => !purpose.archivedAt).map((purpose) => (
          <Button key={purpose.id} type="button" variant="ghost" block className="h-auto min-h-11 whitespace-normal break-words" aria-pressed={value === purpose.id} onClick={() => select(purpose.id)}>
            {purpose.name}
          </Button>
        ))}
        {query.error && <InlineError error={query.error} onRetry={() => void query.refetch()} />}
        {name === null ? (
          <Button type="button" variant="ghost" block onClick={() => { create.reset(); setName(''); }}>
            {t('reservation.newPurpose')}
          </Button>
        ) : (
          <div className="flex flex-col gap-2 p-2">
            <Label htmlFor={`${id}-name`} className="text-sm font-semibold">{t('reservation.purposeName')}</Label>
            <Input
              id={`${id}-name`}
              autoFocus
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                savePurpose();
              }}
            />
            <Button type="button" disabled={!name.trim()} loading={create.isPending} onClick={savePurpose}>
              {t('reservation.createPurpose')}
            </Button>
            {create.error && <InlineError error={create.error} />}
          </div>
        )}
      </div>
    </div>
  );
}
