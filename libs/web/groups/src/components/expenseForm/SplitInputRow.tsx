import type { Dispatch, JSX, SetStateAction } from 'react';
import { type ForeignCurrencyCode, formatMoneyCode, type PersonView, type SplitMode } from '@cc/core';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Pill } from '@cc/web-ui/components/Pill';
import { Input } from '@cc/web-ui/components/ui/input';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';

export interface SplitInputRowProps {
  person: PersonView;
  me: string | null;
  mode: SplitMode;
  isInputInvalid: boolean;
  adjustInputs: Record<string, string>;
  placeholderFor: (personId: string) => string;
  setAdjustInputs: Dispatch<SetStateAction<Record<string, string>>>;
  amountsInputs: Record<string, string>;
  setAmountsInputs: Dispatch<SetStateAction<Record<string, string>>>;
  percentInputs: Record<string, string>;
  setPercentInputs: Dispatch<SetStateAction<Record<string, string>>>;
  sharesInputs: Record<string, string>;
  setSharesInputs: Dispatch<SetStateAction<Record<string, string>>>;
  fxCurrency: ForeignCurrencyCode | null;
  fxShareAmount: number | undefined;
  shareAmount: number | undefined;
  displayShare: (amt: number | undefined) => string;
}

/** One person in the split, with the box the chosen split mode needs. */
export function SplitInputRow({
  person,
  me,
  mode,
  isInputInvalid,
  adjustInputs,
  placeholderFor,
  setAdjustInputs,
  amountsInputs,
  setAmountsInputs,
  percentInputs,
  setPercentInputs,
  sharesInputs,
  setSharesInputs,
  fxCurrency,
  fxShareAmount,
  shareAmount,
  displayShare,
}: SplitInputRowProps): JSX.Element {
  const t = useT();
  return (
    <div
      className={cn('fsl-split-row flex items-center gap-3 px-4 py-2 border-b border-border last:border-b-0 min-h-[52px]')}
      data-testid={`split-row-${person.name}`}
    >
      <Avatar name={person.name} avatarUrl={person.avatarUrl} size="sm" />

      <span className={cn('fsl-split-row__name flex-1 min-w-0 font-semibold text-base text-foreground truncate')}>
        {person.id === me
          ? t('expenseForm.me', { name: person.name })
          : person.name}
      </span>
      {person.status === 'left' && <Pill tone="neutral">{t('people.leftBadge')}</Pill>}

      {mode === 'adjust' && (
        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
          <Input
            type="text"
            inputMode="decimal"
            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
            aria-label={t('expenseForm.adjustFor', { name: person.name })}
            aria-invalid={isInputInvalid || undefined}
            value={adjustInputs[person.id] ?? ''}
            placeholder={placeholderFor(person.id)}
            onChange={(e) =>
              setAdjustInputs((prev) => ({
                ...prev,
                [person.id]: e.target.value,
              }))
            }
          />
          {isInputInvalid && (
            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
              {t('expenseForm.amountInvalid')}
            </span>
          )}
        </div>
      )}

      {mode === 'amounts' && (
        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
          <Input
            type="text"
            inputMode="decimal"
            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
            aria-label={t('expenseForm.amountFor', { name: person.name })}
            aria-invalid={isInputInvalid || undefined}
            value={amountsInputs[person.id] ?? ''}
            placeholder={placeholderFor(person.id)}
            onChange={(e) =>
              setAmountsInputs((prev) => ({
                ...prev,
                [person.id]: e.target.value,
              }))
            }
          />
          {isInputInvalid && (
            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
              {t('expenseForm.amountInvalid')}
            </span>
          )}
        </div>
      )}

      {mode === 'percent' && (
        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
          <Input
            type="text"
            inputMode="decimal"
            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
            aria-label={t('expenseForm.percentFor', { name: person.name })}
            aria-invalid={isInputInvalid || undefined}
            value={percentInputs[person.id] ?? ''}
            placeholder={placeholderFor(person.id)}
            onChange={(e) =>
              setPercentInputs((prev) => ({
                ...prev,
                [person.id]: e.target.value,
              }))
            }
          />
          {isInputInvalid && (
            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
              {t('expenseForm.amountInvalid')}
            </span>
          )}
        </div>
      )}

      {mode === 'shares' && (
        <div className={cn('fsl-split-row__control flex flex-col items-end gap-1')}>
          <Input
            type="text"
            inputMode="decimal"
            className="fsl-input fsl-split-row__input w-24 px-2 text-right tabular-nums"
            aria-label={t('expenseForm.sharesFor', { name: person.name })}
            aria-invalid={isInputInvalid || undefined}
            value={sharesInputs[person.id] ?? ''}
            placeholder={placeholderFor(person.id)}
            onChange={(e) =>
              setSharesInputs((prev) => ({
                ...prev,
                [person.id]: e.target.value,
              }))
            }
          />
          {isInputInvalid && (
            <span role="alert" className={cn('fsl-field-error text-xs text-danger')}>
              {t('expenseForm.amountInvalid')}
            </span>
          )}
        </div>
      )}

      {fxCurrency ? (
        fxShareAmount !== undefined && (
          <span className={cn('fsl-split-row__share flex flex-col items-end tabular-nums text-right whitespace-nowrap min-w-16')}>
            <span className="font-semibold text-base text-foreground">{formatMoneyCode(fxShareAmount, fxCurrency)}</span>
            {shareAmount !== undefined && (
              <span className="text-xs font-medium text-muted-foreground">{`≈ ${displayShare(shareAmount)}`}</span>
            )}
          </span>
        )
      ) : (
        shareAmount !== undefined && (
          <span className={cn('fsl-split-row__share font-semibold tabular-nums text-right whitespace-nowrap text-base text-foreground min-w-16')}>
            {displayShare(shareAmount)}
          </span>
        )
      )}
    </div>
  );
}
