// Check mode: every amount beside its crop of the picture, with a way to say it was read wrong.
import { useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CurrencyCode } from '@cc/core';
import type { CheckedLine } from '@cc/core-capture';
import { useMe } from '@cc/web-data-access/hooks';
import { usePlatform } from '@cc/web-platform';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { useT } from '../../copy';
import { countWrong } from '../../lib/amountCheck';
import type { PictureImport } from '../../lib/pictureImport';
import { PictureCrop } from './PictureCrop';

export const AMOUNT_CHECK_KEY = ['picture-amount-check'] as const;

export const useCheckMode = () => useMe({ enabled: false }).data?.pictureImport === 'check';

/** The crop under a list row, in check mode and where this device has the picture. */
export function RowCrop({ p, line }: { p: PictureImport; line: CheckedLine }): JSX.Element | null {
  const checkMode = useCheckMode();
  if (!checkMode || !p.hasCrop(line.refKey)) return null;
  return (
    <div className="px-4 pb-2" data-testid={`row-crop-${line.id}`}>
      <PictureCrop crop={p.crop} refKey={line.refKey} />
    </div>
  );
}

/** In a sheet. A doubtful amount has its own block with the crop and the field. */
export function WrongAmount({ p, line }: { p: PictureImport; line: CheckedLine }): JSX.Element | null {
  const t = useT();
  const checkMode = useCheckMode();
  const client = useQueryClient();
  const { storage } = usePlatform();
  const currency = line.currency as CurrencyCode;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!checkMode || !p.hasCrop(line.refKey) || line.doubts.includes('amount')) return null;
  const value = evaluateAmountExpression(text, currency);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await p.setAmount(line.id, value!);
      await countWrong(storage, p.view?.import.kind ?? 'pictures', false);
      await client.invalidateQueries({ queryKey: AMOUNT_CHECK_KEY });
      setOpen(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="wrong-amount">
      <PictureCrop crop={p.crop} refKey={line.refKey} />
      {open ? (
        <>
          <AmountField label={t('pictures.amountLabel')} value={text} currency={currency} onChange={setText} inputTestId="wrong-amount-input" />
          <Button variant="secondary" block disabled={busy || !value || value <= 0 || value === line.amount} data-testid="wrong-amount-save" onClick={() => void save()}>
            {t('pictures.wrongSave')}
          </Button>
        </>
      ) : (
        <Button
          variant="ghost"
          block
          data-testid="wrong-amount-open"
          onClick={() => {
            setText(formatKeypadValue(line.amount, currency));
            setOpen(true);
          }}
        >
          {t('pictures.wrongAmount')}
        </Button>
      )}
      {error !== null && <InlineError error={error} />}
    </div>
  );
}
