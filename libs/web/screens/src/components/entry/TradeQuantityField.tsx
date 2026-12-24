import type { Dispatch, JSX, RefObject, SetStateAction } from 'react';
import { assetQuantityLabel, assetUnitText, type AssetView, formatQuantity } from '@cc/core';
import { isLotAsset, quantityInputDecimals } from '@cc/core-capture';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { useT } from '../../copy';
import type { FormEntryType } from '../../lib/entryDefaults';

export interface TradeQuantityFieldProps {
  quantityInputRef: RefObject<HTMLInputElement | null>;
  selectedAsset: AssetView | null;
  quantityText: string;
  setQuantityText: Dispatch<SetStateAction<string>>;
  setServerOversellError: Dispatch<unknown>;
  setValidationError: Dispatch<unknown>;
  parsedQuantity: number | null;
  entryType: FormEntryType;
  heldQuantity: number | null;
  showOversellError: boolean;
  isClientOversell: boolean;
  serverOversellError: unknown;
}

/** How many units are bought or sold, with what is held and the oversell error. */
export function TradeQuantityField({
  quantityInputRef,
  selectedAsset,
  quantityText,
  setQuantityText,
  setServerOversellError,
  setValidationError,
  parsedQuantity,
  entryType,
  heldQuantity,
  showOversellError,
  isClientOversell,
  serverOversellError,
}: TradeQuantityFieldProps): JSX.Element {
  const t = useT();
  return (
    <div className="w-full px-4 py-2 flex flex-col gap-1">
      <div className="min-h-11 flex items-center justify-between gap-3">
        <Label
          htmlFor="entry-quantity-input"
          className="text-sm font-medium text-muted-foreground shrink-0"
        >
          {t('personalEntry.quantity')}
        </Label>
        <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
          <Input
            id="entry-quantity-input"
            ref={quantityInputRef}
            type="text"
            inputMode={
              selectedAsset && isLotAsset(selectedAsset) ? 'numeric' : 'decimal'
            }
            value={quantityText}
            onChange={(e) => {
              const raw = e.target.value;
              const next =
                selectedAsset && quantityInputDecimals(selectedAsset) > 0
                  ? raw.replace(/\./g, ',')
                  : raw;
              setQuantityText(next);
              setServerOversellError(null);
              setValidationError(null);
            }}
            placeholder="0"
            data-testid="entry-quantity"
            className="text-base border-0 shadow-none text-right px-0 focus-visible:ring-0 min-h-11 tabular-nums"
          />
          {selectedAsset && (
            <span
              data-testid="entry-quantity-unit"
              className="text-sm font-medium text-muted-foreground shrink-0"
            >
              {isLotAsset(selectedAsset)
                ? `× ${assetUnitText(selectedAsset)} ${selectedAsset.name}`
                : selectedAsset.unit}
            </span>
          )}
        </div>
      </div>
      {selectedAsset &&
        isLotAsset(selectedAsset) &&
        selectedAsset.decimals > 0 &&
        parsedQuantity !== null && (
          <p
            data-testid="entry-quantity-total"
            className="m-0 text-xs text-muted-foreground text-right tabular-nums"
          >
            = {assetQuantityLabel(parsedQuantity, selectedAsset)}
          </p>
        )}
      {entryType === 'income' && selectedAsset && heldQuantity !== null && (
        <p
          data-testid="entry-held"
          className="m-0 text-xs text-muted-foreground text-right tabular-nums"
        >
          {t('personalEntry.heldQuantity', {
            qty: formatQuantity(heldQuantity, selectedAsset.decimals),
            unit: selectedAsset.unit || selectedAsset.name,
          })}
        </p>
      )}
      {showOversellError && (
        <div data-testid="entry-quantity-error">
          <InlineError
            error={
              isClientOversell && selectedAsset && heldQuantity !== null
                ? ownError(
                    t('personalEntry.oversellError', {
                      qty: formatQuantity(heldQuantity, selectedAsset.decimals),
                      unit: selectedAsset.unit || selectedAsset.name,
                    }),
                  )
                : serverOversellError
            }
          />
        </div>
      )}
    </div>
  );
}
