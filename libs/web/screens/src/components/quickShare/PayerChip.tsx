import { useRef, useState, type JSX } from 'react';
import { useT } from '@cc/web-i18n';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Icon } from '@cc/web-ui/components/icons';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { cn } from '@cc/web-ui/lib/utils';

export interface PayerOption {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface PayerChipProps {
  /** You first, then the people in the split. */
  options: readonly PayerOption[];
  payerId: string;
  onChange(id: string): void;
}

/** "Paid by You ⌄" chip under the split row; opens a "Who paid?" sheet. */
export function PayerChip({ options, payerId, onChange }: PayerChipProps): JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const payer = options.find((o) => o.id === payerId) ?? options[0];

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        data-testid="entry-payer-chip"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="fsl-payer-chip inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-full border border-border bg-card text-sm font-semibold text-foreground cursor-pointer hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-w-full"
      >
        <span className="font-medium text-muted-foreground shrink-0">{t('entry.paidBy')}</span>
        <span className="truncate">{payer?.name}</span>
        <Icon name="chevronDown" size={16} className="shrink-0" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('entry.whoPaid')} finalFocusRef={chipRef}>
        <div role="group" aria-label={t('entry.whoPaid')} className="flex flex-col gap-1 pb-2">
          {options.map((o) => {
            const selected = o.id === payer?.id;
            return (
              <button
                key={o.id}
                type="button"
                data-testid={`entry-payer-option-${o.id}`}
                aria-pressed={selected}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
                className="flex items-center gap-3 min-h-12 px-2 rounded-xl bg-transparent border-0 text-left text-base text-foreground cursor-pointer hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar name={o.name} avatarUrl={o.avatarUrl ?? null} size="sm" />
                <span className="flex-1 min-w-0 truncate">{o.name}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-6 rounded-full border-2 flex items-center justify-center shrink-0',
                    selected ? 'bg-primary border-primary text-primary-foreground' : 'border-border text-transparent',
                  )}
                >
                  <Icon name="check" size={14} />
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
