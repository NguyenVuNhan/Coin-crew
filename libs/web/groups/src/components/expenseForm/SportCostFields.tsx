import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import { formatVnd, parseVnd } from '@cc/core';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import type { ShuttleRow } from './sportInputs';

export interface SportCostFieldsProps {
  sportCourtInputRef: RefObject<HTMLInputElement | null>;
  courtText: string;
  setCourtText: Dispatch<SetStateAction<string>>;
  parsedCourt: number;
  hasAttemptedSubmit: boolean;
  isPlanningMode: boolean;
  isSportAmountValid: boolean;
  shuttleRows: ShuttleRow[];
  setShuttleRows: Dispatch<SetStateAction<ShuttleRow[]>>;
  showExtra: boolean;
  extraText: string;
  setExtraText: Dispatch<SetStateAction<string>>;
  setShowExtra: Dispatch<SetStateAction<boolean>>;
  parsedExtra: number;
  totalMaleSlots: number;
  totalFemaleSlots: number;
  sportTotal: number;
}

/** What the session cost: court, shuttles and anything extra, with the total. */
export function SportCostFields({
  sportCourtInputRef,
  courtText,
  setCourtText,
  parsedCourt,
  hasAttemptedSubmit,
  isPlanningMode,
  isSportAmountValid,
  shuttleRows,
  setShuttleRows,
  showExtra,
  extraText,
  setExtraText,
  setShowExtra,
  parsedExtra,
  totalMaleSlots,
  totalFemaleSlots,
  sportTotal,
}: SportCostFieldsProps): JSX.Element {
  const t = useT();
  return (
    <div className={cn('fsl-sport-costs-card rounded-xl border border-border bg-card p-3 flex flex-col gap-3')}>
      <h3 className={cn('fsl-sport-costs-title m-0 text-base font-semibold text-foreground')}>{t('sport.costsTitle')}</h3>

      <div className={cn('fsl-field flex flex-col gap-1.5')}>
        <Label htmlFor="sport-court" className={cn('fsl-field-label text-foreground')}>
          {t('sport.court')}
        </Label>
        <Input
          ref={sportCourtInputRef}
          id="sport-court"
          type="text"
          inputMode="decimal"
          className="fsl-input fsl-input--amount font-semibold tabular-nums"
          placeholder="0"
          value={courtText}
          onChange={(e) => setCourtText(e.target.value)}
        />
        {parsedCourt > 0 && (
          <div className={cn('fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground')}>
            {formatVnd(parsedCourt)}
          </div>
        )}
        {hasAttemptedSubmit && !isPlanningMode && !isSportAmountValid && (
          <div id="sport-court-error" role="alert" className={cn('fsl-field-error px-1 text-sm text-danger')}>
            {t('expenseForm.amountInvalid')}
          </div>
        )}
      </div>

      {!isPlanningMode && shuttleRows.length > 0 && (
        <div className={cn('fsl-sport-shuttle-section flex flex-col gap-2')}>
          <span className={cn('fsl-field-label text-sm font-medium text-foreground')}>{t('sport.shuttlecocks')}</span>
          {shuttleRows.map((row, idx) => {
            const qty = parseInt(row.qty, 10) || 0;
            const unitPrice = parseVnd(row.unitPrice) || 0;
            const subtotal = qty * unitPrice;

            return (
              <div key={idx} className={cn('fsl-shuttle-row flex items-center gap-2')}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  className="fsl-input fsl-input--qty w-16 px-2 text-center"
                  aria-label={t('sport.qty')}
                  placeholder="1"
                  value={row.qty}
                  onChange={(e) => {
                    const val = e.target.value;
                    setShuttleRows((rows) =>
                      rows.map((r, i) => (i === idx ? { ...r, qty: val } : r)),
                    );
                  }}
                />
                <span className={cn('fsl-shuttle-times text-base text-muted-foreground select-none')} aria-hidden="true">×</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  className="fsl-input fsl-input--unit-price flex-1 tabular-nums"
                  aria-label={t('sport.unitPrice')}
                  placeholder="26.67k"
                  value={row.unitPrice}
                  onChange={(e) => {
                    const val = e.target.value;
                    setShuttleRows((rows) =>
                      rows.map((r, i) => (i === idx ? { ...r, unitPrice: val } : r)),
                    );
                  }}
                />
                <span className={cn('fsl-shuttle-subtotal text-sm font-semibold tabular-nums text-foreground min-w-[70px] text-right whitespace-nowrap')}>
                  {formatVnd(subtotal)}
                </span>
                <button
                  type="button"
                  className={cn(
                    'fsl-shuttle-remove inline-flex items-center justify-center size-11 shrink-0 rounded-lg bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                  )}
                  aria-label={t('sport.removeShuttleRow', { n: idx + 1 })}
                  onClick={() => {
                    setShuttleRows((rows) => rows.filter((_, i) => i !== idx));
                  }}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {!isPlanningMode && showExtra && (
        <div className={cn('fsl-field flex flex-col gap-1.5')}>
          <Label htmlFor="sport-extra" className={cn('fsl-field-label text-foreground')}>
            {t('sport.extra')}
          </Label>
          <div className={cn('fsl-extra-row flex items-center gap-2')}>
            <Input
              id="sport-extra"
              type="text"
              inputMode="decimal"
              className="fsl-input flex-1 tabular-nums"
              aria-label={t('sport.extra')}
              placeholder="0"
              value={extraText}
              onChange={(e) => setExtraText(e.target.value)}
            />
            <button
              type="button"
              className={cn(
                'fsl-extra-remove inline-flex items-center justify-center size-11 shrink-0 rounded-lg bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
              )}
              aria-label={t('sport.removeExtraFee')}
              onClick={() => {
                setShowExtra(false);
                setExtraText('');
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
          {parsedExtra > 0 && (
            <div className={cn('fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground')}>
              {formatVnd(parsedExtra)}
            </div>
          )}
        </div>
      )}

      {!isPlanningMode && (
        <div className={cn('fsl-sport-actions-row flex items-center gap-2 flex-wrap')}>
          {shuttleRows.length < 3 && (
            <button
              type="button"
              className={cn(
                'fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
              )}
              onClick={() => {
                setShuttleRows((rows) => [...rows, { qty: '1', unitPrice: '' }]);
              }}
            >
              + {t('sport.addShuttlecock')}
            </button>
          )}
          {!showExtra && (
            <button
              type="button"
              className={cn(
                'fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
              )}
              onClick={() => setShowExtra(true)}
            >
              + {t('sport.addExtraFee')}
            </button>
          )}
        </div>
      )}

      <div className={cn('fsl-sport-total-bar flex items-center justify-between px-3 py-2 bg-muted rounded-xl mt-1 text-sm text-foreground')}>
        <span className={cn('fsl-sport-total-bar__slots text-muted-foreground')}>
          {t('sport.totalBar', {
            slots: totalMaleSlots + totalFemaleSlots,
            f: totalFemaleSlots,
            m: totalMaleSlots,
          })}
        </span>
        {(!isPlanningMode || sportTotal > 0) && (
          <span className={cn('fsl-sport-total-bar__total tabular-nums text-foreground font-semibold whitespace-nowrap')}>
            <span className={cn('fsl-sport-total-bar__label font-normal text-muted-foreground')}>{t('sport.totalLabel')}:</span>{' '}
            <strong>{formatVnd(sportTotal)}</strong>
          </span>
        )}
      </div>
    </div>
  );
}
